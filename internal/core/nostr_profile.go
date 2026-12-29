package core

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

var defaultNostrRelays = []string{
	"wss://relay.damus.io",
	"wss://nos.lol",
	"wss://relay.nostr.band",
	"wss://relay.primal.net",
	"wss://gitnostr.com",
	"wss://index.ngit.dev",
	"wss://relay.cyberguy.fyi",
	"wss://relay.ditto.pub",
	"wss://relay.momostr.pink",
	"wss://relay.ngit.dev",
	"wss://relay.porntr.net",
}

const (
	nostrProfileTimeout  = 5 * time.Second
	nostrProfileCacheTTL = 10 * time.Minute
)

var errNostrProfileNotFound = errors.New("nostr profile not found")

type NostrProfile struct {
	Pubkey      string `json:"pubkey"`
	Name        string `json:"name,omitempty"`
	DisplayName string `json:"display_name,omitempty"`
	About       string `json:"about,omitempty"`
	Picture     string `json:"picture,omitempty"`
	Banner      string `json:"banner,omitempty"`
	NIP05       string `json:"nip05,omitempty"`
	Website     string `json:"website,omitempty"`
	Bot         bool   `json:"bot,omitempty"`
	UpdatedAt   int64  `json:"updated_at"`
}

var nostrProfileCache = struct {
	sync.Mutex
	entries map[string]nostrProfileCacheEntry
}{entries: make(map[string]nostrProfileCacheEntry)}

type nostrProfileCacheEntry struct {
	profile   NostrProfile
	expiresAt time.Time
}

func NostrProfileAPI(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	username, _, _, err := authHelper(w, r)
	if err != nil {
		return
	}
	pubkey := strings.ToLower(username)
	if len(pubkey) != 64 {
		writeNostrProfileResponse(w, nil)
		return
	}
	if _, err := hex.DecodeString(pubkey); err != nil {
		writeNostrProfileResponse(w, nil)
		return
	}
	profile, err := getNostrProfile(r.Context(), pubkey, r.URL.Query().Get("refresh") == "1")
	if err != nil && !errors.Is(err, errNostrProfileNotFound) {
		Warn.Printf("Could not fetch Nostr profile for %s: %v\n", pubkey, err)
	}
	writeNostrProfileResponse(w, profile)
}

func writeNostrProfileResponse(w http.ResponseWriter, profile *NostrProfile) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"profile": profile})
}

func getNostrProfile(ctx context.Context, pubkey string, refresh bool) (*NostrProfile, error) {
	now := time.Now()
	if !refresh {
		nostrProfileCache.Lock()
		entry, ok := nostrProfileCache.entries[pubkey]
		nostrProfileCache.Unlock()
		if ok && now.Before(entry.expiresAt) {
			profile := entry.profile
			return &profile, nil
		}
	}
	profile, err := fetchNostrProfileFromRelays(ctx, pubkey)
	if err != nil {
		return nil, err
	}
	nostrProfileCache.Lock()
	nostrProfileCache.entries[pubkey] = nostrProfileCacheEntry{
		profile:   *profile,
		expiresAt: now.Add(nostrProfileCacheTTL),
	}
	nostrProfileCache.Unlock()
	return profile, nil
}

func fetchNostrProfileFromRelays(ctx context.Context, pubkey string) (*NostrProfile, error) {
	ctx, cancel := context.WithTimeout(ctx, nostrProfileTimeout)
	defer cancel()
	subID := "exa-" + uuid.NewString()[:8]
	results := make(chan *nostrAuthEvent, len(defaultNostrRelays))
	var wg sync.WaitGroup
	for _, relay := range defaultNostrRelays {
		wg.Add(1)
		go func(relay string) {
			defer wg.Done()
			event, err := queryNostrRelay(ctx, relay, pubkey, subID)
			if err == nil && event != nil {
				results <- event
			}
		}(relay)
	}
	go func() {
		wg.Wait()
		close(results)
	}()
	var best *nostrAuthEvent
	for event := range results {
		if best == nil || event.CreatedAt > best.CreatedAt {
			best = event
		}
	}
	if best == nil {
		return nil, errNostrProfileNotFound
	}
	var metadata struct {
		Name        string `json:"name"`
		DisplayName string `json:"display_name"`
		About       string `json:"about"`
		Picture     string `json:"picture"`
		Banner      string `json:"banner"`
		NIP05       string `json:"nip05"`
		Website     string `json:"website"`
		Bot         bool   `json:"bot"`
	}
	if err := json.Unmarshal([]byte(best.Content), &metadata); err != nil {
		return nil, errNostrProfileNotFound
	}
	return &NostrProfile{
		Pubkey:      best.Pubkey,
		Name:        metadata.Name,
		DisplayName: metadata.DisplayName,
		About:       metadata.About,
		Picture:     metadata.Picture,
		Banner:      metadata.Banner,
		NIP05:       metadata.NIP05,
		Website:     metadata.Website,
		Bot:         metadata.Bot,
		UpdatedAt:   best.CreatedAt,
	}, nil
}

func queryNostrRelay(ctx context.Context, relay, pubkey, subID string) (*nostrAuthEvent, error) {
	dialer := websocket.Dialer{HandshakeTimeout: 3 * time.Second}
	conn, _, err := dialer.DialContext(ctx, relay, nil)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetReadDeadline(deadline)
		_ = conn.SetWriteDeadline(deadline)
	}
	filter := map[string]any{
		"kinds":   []int{0},
		"authors": []string{pubkey},
		"limit":   1,
	}
	if err := conn.WriteJSON([]any{"REQ", subID, filter}); err != nil {
		return nil, err
	}
	for {
		var message []json.RawMessage
		if err := conn.ReadJSON(&message); err != nil {
			return nil, err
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
			if event.Kind != 0 || !strings.EqualFold(event.Pubkey, pubkey) {
				continue
			}
			if err := verifyNostrEventSignature(&event); err != nil {
				continue
			}
			return &event, nil
		case "EOSE", "CLOSED":
			return nil, errNostrProfileNotFound
		}
	}
}
