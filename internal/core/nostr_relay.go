package core

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/gorilla/websocket"
)

const (
	nostrRelayMaxMessage = 1 << 20
	nostrRelayMaxSubID   = 64
)

type relayFilter struct {
	ids     map[string]bool
	authors map[string]bool
	kinds   map[int]bool
	tags    map[string]map[string]bool
	since   *int64
	until   *int64
	limit   int
	search  string
}

type nostrRelayStore struct {
	mu     sync.Mutex
	path   string
	loaded bool
	events map[string]*nostrAuthEvent
}

type nostrRelayConn struct {
	conn    *websocket.Conn
	writeMu sync.Mutex
	subMu   sync.Mutex
	subs    map[string][]relayFilter
}

type nostrRelayServer struct {
	store   *nostrRelayStore
	mu      sync.Mutex
	clients map[*nostrRelayConn]bool
}

var nostrRelay = &nostrRelayServer{
	store:   &nostrRelayStore{events: make(map[string]*nostrAuthEvent)},
	clients: make(map[*nostrRelayConn]bool),
}

func NostrRelay(w http.ResponseWriter, r *http.Request) {
	if !websocket.IsWebSocketUpgrade(r) {
		if r.Method != http.MethodGet {
			http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/nostr+json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"name":           "exatorrent local relay",
			"description":    "Local Nostr relay hosted by exatorrent",
			"supported_nips": []int{1, 11, 35},
			"software":       "https://github.com/tigefa4u/exatorrent2",
			"version":        Version,
		})
		return
	}
	relayUpgrader := websocket.Upgrader{
		ReadBufferSize:  1024,
		WriteBufferSize: 1024,
		CheckOrigin:     func(*http.Request) bool { return true },
	}
	conn, err := relayUpgrader.Upgrade(w, r, nil)
	if err != nil {
		Warn.Printf("Nostr relay upgrade failed: %v\n", err)
		return
	}
	client := &nostrRelayConn{conn: conn, subs: make(map[string][]relayFilter)}
	nostrRelay.register(client)
	defer nostrRelay.unregister(client)
	conn.SetReadLimit(nostrRelayMaxMessage)
	for {
		_, data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		nostrRelay.handleMessage(client, data)
	}
}

func (s *nostrRelayServer) register(client *nostrRelayConn) {
	s.mu.Lock()
	s.clients[client] = true
	s.mu.Unlock()
}

func (s *nostrRelayServer) unregister(client *nostrRelayConn) {
	s.mu.Lock()
	delete(s.clients, client)
	s.mu.Unlock()
	_ = client.conn.Close()
}

func (s *nostrRelayServer) handleMessage(client *nostrRelayConn, data []byte) {
	var message []json.RawMessage
	if err := json.Unmarshal(data, &message); err != nil || len(message) == 0 {
		client.send([]any{"NOTICE", "invalid message"})
		return
	}
	var messageType string
	if err := json.Unmarshal(message[0], &messageType); err != nil {
		client.send([]any{"NOTICE", "invalid message"})
		return
	}
	switch messageType {
	case "EVENT":
		s.handleEventMessage(client, message)
	case "REQ":
		s.handleReqMessage(client, message)
	case "CLOSE":
		if len(message) < 2 {
			return
		}
		var subID string
		if err := json.Unmarshal(message[1], &subID); err != nil {
			return
		}
		client.subMu.Lock()
		delete(client.subs, subID)
		client.subMu.Unlock()
	case "AUTH":
		client.send([]any{"NOTICE", "auth is not required on this relay"})
	default:
		client.send([]any{"NOTICE", "unsupported message"})
	}
}

func (s *nostrRelayServer) handleEventMessage(client *nostrRelayConn, message []json.RawMessage) {
	if len(message) < 2 {
		client.send([]any{"NOTICE", "invalid EVENT message"})
		return
	}
	var event nostrAuthEvent
	if err := json.Unmarshal(message[1], &event); err != nil {
		client.send([]any{"NOTICE", "invalid event"})
		return
	}
	if event.Kind < 0 || event.Kind > 65535 {
		client.send([]any{"OK", event.ID, false, "invalid: kind out of range"})
		return
	}
	if event.Tags == nil {
		event.Tags = [][]string{}
	}
	if err := verifyNostrEventSignature(&event); err != nil {
		client.send([]any{"OK", event.ID, false, "invalid: bad signature or event id"})
		return
	}
	stored, duplicate := s.store.add(&event)
	if !stored && !duplicate {
		client.send([]any{"OK", event.ID, true, "duplicate: newer event already stored"})
		return
	}
	if stored {
		client.send([]any{"OK", event.ID, true, ""})
		s.broadcast(&event)
		return
	}
	client.send([]any{"OK", event.ID, true, "duplicate: already have this event"})
}

func (s *nostrRelayServer) handleReqMessage(client *nostrRelayConn, message []json.RawMessage) {
	if len(message) < 3 {
		client.send([]any{"NOTICE", "invalid REQ message"})
		return
	}
	var subID string
	if err := json.Unmarshal(message[1], &subID); err != nil || subID == "" || len(subID) > nostrRelayMaxSubID {
		client.send([]any{"NOTICE", "invalid subscription id"})
		return
	}
	filters := make([]relayFilter, 0, len(message)-2)
	for _, raw := range message[2:] {
		filter, err := parseRelayFilter(raw)
		if err != nil {
			client.send([]any{"NOTICE", "invalid filter"})
			return
		}
		filters = append(filters, filter)
	}
	client.subMu.Lock()
	client.subs[subID] = filters
	client.subMu.Unlock()
	for _, event := range s.store.query(filters) {
		client.send([]any{"EVENT", subID, event})
	}
	client.send([]any{"EOSE", subID})
}

func (s *nostrRelayServer) broadcast(event *nostrAuthEvent) {
	s.mu.Lock()
	clients := make([]*nostrRelayConn, 0, len(s.clients))
	for client := range s.clients {
		clients = append(clients, client)
	}
	s.mu.Unlock()
	for _, client := range clients {
		client.subMu.Lock()
		for subID, filters := range client.subs {
			if relayFiltersMatch(filters, event) {
				client.send([]any{"EVENT", subID, event})
			}
		}
		client.subMu.Unlock()
	}
}

func (c *nostrRelayConn) send(value any) {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	if err := c.conn.WriteJSON(value); err != nil {
		_ = c.conn.Close()
	}
}

func (s *nostrRelayStore) ensureLoadedLocked() {
	path := filepath.Join(Dirconfig.DataDir, "nostr-relay.json")
	if s.loaded && s.path == path {
		return
	}
	s.path = path
	s.events = make(map[string]*nostrAuthEvent)
	if data, err := os.ReadFile(path); err == nil {
		var events []*nostrAuthEvent
		if json.Unmarshal(data, &events) == nil {
			for _, event := range events {
				if event != nil && event.ID != "" {
					s.events[event.ID] = event
				}
			}
		}
	}
	s.loaded = true
}

func (s *nostrRelayStore) add(event *nostrAuthEvent) (stored bool, duplicate bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLoadedLocked()
	if _, exists := s.events[event.ID]; exists {
		return false, true
	}
	if isNostrEphemeral(event.Kind) {
		return true, false
	}
	if isNostrReplaceable(event.Kind) || isNostrAddressable(event.Kind) {
		for id, existing := range s.events {
			if sameNostrReplaceableKey(existing, event) {
				if existing.CreatedAt > event.CreatedAt || (existing.CreatedAt == event.CreatedAt && existing.ID < event.ID) {
					return false, false
				}
				delete(s.events, id)
			}
		}
	}
	clone := *event
	s.events[clone.ID] = &clone
	s.persistLocked()
	return true, false
}

func (s *nostrRelayStore) persistLocked() {
	if s.path == "" {
		return
	}
	events := make([]*nostrAuthEvent, 0, len(s.events))
	for _, event := range s.events {
		events = append(events, event)
	}
	sort.Slice(events, func(i, j int) bool {
		if events[i].CreatedAt != events[j].CreatedAt {
			return events[i].CreatedAt < events[j].CreatedAt
		}
		return events[i].ID < events[j].ID
	})
	data, err := json.Marshal(events)
	if err != nil {
		Warn.Printf("Could not encode Nostr relay events: %v\n", err)
		return
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0755); err != nil {
		Warn.Printf("Could not create Nostr relay data directory: %v\n", err)
		return
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0600); err != nil {
		Warn.Printf("Could not save Nostr relay events: %v\n", err)
		return
	}
	if err := os.Rename(tmp, s.path); err != nil {
		Warn.Printf("Could not save Nostr relay events: %v\n", err)
	}
}

func (s *nostrRelayStore) query(filters []relayFilter) []*nostrAuthEvent {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLoadedLocked()
	matchedByID := make(map[string]*nostrAuthEvent)
	for _, filter := range filters {
		var matched []*nostrAuthEvent
		for _, event := range s.events {
			if filter.matches(event) {
				matched = append(matched, event)
			}
		}
		sort.Slice(matched, func(i, j int) bool {
			if matched[i].CreatedAt != matched[j].CreatedAt {
				return matched[i].CreatedAt > matched[j].CreatedAt
			}
			return matched[i].ID < matched[j].ID
		})
		if filter.limit > 0 && len(matched) > filter.limit {
			matched = matched[:filter.limit]
		}
		for _, event := range matched {
			matchedByID[event.ID] = event
		}
	}
	result := make([]*nostrAuthEvent, 0, len(matchedByID))
	for _, event := range matchedByID {
		result = append(result, event)
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].CreatedAt != result[j].CreatedAt {
			return result[i].CreatedAt > result[j].CreatedAt
		}
		return result[i].ID < result[j].ID
	})
	return result
}

func parseRelayFilter(raw json.RawMessage) (relayFilter, error) {
	var values map[string]json.RawMessage
	if err := json.Unmarshal(raw, &values); err != nil {
		return relayFilter{}, err
	}
	filter := relayFilter{}
	for key, value := range values {
		switch key {
		case "ids":
			var items []string
			if err := json.Unmarshal(value, &items); err != nil {
				return relayFilter{}, err
			}
			filter.ids = make(map[string]bool, len(items))
			for _, item := range items {
				filter.ids[strings.ToLower(item)] = true
			}
		case "authors":
			var items []string
			if err := json.Unmarshal(value, &items); err != nil {
				return relayFilter{}, err
			}
			filter.authors = make(map[string]bool, len(items))
			for _, item := range items {
				filter.authors[strings.ToLower(item)] = true
			}
		case "kinds":
			var items []int
			if err := json.Unmarshal(value, &items); err != nil {
				return relayFilter{}, err
			}
			filter.kinds = make(map[int]bool, len(items))
			for _, item := range items {
				filter.kinds[item] = true
			}
		case "since":
			var since int64
			if err := json.Unmarshal(value, &since); err != nil {
				return relayFilter{}, err
			}
			filter.since = &since
		case "until":
			var until int64
			if err := json.Unmarshal(value, &until); err != nil {
				return relayFilter{}, err
			}
			filter.until = &until
		case "limit":
			var limit int
			if err := json.Unmarshal(value, &limit); err != nil {
				return relayFilter{}, err
			}
			if limit > 0 {
				filter.limit = limit
			}
		case "search":
			var search string
			if err := json.Unmarshal(value, &search); err != nil {
				return relayFilter{}, err
			}
			filter.search = strings.ToLower(strings.TrimSpace(search))
		default:
			if strings.HasPrefix(key, "#") && len(key) == 2 {
				var items []string
				if err := json.Unmarshal(value, &items); err != nil {
					return relayFilter{}, err
				}
				if filter.tags == nil {
					filter.tags = make(map[string]map[string]bool)
				}
				tagValues := make(map[string]bool, len(items))
				for _, item := range items {
					tagValues[item] = true
				}
				filter.tags[key[1:]] = tagValues
			}
		}
	}
	return filter, nil
}

func (f relayFilter) matches(event *nostrAuthEvent) bool {
	if event == nil {
		return false
	}
	if len(f.ids) > 0 && !f.ids[strings.ToLower(event.ID)] {
		return false
	}
	if len(f.authors) > 0 && !f.authors[strings.ToLower(event.Pubkey)] {
		return false
	}
	if len(f.kinds) > 0 && !f.kinds[event.Kind] {
		return false
	}
	if f.since != nil && event.CreatedAt < *f.since {
		return false
	}
	if f.until != nil && event.CreatedAt > *f.until {
		return false
	}
	for tagName, values := range f.tags {
		found := false
		for _, tag := range event.Tags {
			if len(tag) >= 2 && tag[0] == tagName && values[tag[1]] {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	if f.search != "" {
		haystack := strings.ToLower(event.Content)
		for _, tag := range event.Tags {
			haystack += "\n" + strings.ToLower(strings.Join(tag, " "))
		}
		if !strings.Contains(haystack, f.search) {
			return false
		}
	}
	return true
}

func relayFiltersMatch(filters []relayFilter, event *nostrAuthEvent) bool {
	for _, filter := range filters {
		if filter.matches(event) {
			return true
		}
	}
	return false
}

func isNostrEphemeral(kind int) bool {
	return kind >= 20000 && kind < 30000
}

func isNostrReplaceable(kind int) bool {
	return kind == 0 || kind == 3 || (kind >= 10000 && kind < 20000)
}

func isNostrAddressable(kind int) bool {
	return kind >= 30000 && kind < 40000
}

func sameNostrReplaceableKey(a, b *nostrAuthEvent) bool {
	if a.Pubkey != b.Pubkey || a.Kind != b.Kind {
		return false
	}
	if !isNostrAddressable(a.Kind) {
		return true
	}
	return nostrDTag(a) == nostrDTag(b)
}

func nostrDTag(event *nostrAuthEvent) string {
	for _, tag := range event.Tags {
		if len(tag) >= 2 && tag[0] == "d" {
			return tag[1]
		}
	}
	return ""
}
