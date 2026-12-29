//go:build cgo

package core

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/btcsuite/btcd/btcec/v2/schnorr"
	"github.com/gorilla/websocket"
)

func TestFetchNostrProfileFromRelay(t *testing.T) {
	priv, pubkey := newNostrTestKey(t)
	event := nostrAuthEvent{
		Pubkey:    pubkey,
		CreatedAt: time.Now().Unix(),
		Kind:      0,
		Tags:      [][]string{},
		Content:   `{"name":"alice","display_name":"Alice","about":"bio","picture":"https://example.com/avatar.png","nip05":"alice@example.com","website":"https://example.com"}`,
	}
	eventID, err := computeNostrEventID(&event)
	if err != nil {
		t.Fatal(err)
	}
	event.ID = hex.EncodeToString(eventID[:])
	sig, err := schnorr.Sign(priv, eventID[:])
	if err != nil {
		t.Fatal(err)
	}
	event.Sig = hex.EncodeToString(sig.Serialize())

	upgrader := websocket.Upgrader{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		_, data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		var request []json.RawMessage
		if err := json.Unmarshal(data, &request); err != nil || len(request) < 3 {
			return
		}
		var command string
		if err := json.Unmarshal(request[0], &command); err != nil || command != "REQ" {
			return
		}
		_ = conn.WriteJSON([]any{"EVENT", "exa-test", event})
		_ = conn.WriteJSON([]any{"EOSE", "exa-test"})
	}))
	defer srv.Close()

	oldRelays := defaultNostrRelays
	defaultNostrRelays = []string{"ws" + strings.TrimPrefix(srv.URL, "http")}
	nostrProfileCache.Lock()
	nostrProfileCache.entries = make(map[string]nostrProfileCacheEntry)
	nostrProfileCache.Unlock()
	t.Cleanup(func() {
		defaultNostrRelays = oldRelays
		nostrProfileCache.Lock()
		nostrProfileCache.entries = make(map[string]nostrProfileCacheEntry)
		nostrProfileCache.Unlock()
	})

	profile, err := getNostrProfile(context.Background(), pubkey, false)
	if err != nil {
		t.Fatal(err)
	}
	if profile.Name != "alice" || profile.DisplayName != "Alice" || profile.NIP05 != "alice@example.com" {
		t.Fatalf("unexpected profile: %+v", profile)
	}
	if profile.About != "bio" || profile.Picture != "https://example.com/avatar.png" || profile.Website != "https://example.com" {
		t.Fatalf("unexpected profile fields: %+v", profile)
	}

	srv.Close()
	cached, err := getNostrProfile(context.Background(), pubkey, false)
	if err != nil {
		t.Fatal(err)
	}
	if cached.Name != "alice" {
		t.Fatalf("cached profile name = %q, want alice", cached.Name)
	}
}
