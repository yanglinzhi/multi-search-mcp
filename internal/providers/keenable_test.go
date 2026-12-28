package providers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/joejoe168168/multi-search-mcp/internal/apierr"
	"github.com/joejoe168168/multi-search-mcp/internal/config"
)

func TestKeenableSearchFetchAndCheck(t *testing.T) {
	var lastPath, lastKey, lastTitle string
	var lastBody map[string]any

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lastPath = r.URL.Path
		lastKey = r.Header.Get("X-API-Key")
		lastTitle = r.Header.Get("X-Keenable-Title")
		lastBody = nil
		if r.Body != nil {
			_ = json.NewDecoder(r.Body).Decode(&lastBody)
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/v1/search/public", "/v1/search":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"query": "go 1.27",
				"mode":  "pro",
				"results": []map[string]any{
					{
						"title":        "Go 1.27 Release Notes",
						"url":          "https://go.dev/doc/go1.27",
						"snippet":      "Summary of Go 1.27 changes.",
						"published_at": "2026-08-12T00:00:00Z",
					},
				},
				"usage": map[string]any{"credits": 1},
			})
		case "/v1/fetch/public", "/v1/fetch":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"results": []map[string]any{
					{
						"url":     "https://go.dev/doc/go1.27",
						"title":   "Go 1.27 Release Notes",
						"content": "# Go 1.27\nClean markdown.",
						"usage":   map[string]any{"credits": 1},
					},
				},
			})
		case "/v1/auth/user":
			if lastKey != "keen_test_1234567890" {
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]any{"code": "invalid_api_key", "message": "Invalid API key"})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "u_1"})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	settings := config.Defaults()
	ps := settings.Providers["keenable"]
	ps.BaseURL = srv.URL
	settings.Providers["keenable"] = ps
	live := config.NewLive(settings)

	kn, ok := Registry(live)["keenable"]
	if !ok {
		t.Fatal("keenable not registered")
	}
	info := kn.Info()
	if !info.Search || !info.Extract || !info.SearchKeyless || !info.ExtractKeyless {
		t.Fatalf("unexpected keenable info: %+v", info)
	}

	// Keyless search -> /v1/search/public + X-Keenable-Title
	sr, err := kn.Search(context.Background(), "", SearchRequest{
		Query: "go 1.27", MaxResults: 5, SnippetChars: 300, TimeRange: "week", IncludeDomains: []string{"go.dev"},
	})
	if err != nil {
		t.Fatalf("keyless Search failed: %v", err)
	}
	if lastPath != "/v1/search/public" || lastKey != "" || lastTitle != "SearchHub" {
		t.Fatalf("unexpected keyless search request: path=%q key=%q title=%q", lastPath, lastKey, lastTitle)
	}
	if lastBody["site"] != "go.dev" || lastBody["published_after"] != "7d" {
		t.Fatalf("unexpected search body: %+v", lastBody)
	}
	if len(sr.Results) != 1 || sr.Results[0].Published != "2026-08-12" {
		t.Fatalf("unexpected search results: %+v", sr)
	}

	// Keyed fetch -> /v1/fetch + X-API-Key
	er, err := kn.Extract(context.Background(), "keen_test_1234567890", ExtractRequest{
		URLs: []string{"https://go.dev/doc/go1.27"}, MaxChars: 4000, Query: "summarize",
	})
	if err != nil {
		t.Fatalf("keyed Extract failed: %v", err)
	}
	if lastPath != "/v1/fetch" || lastKey != "keen_test_1234567890" {
		t.Fatalf("unexpected keyed fetch request: path=%q key=%q", lastPath, lastKey)
	}
	if len(er.Pages) != 1 || !strings.Contains(er.Pages[0].Content, "Clean markdown.") || er.Cost != 1 {
		t.Fatalf("unexpected extract response: %+v", er)
	}

	// Key check -> /v1/auth/user
	if _, err := kn.Check(context.Background(), "keen_test_1234567890"); err != nil {
		t.Fatalf("Check valid key failed: %v", err)
	}
	if _, err := kn.Check(context.Background(), "keen_bad"); apierr.KindOf(err) != apierr.Invalid {
		t.Fatalf("Check invalid key kind = %v, want Invalid (err=%v)", apierr.KindOf(err), err)
	}
}
