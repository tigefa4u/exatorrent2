package core

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	nyaaRSSDefaultUser = "Judas"
	nyaaRSSMaxBytes    = 2 << 20
	nyaaRSSCachePrefix = "nyaa-rss-"
)

var (
	nyaaRSSBaseURL = "https://nyaa.si/?page=rss&u="
	rssRunMu       sync.Mutex
	rssRunFeeds    = map[string]*rssFeedResponse{}
)

type rssItem struct {
	Title       string `json:"title"`
	PageURL     string `json:"pageUrl"`
	TorrentURL  string `json:"torrentUrl"`
	MagnetURL   string `json:"magnetUrl"`
	InfoHash    string `json:"infoHash"`
	Category    string `json:"category"`
	Size        string `json:"size"`
	PublishedAt string `json:"publishedAt"`
	Seeders     int    `json:"seeders"`
	Leechers    int    `json:"leechers"`
	Downloads   int    `json:"downloads"`
	Trusted     bool   `json:"trusted"`
	Remake      bool   `json:"remake"`
}

type rssFeedResponse struct {
	User      string    `json:"user"`
	Source    string    `json:"source"`
	FeedTitle string    `json:"feedTitle"`
	FetchedAt string    `json:"fetchedAt"`
	Stale     bool      `json:"stale"`
	Items     []rssItem `json:"items"`
}

type nyaaRSSDocument struct {
	Channel struct {
		Title string `xml:"title"`
		Items []struct {
			Title     string `xml:"title"`
			Link      string `xml:"link"`
			GUID      string `xml:"guid"`
			PubDate   string `xml:"pubDate"`
			Seeders   int    `xml:"seeders"`
			Leechers  int    `xml:"leechers"`
			Downloads int    `xml:"downloads"`
			InfoHash  string `xml:"infoHash"`
			Category  string `xml:"category"`
			Size      string `xml:"size"`
			Trusted   string `xml:"trusted"`
			Remake    string `xml:"remake"`
		} `xml:"item"`
	} `xml:"channel"`
}

func NyaaRSS(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	if _, _, _, err := authHelper(w, r); err != nil {
		return
	}
	user, err := normalizeNyaaUser(r.URL.Query().Get("user"))
	if err != nil {
		http.Error(w, "Invalid Nyaa user", http.StatusBadRequest)
		return
	}
	forceRefresh := r.URL.Query().Get("refresh") == "1"
	feed, err := loadNyaaRSS(r.Context(), httpClient, user, forceRefresh)
	if err != nil {
		Warn.Printf("rss feed unavailable: %v", err)
		http.Error(w, "Could not load RSS feed", http.StatusBadGateway)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	if err := json.NewEncoder(w).Encode(feed); err != nil {
		Warn.Printf("rss feed encode failed: %v", err)
	}
}

func normalizeNyaaUser(raw string) (string, error) {
	user := strings.TrimSpace(raw)
	if user == "" {
		return nyaaRSSDefaultUser, nil
	}
	if len(user) > 64 {
		return "", fmt.Errorf("invalid nyaa user")
	}
	for _, c := range user {
		valid := (c >= 'a' && c <= 'z') ||
			(c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') ||
			c == '_' || c == '-' || c == '.'
		if !valid {
			return "", fmt.Errorf("invalid nyaa user")
		}
	}
	return user, nil
}

func nyaaRSSSourceURL(user string) string {
	return nyaaRSSBaseURL + url.QueryEscape(user)
}

func loadNyaaRSS(ctx context.Context, client *http.Client, user string, forceRefresh bool) (*rssFeedResponse, error) {
	rssRunMu.Lock()
	defer rssRunMu.Unlock()

	key := strings.ToLower(user)
	if !forceRefresh && rssRunFeeds[key] != nil {
		return cloneRSSFeed(rssRunFeeds[key]), nil
	}

	feed, err := fetchNyaaRSS(ctx, client, user)
	if err == nil {
		if saveErr := writeRSSCache(user, feed); saveErr != nil {
			Warn.Printf("rss cache write failed: %v", saveErr)
		}
		rssRunFeeds[key] = feed
		return cloneRSSFeed(feed), nil
	}

	Warn.Printf("rss live fetch failed, trying saved feed: %v", err)
	if cached, cacheErr := readRSSCache(user); cacheErr == nil {
		cached.Stale = true
		rssRunFeeds[key] = cached
		return cloneRSSFeed(cached), nil
	} else if rssRunFeeds[key] != nil {
		previous := cloneRSSFeed(rssRunFeeds[key])
		previous.Stale = true
		return previous, nil
	} else {
		return nil, fmt.Errorf("live fetch failed (%v), and no saved feed is available (%v)", err, cacheErr)
	}
}

func cloneRSSFeed(feed *rssFeedResponse) *rssFeedResponse {
	if feed == nil {
		return nil
	}
	copied := *feed
	copied.Items = append([]rssItem(nil), feed.Items...)
	return &copied
}

func rssCachePath(user string) string {
	return filepath.Join(Dirconfig.CacheDir, nyaaRSSCachePrefix+strings.ToLower(user)+".json")
}

func writeRSSCache(user string, feed *rssFeedResponse) error {
	if Dirconfig.CacheDir == "" {
		return fmt.Errorf("cache directory is not configured")
	}
	if err := os.MkdirAll(Dirconfig.CacheDir, 0o700); err != nil {
		return err
	}
	data, err := json.Marshal(feed)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(Dirconfig.CacheDir, "nyaa-rss-*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer func() { _ = os.Remove(tmpName) }()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, rssCachePath(user))
}

func readRSSCache(user string) (*rssFeedResponse, error) {
	data, err := os.ReadFile(rssCachePath(user))
	if err != nil {
		return nil, err
	}
	var feed rssFeedResponse
	if err := json.Unmarshal(data, &feed); err != nil {
		return nil, err
	}
	return &feed, nil
}

func fetchNyaaRSS(ctx context.Context, client *http.Client, user string) (*rssFeedResponse, error) {
	sourceURL := nyaaRSSSourceURL(user)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sourceURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/rss+xml, application/xml;q=0.9, */*;q=0.8")
	req.Header.Set("User-Agent", "exatorrent-rss/1.0")
	resp, err := client.Do(req)
	if err != nil {
		return nil, unwrapURLError(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return nil, fmt.Errorf("unexpected HTTP status %s", resp.Status)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, nyaaRSSMaxBytes+1))
	if err != nil {
		return nil, err
	}
	if len(body) > nyaaRSSMaxBytes {
		return nil, fmt.Errorf("RSS response exceeds %d bytes", nyaaRSSMaxBytes)
	}
	feedTitle, items, err := parseNyaaRSS(body)
	if err != nil {
		return nil, err
	}
	return &rssFeedResponse{
		User:      user,
		Source:    sourceURL,
		FeedTitle: feedTitle,
		FetchedAt: time.Now().UTC().Format(time.RFC3339),
		Items:     items,
	}, nil
}

func parseNyaaRSS(body []byte) (string, []rssItem, error) {
	var doc nyaaRSSDocument
	if err := xml.Unmarshal(body, &doc); err != nil {
		return "", nil, err
	}
	items := make([]rssItem, 0, len(doc.Channel.Items))
	for _, raw := range doc.Channel.Items {
		title := strings.TrimSpace(raw.Title)
		if title == "" {
			continue
		}
		infoHash := normalizeInfoHash(raw.InfoHash)
		magnetURL := ""
		if infoHash != "" {
			magnetURL = "magnet:?xt=urn:btih:" + infoHash + "&dn=" + url.QueryEscape(title)
		}
		items = append(items, rssItem{
			Title:       title,
			PageURL:     safeNyaaURL(raw.GUID),
			TorrentURL:  safeNyaaURL(raw.Link),
			MagnetURL:   magnetURL,
			InfoHash:    infoHash,
			Category:    strings.TrimSpace(raw.Category),
			Size:        strings.TrimSpace(raw.Size),
			PublishedAt: parseRSSDate(raw.PubDate),
			Seeders:     raw.Seeders,
			Leechers:    raw.Leechers,
			Downloads:   raw.Downloads,
			Trusted:     strings.EqualFold(strings.TrimSpace(raw.Trusted), "yes"),
			Remake:      strings.EqualFold(strings.TrimSpace(raw.Remake), "yes"),
		})
	}
	return strings.TrimSpace(doc.Channel.Title), items, nil
}

func safeNyaaURL(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Scheme != "https" || u.User != nil || !strings.EqualFold(u.Hostname(), "nyaa.si") {
		return ""
	}
	return u.String()
}

func normalizeInfoHash(raw string) string {
	value := strings.ToLower(strings.TrimSpace(raw))
	if len(value) != 40 {
		return ""
	}
	for _, c := range value {
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return ""
		}
	}
	return value
}

func parseRSSDate(raw string) string {
	value := strings.TrimSpace(raw)
	if value == "" {
		return ""
	}
	for _, layout := range []string{time.RFC1123Z, time.RFC1123, time.RFC822Z, time.RFC822} {
		if parsed, err := time.Parse(layout, value); err == nil {
			return parsed.UTC().Format(time.RFC3339)
		}
	}
	return ""
}
