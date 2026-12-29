package core

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

const (
	nostrTorrentKind    = 2003
	nostrSearchTimeout  = 8 * time.Second
	nostrSearchMinLimit = 1
	nostrSearchMaxLimit = 100
)

type NostrTorrentFile struct {
	Name string `json:"name"`
	Size int64  `json:"size,omitempty"`
}

type NostrTorrent struct {
	EventID     string             `json:"eventId"`
	Pubkey      string             `json:"pubkey"`
	Title       string             `json:"title"`
	Description string             `json:"description"`
	InfoHash    string             `json:"infoHash"`
	MagnetURL   string             `json:"magnetUrl"`
	Files       []NostrTorrentFile `json:"files,omitempty"`
	Trackers    []string           `json:"trackers,omitempty"`
	Categories  []string           `json:"categories,omitempty"`
	Tags        []string           `json:"tags,omitempty"`
	CreatedAt   int64              `json:"createdAt"`
}

func NostrTorrentsAPI(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	if _, _, _, err := authHelper(w, r); err != nil {
		return
	}
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(query) > 200 {
		writeJSONResponse(w, http.StatusBadRequest, map[string]string{"error": "Search query is too long"})
		return
	}
	limit := 25
	if raw := r.URL.Query().Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < nostrSearchMinLimit || parsed > nostrSearchMaxLimit {
			writeJSONResponse(w, http.StatusBadRequest, map[string]string{"error": "Invalid limit"})
			return
		}
		limit = parsed
	}
	torrents, err := searchNostrTorrents(r.Context(), query, limit)
	if err != nil {
		Warn.Printf("Nostr torrent search failed: %v\n", err)
		writeJSONResponse(w, http.StatusBadGateway, map[string]string{"error": "Could not search Nostr relays"})
		return
	}
	writeJSONResponse(w, http.StatusOK, map[string]any{
		"query":   query,
		"results": torrents,
	})
}

func searchNostrTorrents(ctx context.Context, query string, limit int) ([]NostrTorrent, error) {
	ctx, cancel := context.WithTimeout(ctx, nostrSearchTimeout)
	defer cancel()
	filter := map[string]any{
		"kinds": []int{nostrTorrentKind},
		"limit": limit,
	}
	if query != "" {
		filter["search"] = query
	}
	subID := "exa-torrents-" + uuid.NewString()[:8]
	results := make(chan *nostrAuthEvent, 512)
	var wg sync.WaitGroup
	for _, relay := range defaultNostrRelays {
		wg.Add(1)
		go func(relay string) {
			defer wg.Done()
			queryNostrRelayEvents(ctx, relay, subID, filter, func(event *nostrAuthEvent) {
				select {
				case results <- event:
				case <-ctx.Done():
				}
			})
		}(relay)
	}
	go func() {
		wg.Wait()
		close(results)
	}()

	seen := make(map[string]bool)
	byInfoHash := make(map[string]NostrTorrent)
	for event := range results {
		if event == nil || event.Kind != nostrTorrentKind || seen[event.ID] {
			continue
		}
		seen[event.ID] = true
		if err := verifyNostrEventSignature(event); err != nil {
			continue
		}
		torrent, ok := parseNostrTorrentEvent(event)
		if !ok {
			continue
		}
		if existing, exists := byInfoHash[torrent.InfoHash]; exists && existing.CreatedAt >= torrent.CreatedAt {
			continue
		}
		byInfoHash[torrent.InfoHash] = torrent
	}
	torrents := make([]NostrTorrent, 0, len(byInfoHash))
	for _, torrent := range byInfoHash {
		torrents = append(torrents, torrent)
	}
	sort.Slice(torrents, func(i, j int) bool {
		return torrents[i].CreatedAt > torrents[j].CreatedAt
	})
	if len(torrents) > limit {
		torrents = torrents[:limit]
	}
	return torrents, nil
}

func queryNostrRelayEvents(ctx context.Context, relay, subID string, filter map[string]any, emit func(*nostrAuthEvent)) {
	dialer := websocket.Dialer{HandshakeTimeout: 3 * time.Second}
	conn, _, err := dialer.DialContext(ctx, relay, nil)
	if err != nil {
		return
	}
	defer conn.Close()
	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetReadDeadline(deadline)
		_ = conn.SetWriteDeadline(deadline)
	}
	if err := conn.WriteJSON([]any{"REQ", subID, filter}); err != nil {
		return
	}
	for {
		var message []json.RawMessage
		if err := conn.ReadJSON(&message); err != nil {
			return
		}
		if len(message) == 0 {
			continue
		}
		var messageType string
		if err := json.Unmarshal(message[0], &messageType); err != nil {
			continue
		}
		switch messageType {
		case "EVENT":
			if len(message) < 3 {
				continue
			}
			var event nostrAuthEvent
			if err := json.Unmarshal(message[2], &event); err != nil {
				continue
			}
			emit(&event)
		case "EOSE", "CLOSED":
			return
		}
	}
}

func parseNostrTorrentEvent(event *nostrAuthEvent) (NostrTorrent, bool) {
	var torrent NostrTorrent
	torrent.EventID = event.ID
	torrent.Pubkey = event.Pubkey
	torrent.Description = strings.TrimSpace(event.Content)
	torrent.CreatedAt = event.CreatedAt
	for _, tag := range event.Tags {
		if len(tag) < 2 {
			continue
		}
		value := strings.TrimSpace(tag[1])
		switch tag[0] {
		case "title":
			if torrent.Title == "" {
				torrent.Title = value
			}
		case "x":
			if torrent.InfoHash == "" {
				infoHash := strings.ToLower(value)
				if len(infoHash) == 40 {
					if _, err := hex.DecodeString(infoHash); err == nil {
						torrent.InfoHash = infoHash
					}
				}
			}
		case "file":
			file := NostrTorrentFile{Name: value}
			if len(tag) > 2 {
				if size, err := strconv.ParseInt(tag[2], 10, 64); err == nil && size >= 0 {
					file.Size = size
				}
			}
			if file.Name != "" {
				torrent.Files = append(torrent.Files, file)
			}
		case "tracker":
			if value != "" {
				torrent.Trackers = append(torrent.Trackers, value)
			}
		case "i":
			if value != "" {
				torrent.Categories = append(torrent.Categories, value)
			}
		case "t":
			if value != "" {
				torrent.Tags = append(torrent.Tags, value)
			}
		}
	}
	if torrent.InfoHash == "" {
		return NostrTorrent{}, false
	}
	if torrent.Title == "" {
		torrent.Title = torrent.InfoHash
	}
	torrent.MagnetURL = buildNostrMagnetURL(torrent.InfoHash, torrent.Trackers)
	return torrent, true
}

func buildNostrMagnetURL(infoHash string, trackers []string) string {
	magnet := "magnet:?xt=urn:btih:" + infoHash
	for _, tracker := range trackers {
		if tracker == "" {
			continue
		}
		magnet += "&tr=" + url.QueryEscape(tracker)
	}
	return magnet
}
