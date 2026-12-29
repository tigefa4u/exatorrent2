package core

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
)

const sampleNyaaRSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:atom="http://www.w3.org/2005/Atom" xmlns:nyaa="https://nyaa.si/xmlns/nyaa" version="2.0">
  <channel>
    <title>Nyaa - Home - Torrent File RSS</title>
    <description>RSS Feed for Home</description>
    <link>https://nyaa.si/</link>
    <item>
      <title>[Judas] PSYЯEN (PSYREN) - S01E10</title>
      <link>https://nyaa.si/download/2202112.torrent</link>
      <guid isPermaLink="true">https://nyaa.si/view/2202112</guid>
      <pubDate>Mon, 28 Dec 2026 15:52:09 -0000</pubDate>
      <nyaa:seeders>125</nyaa:seeders>
      <nyaa:leechers>3</nyaa:leechers>
      <nyaa:downloads>688</nyaa:downloads>
      <nyaa:infoHash>4d4283d4108310384f4b5a46aaa73fa3fc41c85c</nyaa:infoHash>
      <nyaa:category>Anime - English-translated</nyaa:category>
      <nyaa:size>447.9 MiB</nyaa:size>
      <nyaa:trusted>No</nyaa:trusted>
      <nyaa:remake>Yes</nyaa:remake>
    </item>
    <item>
      <title>Second release</title>
      <link>https://evil.example/download.torrent</link>
      <guid>http://nyaa.si/view/2</guid>
      <pubDate>Sun, 27 Dec 2026 22:58:15 -0000</pubDate>
      <nyaa:seeders>90</nyaa:seeders>
      <nyaa:leechers>19</nyaa:leechers>
      <nyaa:downloads>759</nyaa:downloads>
      <nyaa:infoHash>1A908058BAE650A0309E9D463405BC370B572B9F</nyaa:infoHash>
      <nyaa:category>Anime - English-translated</nyaa:category>
      <nyaa:size>4.1 GiB</nyaa:size>
      <nyaa:trusted>Yes</nyaa:trusted>
      <nyaa:remake>No</nyaa:remake>
    </item>
  </channel>
</rss>`

func resetRSSRunFeed(t *testing.T) {
	t.Helper()
	rssRunMu.Lock()
	rssRunFeeds = map[string]*rssFeedResponse{}
	rssRunMu.Unlock()
	t.Cleanup(func() {
		rssRunMu.Lock()
		rssRunFeeds = map[string]*rssFeedResponse{}
		rssRunMu.Unlock()
	})
}

func useNyaaRSSTestBase(t *testing.T, serverURL string) {
	t.Helper()
	previous := nyaaRSSBaseURL
	nyaaRSSBaseURL = serverURL + "/?page=rss&u="
	t.Cleanup(func() { nyaaRSSBaseURL = previous })
}

func TestNyaaRSSSourceURL(t *testing.T) {
	if got := nyaaRSSSourceURL("Judas"); got != "https://nyaa.si/?page=rss&u=Judas" {
		t.Fatalf("unexpected source URL %q", got)
	}
}

func TestParseNyaaRSS(t *testing.T) {
	title, items, err := parseNyaaRSS([]byte(sampleNyaaRSS))
	if err != nil {
		t.Fatalf("parseNyaaRSS returned error: %v", err)
	}
	if title != "Nyaa - Home - Torrent File RSS" {
		t.Fatalf("unexpected feed title %q", title)
	}
	if len(items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(items))
	}

	first := items[0]
	if first.Title != "[Judas] PSYЯEN (PSYREN) - S01E10" {
		t.Errorf("unexpected title %q", first.Title)
	}
	if first.PageURL != "https://nyaa.si/view/2202112" {
		t.Errorf("unexpected page URL %q", first.PageURL)
	}
	if first.TorrentURL != "https://nyaa.si/download/2202112.torrent" {
		t.Errorf("unexpected torrent URL %q", first.TorrentURL)
	}
	if first.InfoHash != "4d4283d4108310384f4b5a46aaa73fa3fc41c85c" {
		t.Errorf("unexpected infohash %q", first.InfoHash)
	}
	if !strings.HasPrefix(first.MagnetURL, "magnet:?xt=urn:btih:4d4283d4108310384f4b5a46aaa73fa3fc41c85c&dn=") {
		t.Errorf("unexpected magnet URL %q", first.MagnetURL)
	}
	if first.PublishedAt != "2026-12-28T15:52:09Z" {
		t.Errorf("unexpected published time %q", first.PublishedAt)
	}
	if first.Seeders != 125 || first.Leechers != 3 || first.Downloads != 688 {
		t.Errorf("unexpected peer counts: %+v", first)
	}
	if first.Trusted || !first.Remake {
		t.Errorf("unexpected flags: trusted=%v remake=%v", first.Trusted, first.Remake)
	}

	second := items[1]
	if second.PageURL != "" || second.TorrentURL != "" {
		t.Errorf("expected unsafe links to be filtered, got page=%q torrent=%q", second.PageURL, second.TorrentURL)
	}
	if !second.Trusted || second.Remake {
		t.Errorf("unexpected second item flags: trusted=%v remake=%v", second.Trusted, second.Remake)
	}
}

func TestNormalizeNyaaUser(t *testing.T) {
	if got, err := normalizeNyaaUser(""); err != nil || got != nyaaRSSDefaultUser {
		t.Fatalf("expected default user %q, got %q (%v)", nyaaRSSDefaultUser, got, err)
	}
	if got, err := normalizeNyaaUser(" Another_User-1 "); err != nil || got != "Another_User-1" {
		t.Fatalf("expected valid user, got %q (%v)", got, err)
	}
	for _, bad := range []string{"a b", "../Judas", "user?x=1", "user/name"} {
		if _, err := normalizeNyaaUser(bad); err == nil {
			t.Errorf("expected %q to be rejected", bad)
		}
	}
}

func TestFetchNyaaRSS(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("User-Agent") == "" {
			t.Error("expected a User-Agent header")
		}
		w.Header().Set("Content-Type", "application/rss+xml")
		_, _ = w.Write([]byte(sampleNyaaRSS))
	}))
	defer server.Close()

	useNyaaRSSTestBase(t, server.URL)
	feed, err := fetchNyaaRSS(context.Background(), server.Client(), "Judas")
	if err != nil {
		t.Fatalf("fetchNyaaRSS returned error: %v", err)
	}
	if feed.User != "Judas" {
		t.Errorf("unexpected user %q", feed.User)
	}
	if feed.Source != server.URL+"/?page=rss&u=Judas" {
		t.Errorf("unexpected source %q", feed.Source)
	}
	if len(feed.Items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(feed.Items))
	}
}

func TestFetchNyaaRSSRejectsHTTPError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "upstream failed", http.StatusBadGateway)
	}))
	defer server.Close()

	useNyaaRSSTestBase(t, server.URL)
	if _, err := fetchNyaaRSS(context.Background(), server.Client(), "Judas"); err == nil {
		t.Fatal("expected an error for a non-2xx response")
	}
}

func TestLoadNyaaRSSFetchesOncePerRun(t *testing.T) {
	resetRSSRunFeed(t)
	previousCacheDir := Dirconfig.CacheDir
	Dirconfig.CacheDir = t.TempDir()
	defer func() { Dirconfig.CacheDir = previousCacheDir }()

	var hits atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		_, _ = w.Write([]byte(sampleNyaaRSS))
	}))
	defer server.Close()
	useNyaaRSSTestBase(t, server.URL)

	for i := 0; i < 2; i++ {
		if _, err := loadNyaaRSS(context.Background(), server.Client(), "Judas", false); err != nil {
			t.Fatalf("load #%d failed: %v", i+1, err)
		}
	}
	if hits.Load() != 1 {
		t.Fatalf("expected 1 upstream fetch per server run, got %d", hits.Load())
	}
	if _, err := loadNyaaRSS(context.Background(), server.Client(), "Judas", true); err != nil {
		t.Fatalf("forced refresh failed: %v", err)
	}
	if hits.Load() != 2 {
		t.Fatalf("expected manual refresh to fetch live, got %d fetches", hits.Load())
	}
}

func TestLoadNyaaRSSUsesPerUserCache(t *testing.T) {
	resetRSSRunFeed(t)
	previousCacheDir := Dirconfig.CacheDir
	Dirconfig.CacheDir = t.TempDir()
	defer func() { Dirconfig.CacheDir = previousCacheDir }()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(sampleNyaaRSS))
	}))
	defer server.Close()
	useNyaaRSSTestBase(t, server.URL)

	if _, err := loadNyaaRSS(context.Background(), server.Client(), "Judas", false); err != nil {
		t.Fatalf("Judas load failed: %v", err)
	}
	if _, err := loadNyaaRSS(context.Background(), server.Client(), "AnotherAuthor", false); err != nil {
		t.Fatalf("another author load failed: %v", err)
	}
	if _, err := os.Stat(rssCachePath("Judas")); err != nil {
		t.Errorf("expected Judas cache file: %v", err)
	}
	if _, err := os.Stat(rssCachePath("AnotherAuthor")); err != nil {
		t.Errorf("expected AnotherAuthor cache file: %v", err)
	}
}

func TestLoadNyaaRSSFallsBackToCache(t *testing.T) {
	resetRSSRunFeed(t)
	previousCacheDir := Dirconfig.CacheDir
	Dirconfig.CacheDir = t.TempDir()
	defer func() { Dirconfig.CacheDir = previousCacheDir }()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(sampleNyaaRSS))
	}))
	useNyaaRSSTestBase(t, server.URL)
	live, err := loadNyaaRSS(context.Background(), server.Client(), "Judas", false)
	if err != nil {
		t.Fatalf("live load failed: %v", err)
	}
	if live.Stale {
		t.Fatal("live feed should not be marked stale")
	}
	if _, err := os.Stat(rssCachePath("Judas")); err != nil {
		t.Fatalf("expected RSS cache file to be written: %v", err)
	}

	server.Close()
	saved, err := loadNyaaRSS(context.Background(), server.Client(), "Judas", true)
	if err != nil {
		t.Fatalf("expected cached fallback, got error: %v", err)
	}
	if !saved.Stale {
		t.Fatal("cached fallback should be marked stale")
	}
	if len(saved.Items) != 2 {
		t.Fatalf("expected 2 cached items, got %d", len(saved.Items))
	}
}

func TestLoadNyaaRSSFailsWithoutCache(t *testing.T) {
	resetRSSRunFeed(t)
	previousCacheDir := Dirconfig.CacheDir
	Dirconfig.CacheDir = t.TempDir()
	defer func() { Dirconfig.CacheDir = previousCacheDir }()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "down", http.StatusBadGateway)
	}))
	defer server.Close()
	useNyaaRSSTestBase(t, server.URL)

	if _, err := loadNyaaRSS(context.Background(), server.Client(), "Judas", false); err == nil {
		t.Fatal("expected an error when neither live nor cached feed is available")
	}
}

func TestNyaaRSSRequiresAuth(t *testing.T) {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/rss", nil)
	NyaaRSS(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d", rec.Code)
	}
}
