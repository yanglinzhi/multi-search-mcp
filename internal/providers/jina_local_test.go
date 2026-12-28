package providers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/joejoe168168/multi-search-mcp/internal/config"
)

func TestJinaLocalLifecycle(t *testing.T) {
	settings := config.Defaults()
	live := config.NewLive(settings)
	reg := Registry(live)

	jl, ok := reg["jina_local"]
	if !ok {
		t.Fatal("jina_local not registered")
	}
	if _, ok := reg["jina"]; !ok {
		t.Fatal("cloud jina not registered")
	}

	info := jl.Info()
	if info.Search || !info.Extract || !info.ExtractKeyless || !info.RequiresBaseURL {
		t.Fatalf("unexpected jina_local info: %+v", info)
	}

	// Search is unsupported for self-hosted Jina Reader.
	if _, err := jl.Search(context.Background(), "", SearchRequest{Query: "go"}); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("Search err = %v, want ErrUnsupported", err)
	}

	// Without base_url, Extract fails fast without dialing.
	if _, err := jl.Extract(context.Background(), "", ExtractRequest{URLs: []string{"https://example.com"}}); err == nil {
		t.Fatal("expected error when jina_local base_url is empty")
	}

	// With base_url configured, keyless Extract hits {base_url}/{url}.
	var gotPath, gotAccept, gotFormat string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotAccept = r.Header.Get("Accept")
		gotFormat = r.Header.Get("X-Return-Format")
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": map[string]any{
				"title":   "Example Domain",
				"url":     "https://example.com",
				"content": "# Example\nHello from local Jina",
				"usage":   map[string]any{"tokens": 12},
			},
		})
	}))
	defer srv.Close()

	ps := settings.Providers["jina_local"]
	ps.BaseURL = srv.URL
	settings.Providers["jina_local"] = ps
	live.Set(settings)

	resp, err := jl.Extract(context.Background(), "", ExtractRequest{URLs: []string{"https://example.com"}})
	if err != nil {
		t.Fatalf("Extract failed: %v", err)
	}
	if !strings.HasSuffix(gotPath, "/https://example.com") {
		t.Fatalf("unexpected request path: %q", gotPath)
	}
	if gotAccept != "application/json" || gotFormat != "markdown" {
		t.Fatalf("unexpected headers: Accept=%q X-Return-Format=%q", gotAccept, gotFormat)
	}
	if len(resp.Pages) != 1 || resp.Pages[0].Title != "Example Domain" || !strings.Contains(resp.Pages[0].Content, "Hello from local Jina") {
		t.Fatalf("unexpected extract response: %+v", resp)
	}
}
