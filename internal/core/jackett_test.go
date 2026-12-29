package core

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
)

const sampleTorznab = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
    <title>Jackett</title>
    <item>
      <title>Ubuntu 24.04 ISO</title>
      <link>http://jackett.local/api/v2.0/indexers/foo/download?path=abc&amp;apikey=secret</link>
      <guid>https://tracker.example/details/1?apikey=secret</guid>
      <comments>https://tracker.example/details/1?apikey=secret</comments>
      <pubDate>Mon, 28 Dec 2026 15:52:09 -0000</pubDate>
      <size>123456</size>
      <category>2000</category>
      <jackettindexer>TrackerA</jackettindexer>
      <torznab:attr name="magneturl" value="magnet:?xt=urn:btih:4d4283d4108310384f4b5a46aaa73fa3fc41c85c&amp;dn=Ubuntu" />
      <torznab:attr name="seeders" value="42" />
      <torznab:attr name="peers" value="7" />
      <torznab:attr name="infohash" value="4D4283D4108310384F4B5A46AAA73FA3FC41C85C" />
    </item>
  </channel>
</rss>`

func TestNormalizeJackettConfig(t *testing.T) {
	got, err := normalizeJackettURL(" http://localhost:9117/ ")
	if err != nil || got != "http://localhost:9117" {
		t.Fatalf("unexpected URL %q (%v)", got, err)
	}
	if _, err := normalizeJackettURL("file:///etc/passwd"); err == nil {
		t.Fatal("expected file URL to be rejected")
	}
	if _, err := normalizeJackettURL("http://user:pass@localhost:9117"); err == nil {
		t.Fatal("expected URL with credentials to be rejected")
	}
	if _, err := normalizeJackettAPIKey(" key with spaces "); err == nil {
		t.Fatal("expected API key with whitespace to be rejected")
	}
}

func TestSavLoadJackettConfig(t *testing.T) {
	previousConfigDir := Dirconfig.ConfigDir
	Dirconfig.ConfigDir = t.TempDir()
	defer func() { Dirconfig.ConfigDir = previousConfigDir }()

	cfg := jackettConfig{URL: "http://localhost:9117", APIKey: "test-key"}
	if err := saveJackettConfig(cfg); err != nil {
		t.Fatalf("save failed: %v", err)
	}
	loaded, err := readJackettConfig()
	if err != nil {
		t.Fatalf("read failed: %v", err)
	}
	if loaded != cfg {
		t.Fatalf("unexpected config %+v", loaded)
	}
	if err := removeJackettConfig(); err != nil {
		t.Fatalf("remove failed: %v", err)
	}
	if _, err := os.Stat(jackettConfigPath()); !os.IsNotExist(err) {
		t.Fatalf("expected config file to be removed: %v", err)
	}
}

func TestParseTorznabFeed(t *testing.T) {
	cfg := jackettConfig{URL: "http://jackett.local", APIKey: "secret"}
	results, err := parseTorznabFeed([]byte(sampleTorznab), cfg)
	if err != nil {
		t.Fatalf("parseTorznabFeed failed: %v", err)
	}
	if len(results) != 1 {
		t.Fatalf("expected 1 result, got %d", len(results))
	}
	result := results[0]
	if result.Title != "Ubuntu 24.04 ISO" || result.Indexer != "TrackerA" || result.Category != "Movies" {
		t.Errorf("unexpected result metadata: %+v", result)
	}
	if result.Size != 123456 || result.Seeders != 42 || result.Peers != 7 {
		t.Errorf("unexpected numeric fields: %+v", result)
	}
	if result.InfoHash != "4d4283d4108310384f4b5a46aaa73fa3fc41c85c" {
		t.Errorf("unexpected infohash %q", result.InfoHash)
	}
	if !strings.HasPrefix(result.MagnetURL, "magnet:?xt=urn:btih:") {
		t.Errorf("unexpected magnet URL %q", result.MagnetURL)
	}
	if strings.Contains(result.DetailsURL, "secret") || strings.Contains(result.DetailsURL, "apikey") {
		t.Errorf("details URL leaked the API key: %q", result.DetailsURL)
	}
	if !strings.HasPrefix(result.DownloadURL, "/api/jackett/download?link=") {
		t.Fatalf("unexpected download proxy URL %q", result.DownloadURL)
	}
	decoded, err := url.QueryUnescape(strings.TrimPrefix(result.DownloadURL, "/api/jackett/download?link="))
	if err != nil {
		t.Fatalf("could not decode proxy URL: %v", err)
	}
	if strings.Contains(decoded, "secret") || strings.Contains(decoded, "apikey") {
		t.Errorf("download URL leaked the API key: %q", decoded)
	}
}

func TestFetchJackettSearch(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("apikey") != "test-key" {
			t.Error("missing or wrong apikey")
		}
		if r.URL.Query().Get("t") != "search" || r.URL.Query().Get("q") != "ubuntu" {
			t.Errorf("unexpected search params: %v", r.URL.Query())
		}
		_, _ = w.Write([]byte(sampleTorznab))
	}))
	defer server.Close()

	cfg := jackettConfig{URL: server.URL, APIKey: "test-key"}
	results, err := fetchJackettSearch(context.Background(), server.Client(), cfg, "ubuntu", 25, 0)
	if err != nil {
		t.Fatalf("search failed: %v", err)
	}
	if len(results) != 1 {
		t.Fatalf("expected 1 result, got %d", len(results))
	}
}

func TestJackettConfigRequiresAuth(t *testing.T) {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/jackett/config", nil)
	JackettConfig(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d", rec.Code)
	}
}
