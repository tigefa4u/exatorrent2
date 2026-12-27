package web

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func newTestHandler() http.Handler {
	return newFrontEndHandler(fstest.MapFS{
		"index.html":     {Data: []byte("<!doctype html><div id=\"app\"></div>")},
		"index.js":       {Data: []byte(strings.Repeat("console.log('hello');\n", 100))},
		"assets/app.css": {Data: []byte("body { background: black; }")},
	})
}

func TestFrontEndHandlerNavigationAndSecurityHeaders(t *testing.T) {
	h := newTestHandler()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/torrent/abc", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("deep link status = %d, want 200", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `id="app"`) {
		t.Fatalf("deep link body = %q, want index.html", rec.Body.String())
	}
	if rec.Header().Get("Content-Security-Policy") == "" ||
		rec.Header().Get("X-Content-Type-Options") != "nosniff" ||
		rec.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatalf("missing security headers: %v", rec.Header())
	}
	if rec.Header().Get("Cache-Control") != "no-cache" || rec.Header().Get("ETag") == "" {
		t.Fatalf("missing cache headers: %v", rec.Header())
	}
}

func TestFrontEndHandlerMissingAssetAndAPI(t *testing.T) {
	h := newTestHandler()
	for _, target := range []string{"/missing.js", "/api/unknown", "/missing.css"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		if rec.Code != http.StatusNotFound {
			t.Fatalf("GET %s = %d, want 404", target, rec.Code)
		}
	}
}

func TestFrontEndHandlerETagAndGzip(t *testing.T) {
	h := newTestHandler()
	req := httptest.NewRequest(http.MethodGet, "/index.js", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("gzip response = %d encoding=%q", rec.Code, rec.Header().Get("Content-Encoding"))
	}
	zr, err := gzip.NewReader(rec.Body)
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(zr)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(body), "console.log") {
		t.Fatal("gzip response body is not index.js")
	}
	etag := rec.Header().Get("ETag")
	req = httptest.NewRequest(http.MethodGet, "/index.js", nil)
	req.Header.Set("If-None-Match", etag)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotModified {
		t.Fatalf("If-None-Match status = %d, want 304", rec.Code)
	}
}

func TestFrontEndHandlerMethodNotAllowed(t *testing.T) {
	h := newTestHandler()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST / = %d, want 405", rec.Code)
	}
}
