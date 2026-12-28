package providers

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/joejoe168168/multi-search-mcp/internal/apierr"
)

// Keenable: independent web search & page fetch API for AI agents.
// Both search and fetch work without an API key via /v1/*/public (IP rate limited);
// an API key (keen_...) unlocks 100k free requests/month and org-level rate limits.
type Keenable struct{ h *httpc }

func (k *Keenable) Info() Info {
	return Info{
		Name: "keenable", Title: "Keenable",
		Search: true, Extract: true, SearchKeyless: true, ExtractKeyless: true,
		CostUnit: "credits", SignupURL: "https://app.keenable.ai/signup", KeyHint: "keen_…",
		Notes: "面向 AI Agent 的独立搜索引擎与 Markdown 抓取服务：搜索与抓取均支持免 Key（按 IP 限流）；配置免费 Key 可享每月 10 万次免费额度（10 QPS）。",
	}
}

func (k *Keenable) headers(key string) map[string]string {
	if key != "" {
		return map[string]string{"X-API-Key": key}
	}
	return map[string]string{"X-Keenable-Title": "SearchHub"}
}

func keenableClassify(status int, body []byte) apierr.Kind {
	if status == 402 {
		return apierr.Quota
	}
	var e struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(body, &e)
	switch e.Code {
	case "missing_api_key", "invalid_api_key":
		return apierr.Invalid
	case "rate_limited", "rate_limit_per_second", "public_rate_limit_per_second", "public_domain_requires_api_key":
		return apierr.Rate
	}
	return ""
}

func (k *Keenable) Search(ctx context.Context, key string, r SearchRequest) (*SearchResponse, error) {
	q := r.Query
	body := map[string]any{
		"max_results": clampInt(r.MaxResults, 1, 50),
	}
	if len(r.IncludeDomains) == 1 {
		body["site"] = r.IncludeDomains[0]
	} else if len(r.IncludeDomains) > 1 {
		q = siteOps(q, r.IncludeDomains, nil)
	}
	body["query"] = q
	if len(r.ExcludeDomains) > 0 {
		body["exclude_domains"] = r.ExcludeDomains
	}
	if r.SnippetChars > 0 {
		body["snippet_max_length"] = clampInt(r.SnippetChars, 180, 10000)
	}
	if r.Depth == "fast" {
		body["mode"] = "realtime"
	} else if r.Depth == "basic" || r.Depth == "advanced" {
		body["mode"] = "pro"
	}
	if pa := keenablePublishedAfter(r.TimeRange); pa != "" {
		body["published_after"] = pa
	}

	path := "/v1/search/public"
	if key != "" {
		path = "/v1/search"
	}
	var out struct {
		Results []struct {
			Title       string `json:"title"`
			URL         string `json:"url"`
			Snippet     string `json:"snippet"`
			PublishedAt string `json:"published_at"`
		} `json:"results"`
		Usage *struct {
			Credits float64 `json:"credits"`
		} `json:"usage"`
	}
	base := k.h.baseURL("keenable", "https://api.keenable.ai")
	err := k.h.do(ctx, call{
		provider: "keenable", method: "POST", url: base + path,
		key: key, headers: k.headers(key), body: body, classify: keenableClassify,
	}, &out)
	if err != nil {
		return nil, err
	}
	resp := &SearchResponse{}
	if out.Usage != nil {
		resp.Cost = out.Usage.Credits
	}
	for _, x := range out.Results {
		resp.Results = append(resp.Results, Result{
			Title:     clean(x.Title, 300),
			URL:       x.URL,
			Snippet:   clean(x.Snippet, r.SnippetChars),
			Published: normDate(x.PublishedAt),
		})
	}
	return resp, nil
}

func (k *Keenable) Extract(ctx context.Context, key string, r ExtractRequest) (*ExtractResponse, error) {
	urls := r.URLs
	limit := 10
	if key != "" {
		limit = 20
	}
	if len(urls) > limit {
		urls = urls[:limit]
	}
	content := map[string]any{}
	if r.MaxChars > 0 {
		content["max_chars"] = clampInt(r.MaxChars, 1000, 50000)
	}
	if q := strings.TrimSpace(r.Query); q != "" {
		runes := []rune(q)
		if len(runes) > 2000 {
			q = string(runes[:2000])
		}
		content["prompt"] = q
	}
	body := map[string]any{"urls": urls}
	if len(content) > 0 {
		body["content"] = content
	}

	path := "/v1/fetch/public"
	if key != "" {
		path = "/v1/fetch"
	}
	var out struct {
		Results []struct {
			URL         string `json:"url"`
			Title       string `json:"title"`
			Content     string `json:"content"`
			PublishedAt string `json:"published_at"`
			Error       *struct {
				Code    string `json:"code"`
				Message string `json:"message"`
			} `json:"error"`
			Usage *struct {
				Credits float64 `json:"credits"`
			} `json:"usage"`
		} `json:"results"`
	}
	base := k.h.baseURL("keenable", "https://api.keenable.ai")
	err := k.h.do(ctx, call{
		provider: "keenable", method: "POST", url: base + path,
		key: key, headers: k.headers(key), body: body, classify: keenableClassify,
	}, &out)
	if err != nil {
		return nil, err
	}
	resp := &ExtractResponse{}
	for i, x := range out.Results {
		u := x.URL
		if u == "" && i < len(urls) {
			u = urls[i]
		}
		p := Page{URL: u, Title: x.Title, Content: x.Content, Published: normDate(x.PublishedAt)}
		if x.Error != nil && (x.Error.Message != "" || x.Error.Code != "") {
			if x.Error.Message != "" {
				p.Error = x.Error.Message
			} else {
				p.Error = x.Error.Code
			}
		}
		if x.Usage != nil {
			resp.Cost += x.Usage.Credits
		}
		resp.Pages = append(resp.Pages, p)
	}
	return resp, nil
}

func (k *Keenable) Check(ctx context.Context, key string) (*Quota, error) {
	base := k.h.baseURL("keenable", "https://api.keenable.ai")
	var out map[string]any
	if err := k.h.do(ctx, call{
		provider: "keenable", method: "GET", url: base + "/v1/auth/user",
		key: key, headers: k.headers(key), classify: keenableClassify,
	}, &out); err != nil {
		return nil, err
	}
	return &Quota{Note: "key works"}, nil
}

func keenablePublishedAfter(tr string) string {
	switch tr {
	case "day":
		return "1d"
	case "week":
		return "7d"
	case "month":
		return "30d"
	case "year":
		return "1y"
	default:
		return ""
	}
}
