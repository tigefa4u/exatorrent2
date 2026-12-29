//go:build cgo

package core

import (
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/btcsuite/btcd/btcec/v2"
	"github.com/btcsuite/btcd/btcec/v2/schnorr"
	"github.com/gorilla/websocket"
)

func signedNostrEvent(t *testing.T, priv *btcec.PrivateKey, pubkey string, kind int, tags [][]string, content string, createdAt int64) nostrAuthEvent {
	t.Helper()
	event := nostrAuthEvent{
		Pubkey:    pubkey,
		CreatedAt: createdAt,
		Kind:      kind,
		Tags:      tags,
		Content:   content,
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
	return event
}

func TestNostrRelayPublishAndQuery(t *testing.T) {
	oldDir := Dirconfig.DataDir
	oldServer := nostrRelay
	Dirconfig.DataDir = t.TempDir()
	nostrRelay = &nostrRelayServer{
		store:   &nostrRelayStore{events: make(map[string]*nostrAuthEvent)},
		clients: make(map[*nostrRelayConn]bool),
	}
	t.Cleanup(func() {
		Dirconfig.DataDir = oldDir
		nostrRelay = oldServer
	})

	priv, pubkey := newNostrTestKey(t)
	event := signedNostrEvent(t, priv, pubkey, 1, [][]string{{"t", "hello"}}, "hello relay", time.Now().Unix())

	srv := httptest.NewServer(http.HandlerFunc(NostrRelay))
	defer srv.Close()
	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/relay"
	conn, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := conn.WriteJSON([]any{"EVENT", event}); err != nil {
		t.Fatal(err)
	}
	var response []json.RawMessage
	if err := conn.ReadJSON(&response); err != nil {
		t.Fatal(err)
	}
	if len(response) < 4 {
		t.Fatalf("unexpected OK response: %s", response)
	}
	var ok bool
	if err := json.Unmarshal(response[2], &ok); err != nil || !ok {
		t.Fatalf("EVENT was not accepted: %s", response)
	}
	if err := conn.WriteJSON([]any{"REQ", "sub-1", map[string]any{"kinds": []int{1}, "authors": []string{pubkey}}}); err != nil {
		t.Fatal(err)
	}
	var eventMsg []json.RawMessage
	if err := conn.ReadJSON(&eventMsg); err != nil {
		t.Fatal(err)
	}
	var messageType string
	if err := json.Unmarshal(eventMsg[0], &messageType); err != nil || messageType != "EVENT" {
		t.Fatalf("expected EVENT, got %s", eventMsg)
	}
	var got nostrAuthEvent
	if err := json.Unmarshal(eventMsg[2], &got); err != nil {
		t.Fatal(err)
	}
	if got.ID != event.ID || got.Content != "hello relay" {
		t.Fatalf("unexpected relayed event: %+v", got)
	}
	var eose []json.RawMessage
	if err := conn.ReadJSON(&eose); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(eose[0], &messageType); err != nil || messageType != "EOSE" {
		t.Fatalf("expected EOSE, got %s", eose)
	}
}
