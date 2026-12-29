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
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	jackettConfigFile     = "jackett.json"
	jackettMaxSearchBytes = 8 << 20
	jackettMaxTorrentSize = 20 << 20
	jackettSearchTimeout  = 45 * time.Second
)

var (
	jackettHTTPClient = &http.Client{Timeout: jackettSearchTimeout}
	jackettConfigMu   sync.Mutex
)

type jackettConfig struct {
	URL    string `json:"url"`
	APIKey string `json:"apiKey"`
}

type jackettPublicConfig struct {
	Configured bool   `json:"configured"`
	URL        string `json:"url"`
	HasAPIKey  bool   `json:"hasApiKey"`
}

type jackettConfigRequest struct {
	URL    string `json:"url"`
	APIKey string `json:"apiKey"`
	Clear  bool   `json:"clear"`
}

type jackettResult struct {
	Title       string `json:"title"`
	DetailsURL  string `json:"detailsUrl"`
	DownloadURL string `json:"downloadUrl"`
	MagnetURL   string `json:"magnetUrl"`
	InfoHash    string `json:"infoHash"`
	Indexer     string `json:"indexer"`
	Category    string `json:"category"`
	Size        int64  `json:"size"`
	Seeders     int    `json:"seeders"`
	Peers       int    `json:"peers"`
	PublishDate string `json:"publishDate"`
}

type torznabFeed struct {
	Channel struct {
		Items []torznabItem `xml:"item"`
	} `xml:"channel"`
}

type torznabItem struct {
	Title      string        `xml:"title"`
	Link       string        `xml:"link"`
	GUID       string        `xml:"guid"`
	Comments   string        `xml:"comments"`
	PubDate    string        `xml:"pubDate"`
	Size       int64         `xml:"size"`
	Categories []string      `xml:"category"`
	Indexer    string        `xml:"jackettindexer"`
	Attrs      []torznabAttr `xml:"attr"`
}

type torznabAttr struct {
	Name  string `xml:"name,attr"`
	Value string `xml:"value,attr"`
}

func writeJSONResponse(w http.ResponseWriter, status int, value interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		Warn.Printf("json response encode failed: %v", err)
	}
}

func JackettConfig(w http.ResponseWriter, r *http.Request) {
	_, usertype, _, err := authHelper(w, r)
	if err != nil {
		return
	}
	switch r.Method {
	case http.MethodGet:
		cfg, cfgErr := readJackettConfig()
		if cfgErr != nil {
			writeJSONResponse(w, http.StatusOK, jackettPublicConfig{})
			return
		}
		writeJSONResponse(w, http.StatusOK, jackettPublicConfig{
			Configured: true,
			URL:        cfg.URL,
			HasAPIKey:  cfg.APIKey != "",
		})
	case http.MethodPost:
		if usertype != 1 {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		var req jackettConfigRequest
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req); err != nil {
			http.Error(w, "Invalid request", http.StatusBadRequest)
			return
		}
		if req.Clear {
			if err := removeJackettConfig(); err != nil {
				http.Error(w, "Could not clear Jackett settings", http.StatusInternalServerError)
				return
			}
			writeJSONResponse(w, http.StatusOK, jackettPublicConfig{})
			return
		}
		normalizedURL, err := normalizeJackettURL(req.URL)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		existing, _ := readJackettConfig()
		key := strings.TrimSpace(req.APIKey)
		if key == "" {
			key = existing.APIKey
		}
		key, err = normalizeJackettAPIKey(key)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		cfg := jackettConfig{URL: normalizedURL, APIKey: key}
		if err := saveJackettConfig(cfg); err != nil {
			Warn.Printf("jackett config save failed: %v", err)
			http.Error(w, "Could not save Jackett settings", http.StatusInternalServerError)
			return
		}
		writeJSONResponse(w, http.StatusOK, jackettPublicConfig{
			Configured: true,
			URL:        cfg.URL,
			HasAPIKey:  true,
		})
	default:
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
	}
}

func JackettSearch(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	if _, _, _, err := authHelper(w, r); err != nil {
		return
	}
	cfg, err := readJackettConfig()
	if err != nil {
		writeJSONResponse(w, http.StatusServiceUnavailable, map[string]string{"error": "Jackett is not configured"})
		return
	}
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if query == "" || len(query) > 200 {
		writeJSONResponse(w, http.StatusBadRequest, map[string]string{"error": "Search query is required"})
		return
	}
	limit := 25
	if raw := r.URL.Query().Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 100 {
			writeJSONResponse(w, http.StatusBadRequest, map[string]string{"error": "Invalid limit"})
			return
		}
		limit = parsed
	}
	offset := 0
	if raw := r.URL.Query().Get("offset"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 0 {
			writeJSONResponse(w, http.StatusBadRequest, map[string]string{"error": "Invalid offset"})
			return
		}
		offset = parsed
	}
	results, err := fetchJackettSearch(r.Context(), jackettHTTPClient, cfg, query, limit, offset)
	if err != nil {
		Warn.Printf("jackett search failed: %v", err)
		writeJSONResponse(w, http.StatusBadGateway, map[string]string{"error": "Jackett search failed"})
		return
	}
	writeJSONResponse(w, http.StatusOK, map[string]interface{}{"query": query, "results": results})
}

func JackettDownload(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	if _, _, _, err := authHelper(w, r); err != nil {
		return
	}
	cfg, err := readJackettConfig()
	if err != nil {
		http.Error(w, "Jackett is not configured", http.StatusServiceUnavailable)
		return
	}
	rawLink := strings.TrimSpace(r.URL.Query().Get("link"))
	if !jackettLinkAllowed(rawLink, cfg) {
		http.Error(w, "Invalid link", http.StatusBadRequest)
		return
	}
	target, err := url.Parse(rawLink)
	if err != nil {
		http.Error(w, "Invalid link", http.StatusBadRequest)
		return
	}
	query := target.Query()
	query.Set("apikey", cfg.APIKey)
	target.RawQuery = query.Encode()

	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, target.String(), nil)
	if err != nil {
		http.Error(w, "Invalid link", http.StatusBadRequest)
		return
	}
	resp, err := jackettHTTPClient.Do(req)
	if err != nil {
		Warn.Printf("jackett download failed: %v", unwrapURLError(err))
		http.Error(w, "Could not download torrent", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		http.Error(w, "Could not download torrent", http.StatusBadGateway)
		return
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, jackettMaxTorrentSize+1))
	if err != nil {
		http.Error(w, "Could not download torrent", http.StatusBadGateway)
		return
	}
	if len(body) > jackettMaxTorrentSize {
		http.Error(w, "Torrent file is too large", http.StatusBadGateway)
		return
	}
	w.Header().Set("Content-Type", "application/x-bittorrent")
	w.Header().Set("Content-Disposition", `attachment; filename="download.torrent"`)
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

func normalizeJackettURL(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", fmt.Errorf("invalid Jackett URL")
	}
	u.Path = strings.TrimRight(u.Path, "/")
	return u.String(), nil
}

func normalizeJackettAPIKey(raw string) (string, error) {
	key := strings.TrimSpace(raw)
	if key == "" || len(key) > 256 {
		return "", fmt.Errorf("API key is required")
	}
	for _, c := range key {
		if c <= ' ' || c == '&' || c == '?' || c == '#' {
			return "", fmt.Errorf("invalid API key")
		}
	}
	return key, nil
}

func jackettConfigPath() string {
	return filepath.Join(Dirconfig.ConfigDir, jackettConfigFile)
}

func readJackettConfig() (jackettConfig, error) {
	data, err := os.ReadFile(jackettConfigPath())
	if err != nil {
		return jackettConfig{}, err
	}
	var cfg jackettConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		return jackettConfig{}, err
	}
	cfg.URL = strings.TrimRight(strings.TrimSpace(cfg.URL), "/")
	cfg.APIKey = strings.TrimSpace(cfg.APIKey)
	if cfg.URL == "" || cfg.APIKey == "" {
		return jackettConfig{}, fmt.Errorf("jackett is not configured")
	}
	return cfg, nil
}

func saveJackettConfig(cfg jackettConfig) error {
	jackettConfigMu.Lock()
	defer jackettConfigMu.Unlock()
	if Dirconfig.ConfigDir == "" {
		return fmt.Errorf("config directory is not configured")
	}
	if err := os.MkdirAll(Dirconfig.ConfigDir, 0o700); err != nil {
		return err
	}
	data, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(Dirconfig.ConfigDir, "jackett-*.tmp")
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
	return os.Rename(tmpName, jackettConfigPath())
}

func removeJackettConfig() error {
	jackettConfigMu.Lock()
	defer jackettConfigMu.Unlock()
	err := os.Remove(jackettConfigPath())
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func fetchJackettSearch(ctx context.Context, client *http.Client, cfg jackettConfig, query string, limit, offset int) ([]jackettResult, error) {
	searchURL := strings.TrimRight(cfg.URL, "/") + "/api/v2.0/indexers/all/results/torznab/api"
	params := url.Values{}
	params.Set("apikey", cfg.APIKey)
	params.Set("t", "search")
	params.Set("q", query)
	params.Set("limit", strconv.Itoa(limit))
	if offset > 0 {
		params.Set("offset", strconv.Itoa(offset))
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, searchURL+"?"+params.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/rss+xml, application/xml;q=0.9, */*;q=0.8")
	req.Header.Set("User-Agent", "exatorrent-search/1.0")
	resp, err := client.Do(req)
	if err != nil {
		return nil, unwrapURLError(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return nil, fmt.Errorf("unexpected HTTP status %s", resp.Status)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, jackettMaxSearchBytes+1))
	if err != nil {
		return nil, err
	}
	if len(body) > jackettMaxSearchBytes {
		return nil, fmt.Errorf("search response exceeds %d bytes", jackettMaxSearchBytes)
	}
	return parseTorznabFeed(body, cfg)
}

func parseTorznabFeed(body []byte, cfg jackettConfig) ([]jackettResult, error) {
	var feed torznabFeed
	if err := xml.Unmarshal(body, &feed); err != nil {
		return nil, err
	}
	results := make([]jackettResult, 0, len(feed.Channel.Items))
	for _, item := range feed.Channel.Items {
		title := strings.TrimSpace(item.Title)
		if title == "" {
			continue
		}
		attrs := map[string]string{}
		for _, attr := range item.Attrs {
			attrs[strings.ToLower(strings.TrimSpace(attr.Name))] = strings.TrimSpace(attr.Value)
		}
		magnet := ""
		if candidate := attrs["magneturl"]; strings.HasPrefix(strings.ToLower(candidate), "magnet:") {
			magnet = candidate
		} else if strings.HasPrefix(strings.ToLower(item.Link), "magnet:") {
			magnet = item.Link
		}
		category := ""
		if len(item.Categories) > 0 {
			category = torznabCategory(item.Categories[0])
		}
		details := stripJackettAPIKey(item.Comments)
		if details == "" {
			details = stripJackettAPIKey(item.GUID)
		}
		results = append(results, jackettResult{
			Title:       title,
			DetailsURL:  details,
			DownloadURL: jackettDownloadProxyURL(item.Link, cfg),
			MagnetURL:   magnet,
			InfoHash:    normalizeInfoHash(attrs["infohash"]),
			Indexer:     strings.TrimSpace(item.Indexer),
			Category:    category,
			Size:        item.Size,
			Seeders:     parseInt(attrs["seeders"]),
			Peers:       parseInt(attrs["peers"]),
			PublishDate: parseRSSDate(item.PubDate),
		})
	}
	return results, nil
}

func parseInt(raw string) int {
	value, _ := strconv.Atoi(strings.TrimSpace(raw))
	return value
}

func torznabCategory(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	top := trimmed
	if idx := strings.IndexByte(trimmed, '/'); idx >= 0 {
		top = trimmed[:idx]
	}
	labels := map[string]string{
		"1000": "Console",
		"2000": "Movies",
		"3000": "Audio",
		"4000": "PC",
		"5000": "TV",
		"6000": "XXX",
		"7000": "Books",
		"8000": "Other",
	}
	if label, ok := labels[top]; ok {
		return label
	}
	return trimmed
}

func stripJackettAPIKey(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil {
		return ""
	}
	query := u.Query()
	changed := false
	for key := range query {
		if strings.EqualFold(key, "apikey") {
			query.Del(key)
			changed = true
		}
	}
	if changed {
		u.RawQuery = query.Encode()
	}
	return u.String()
}

func jackettLinkAllowed(raw string, cfg jackettConfig) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil {
		return false
	}
	base, err := url.Parse(cfg.URL)
	if err != nil || !strings.EqualFold(u.Scheme, base.Scheme) || !strings.EqualFold(u.Host, base.Host) {
		return false
	}
	basePath := strings.TrimRight(base.Path, "/")
	if basePath != "" && u.Path != basePath && !strings.HasPrefix(u.Path, basePath+"/") {
		return false
	}
	return true
}

func jackettDownloadProxyURL(rawLink string, cfg jackettConfig) string {
	if !jackettLinkAllowed(rawLink, cfg) {
		return ""
	}
	clean := stripJackettAPIKey(rawLink)
	if clean == "" {
		return ""
	}
	return "/api/jackett/download?link=" + url.QueryEscape(clean)
}
