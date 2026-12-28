package providers

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/joejoe168168/multi-search-mcp/internal/apierr"
)

// ---------- Brave Search ----------

// Brave: https://api-dashboard.search.brave.com/app/documentation/web-search
type Brave struct{ h *httpc }

func (b *Brave) Info() Info {
	return Info{Name: "brave", Title: "Brave Search", Search: true, CostUnit: "requests",
		SignupURL: "https://api-dashboard.search.brave.com", KeyHint: "X-Subscription-Token",
		Notes: "独立的网页索引。域名筛选会以 site: 操作符发送。"}
}

func (b *Brave) Search(ctx context.Context, key string, r SearchRequest) (*SearchResponse, error) {
	q := url.Values{}
	q.Set("q", siteOps(r.Query, r.IncludeDomains, r.ExcludeDomains))
	q.Set("count", strconv.Itoa(clampInt(r.MaxResults, 1, 20)))
	q.Set("extra_snippets", "true")
	switch {
	case r.StartDate != "":
		end := r.EndDate
		if end == "" {
			end = "2100-01-01"
		}
		q.Set("freshness", r.StartDate+"to"+end)
	case r.TimeRange != "":
		q.Set("freshness", map[string]string{"day": "pd", "week": "pw", "month": "pm", "year": "py"}[r.TimeRange])
	}
	base := b.h.baseURL("brave", "https://api.search.brave.com")
	var out struct {
		Web struct {
			Results []struct {
				Title         string   `json:"title"`
				URL           string   `json:"url"`
				Description   string   `json:"description"`
				PageAge       string   `json:"page_age"`
				ExtraSnippets []string `json:"extra_snippets"`
			} `json:"results"`
		} `json:"web"`
	}
	if err := b.h.do(ctx, call{provider: "brave", method: "GET", url: base + "/res/v1/web/search?" + q.Encode(), key: key,
		headers: map[string]string{"X-Subscription-Token": key}}, &out); err != nil {
		return nil, err
	}
	resp := &SearchResponse{Cost: 1}
	for _, x := range out.Web.Results {
		snip := stripTags(x.Description)
		if len(x.ExtraSnippets) > 0 {
			snip += " … " + stripTags(strings.Join(x.ExtraSnippets, " … "))
		}
		resp.Results = append(resp.Results, Result{Title: clean(stripTags(x.Title), 300), URL: x.URL,
			Snippet: clean(snip, r.SnippetChars), Published: normDate(x.PageAge)})
	}
	return resp, nil
}

func (b *Brave) Extract(context.Context, string, ExtractRequest) (*ExtractResponse, error) {
	return nil, ErrUnsupported
}

func (b *Brave) Check(ctx context.Context, key string) (*Quota, error) {
	_, err := b.Search(ctx, key, SearchRequest{Query: "example", MaxResults: 1, SnippetChars: 100})
	if err != nil {
		return nil, err
	}
	return &Quota{Note: "key works"}, nil
}

// ---------- Firecrawl ----------

// Firecrawl: https://docs.firecrawl.dev/api-reference
type Firecrawl struct{ h *httpc }

func (f *Firecrawl) Info() Info {
	return Info{Name: "firecrawl", Title: "Firecrawl", Search: true, Extract: true, CostUnit: "credits",
		SignupURL: "https://www.firecrawl.dev/app", KeyHint: "fc-…", QuotaAPI: true,
		Notes: "页面抓取能力强（JS 渲染的页面也能转成 markdown）。搜索约每 10 条结果 2 个额度。"}
}

func (f *Firecrawl) base() string { return f.h.baseURL("firecrawl", "https://api.firecrawl.dev") }

func (f *Firecrawl) Search(ctx context.Context, key string, r SearchRequest) (*SearchResponse, error) {
	body := map[string]any{"query": siteOps(r.Query, r.IncludeDomains, r.ExcludeDomains), "limit": clampInt(r.MaxResults, 1, 50)}
	if tbs := map[string]string{"day": "qdr:d", "week": "qdr:w", "month": "qdr:m", "year": "qdr:y"}[r.TimeRange]; tbs != "" {
		body["tbs"] = tbs
	}
	var raw struct {
		Data json.RawMessage `json:"data"`
	}
	if err := f.h.do(ctx, call{provider: "firecrawl", method: "POST", url: f.base() + "/v2/search", key: key,
		headers: map[string]string{"Authorization": "Bearer " + key}, body: body}, &raw); err != nil {
		return nil, err
	}
	type item struct {
		URL         string `json:"url"`
		Title       string `json:"title"`
		Description string `json:"description"`
	}
	var items []item
	var v2 struct {
		Web  []item `json:"web"`
		News []item `json:"news"`
	}
	if json.Unmarshal(raw.Data, &v2) == nil && (len(v2.Web) > 0 || len(v2.News) > 0) {
		items = append(v2.Web, v2.News...)
	} else {
		_ = json.Unmarshal(raw.Data, &items) // v1 shape
	}
	resp := &SearchResponse{Cost: float64(2 * ((len(items) + 9) / 10))}
	for _, x := range items {
		resp.Results = append(resp.Results, Result{Title: clean(x.Title, 300), URL: x.URL, Snippet: clean(x.Description, r.SnippetChars)})
	}
	return resp, nil
}

func (f *Firecrawl) Extract(ctx context.Context, key string, r ExtractRequest) (*ExtractResponse, error) {
	resp := &ExtractResponse{}
	for _, u := range r.URLs {
		body := map[string]any{"url": u, "formats": []string{"markdown"}, "onlyMainContent": true}
		var out struct {
			Data struct {
				Markdown string `json:"markdown"`
				Metadata struct {
					Title         string `json:"title"`
					SourceURL     string `json:"sourceURL"`
					PublishedTime string `json:"publishedTime"`
				} `json:"metadata"`
			} `json:"data"`
		}
		err := f.h.do(ctx, call{provider: "firecrawl", method: "POST", url: f.base() + "/v2/scrape", key: key,
			headers: map[string]string{"Authorization": "Bearer " + key}, body: body}, &out)
		if err != nil {
			// A key problem affects every URL: report it so the caller rotates keys.
			if len(r.URLs) == 1 || apierr.KindOf(err).KeyProblem() || apierr.KindOf(err) == apierr.Canceled {
				return nil, err
			}
			resp.Pages = append(resp.Pages, Page{URL: u, Error: err.Error()})
			continue
		}
		resp.Cost++
		resp.Pages = append(resp.Pages, Page{URL: u, Title: out.Data.Metadata.Title, Content: out.Data.Markdown,
			Published: normDate(out.Data.Metadata.PublishedTime)})
	}
	return resp, nil
}

// Check reads remaining credits (free call).
func (f *Firecrawl) Check(ctx context.Context, key string) (*Quota, error) {
	var out struct {
		Data map[string]any `json:"data"`
	}
	if err := f.h.do(ctx, call{provider: "firecrawl", method: "GET", url: f.base() + "/v2/team/credit-usage", key: key,
		headers: map[string]string{"Authorization": "Bearer " + key}}, &out); err != nil {
		return nil, err
	}
	num := func(names ...string) *float64 {
		for _, n := range names {
			if v, ok := out.Data[n].(float64); ok {
				return f64(v)
			}
		}
		return nil
	}
	remaining := num("remainingCredits", "remaining_credits")
	plan := num("planCredits", "plan_credits")
	q := &Quota{}
	if remaining != nil && plan != nil && *plan > 0 {
		used := *plan - *remaining
		if used < 0 {
			used = 0
		}
		q.Used, q.Limit = &used, plan
	} else if remaining != nil {
		q.Note = fmt.Sprintf("%.0f credits remaining", *remaining)
		if *remaining <= 0 {
			q.Used, q.Limit = f64(1), f64(1)
		}
	}
	return q, nil
}

// ---------- Jina ----------

// Jina: reader (r.jina.ai) and search (s.jina.ai). The reader works without a key at a low rate limit.
type Jina struct{ h *httpc }

func (j *Jina) Info() Info {
	return Info{Name: "jina", Title: "Jina Reader", Search: true, Extract: true, ExtractKeyless: true, CostUnit: "tokens",
		SignupURL: "https://jina.ai/api-dashboard", KeyHint: "jina_…",
		Notes: "Reader 能把任意 URL 转成 markdown，不填 Key 也能用（约 20 次/分钟）；搜索功能需要 Key。"}
}

func (j *Jina) headers(key string) map[string]string {
	h := map[string]string{"X-Return-Format": "markdown"}
	if key != "" {
		h["Authorization"] = "Bearer " + key
	}
	return h
}

func (j *Jina) Search(ctx context.Context, key string, r SearchRequest) (*SearchResponse, error) {
	if key == "" {
		return nil, ErrUnsupported
	}
	q := url.Values{}
	q.Set("q", siteOps(r.Query, r.IncludeDomains, r.ExcludeDomains))
	q.Set("num", strconv.Itoa(clampInt(r.MaxResults, 1, 20)))
	h := j.headers(key)
	h["X-Respond-With"] = "no-content"
	var out struct {
		Data []struct {
			Title       string `json:"title"`
			URL         string `json:"url"`
			Description string `json:"description"`
			Content     string `json:"content"`
			Date        string `json:"date"`
		} `json:"data"`
		Meta struct {
			Usage struct {
				Tokens float64 `json:"tokens"`
			} `json:"usage"`
		} `json:"meta"`
	}
	base := j.h.baseURL("jina", "")
	searchURL := "https://s.jina.ai/"
	if base != "" {
		searchURL = base + "/search/"
	}
	if err := j.h.do(ctx, call{provider: "jina", method: "GET", url: searchURL + "?" + q.Encode(), key: key, headers: h}, &out); err != nil {
		return nil, err
	}
	resp := &SearchResponse{Cost: out.Meta.Usage.Tokens}
	for _, x := range out.Data {
		s := x.Description
		if s == "" {
			s = x.Content
		}
		resp.Results = append(resp.Results, Result{Title: clean(x.Title, 300), URL: x.URL, Snippet: clean(s, r.SnippetChars), Published: normDate(x.Date)})
	}
	return resp, nil
}

func jinaExtract(ctx context.Context, h *httpc, providerName, base, key string, headers map[string]string, r ExtractRequest) (*ExtractResponse, error) {
	resp := &ExtractResponse{}
	for _, u := range r.URLs {
		var out struct {
			Data struct {
				Title         string `json:"title"`
				URL           string `json:"url"`
				Content       string `json:"content"`
				PublishedTime string `json:"publishedTime"`
				Usage         struct {
					Tokens float64 `json:"tokens"`
				} `json:"usage"`
			} `json:"data"`
		}
		err := h.do(ctx, call{provider: providerName, method: "GET", url: base + "/" + u, key: key, headers: headers}, &out)
		if err != nil {
			// A key problem affects every URL: report it so the caller rotates keys.
			if len(r.URLs) == 1 || apierr.KindOf(err).KeyProblem() || apierr.KindOf(err) == apierr.Canceled {
				return nil, err
			}
			resp.Pages = append(resp.Pages, Page{URL: u, Error: err.Error()})
			continue
		}
		resp.Cost += out.Data.Usage.Tokens
		resp.Pages = append(resp.Pages, Page{URL: u, Title: out.Data.Title, Content: out.Data.Content, Published: normDate(out.Data.PublishedTime)})
	}
	return resp, nil
}

func (j *Jina) Extract(ctx context.Context, key string, r ExtractRequest) (*ExtractResponse, error) {
	return jinaExtract(ctx, j.h, "jina", j.h.baseURL("jina", "https://r.jina.ai"), key, j.headers(key), r)
}

func (j *Jina) Check(ctx context.Context, key string) (*Quota, error) {
	_, err := j.Extract(ctx, key, ExtractRequest{URLs: []string{"https://example.com"}})
	if err != nil {
		return nil, err
	}
	return &Quota{Note: "key works"}, nil
}

// ---------- Local Jina ----------

// JinaLocal connects to a self-hosted Jina Reader instance (e.g. ghcr.io/jina-ai/reader:oss).
// It has no default URL and only activates once base_url is configured.
type JinaLocal struct{ h *httpc }

func (j *JinaLocal) Info() Info {
	return Info{Name: "jina_local", Title: "本地 Jina", Search: false, Extract: true, ExtractKeyless: true, RequiresBaseURL: true,
		CostUnit: "tokens", SignupURL: "https://github.com/jina-ai/reader", KeyHint: "可选（本地部署通常免 Key）",
		Notes: "自建开源 Jina Reader（如 docker run -p 3000:8081 ghcr.io/jina-ai/reader:oss），在路由页填写 Base URL 后生效，仅支持网页正文提取。"}
}

func (j *JinaLocal) headers(key string) map[string]string {
	h := map[string]string{"X-Return-Format": "markdown"}
	if key != "" {
		h["Authorization"] = "Bearer " + key
	}
	return h
}

func (j *JinaLocal) Search(ctx context.Context, key string, r SearchRequest) (*SearchResponse, error) {
	return nil, ErrUnsupported
}

func (j *JinaLocal) Extract(ctx context.Context, key string, r ExtractRequest) (*ExtractResponse, error) {
	base := j.h.baseURL("jina_local", "")
	if base == "" {
		return nil, &apierr.Error{Provider: "jina_local", Kind: apierr.BadRequest, Message: "未配置本地 Jina 的 Base URL（请在路由页设置）"}
	}
	return jinaExtract(ctx, j.h, "jina_local", base, key, j.headers(key), r)
}

func (j *JinaLocal) Check(ctx context.Context, key string) (*Quota, error) {
	_, err := j.Extract(ctx, key, ExtractRequest{URLs: []string{"https://example.com"}})
	if err != nil {
		return nil, err
	}
	return &Quota{Note: "local jina works"}, nil
}
