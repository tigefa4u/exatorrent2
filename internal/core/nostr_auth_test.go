//go:build cgo

package core

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/btcsuite/btcd/btcec/v2"
	"github.com/btcsuite/btcd/btcec/v2/schnorr"
)

func newNostrTestKey(t *testing.T) (*btcec.PrivateKey, string) {
	t.Helper()
	priv, err := btcec.NewPrivateKey()
	if err != nil {
		t.Fatal(err)
	}
	pubkey := hex.EncodeToString(schnorr.SerializePubKey(priv.PubKey()))
	return priv, pubkey
}

func requestNostrChallenge(t *testing.T, remoteAddr string) string {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "http://example.com/api/nostr/auth", nil)
	req.RemoteAddr = remoteAddr
	rec := httptest.NewRecorder()
	NostrAuth(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("NostrAuth challenge status = %d, want 200", rec.Code)
	}
	var response struct {
		Challenge string `json:"challenge"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&response); err != nil {
		t.Fatal(err)
	}
	if response.Challenge == "" {
		t.Fatal("NostrAuth returned an empty challenge")
	}
	return response.Challenge
}

func signedNostrAuthEvent(t *testing.T, priv *btcec.PrivateKey, pubkey, challenge, relay string, createdAt int64) nostrAuthEvent {
	t.Helper()
	event := nostrAuthEvent{
		Pubkey:    pubkey,
		CreatedAt: createdAt,
		Kind:      nostrAuthKind,
		Tags:      [][]string{{"relay", relay}, {"challenge", challenge}},
		Content:   "",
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

func postNostrAuth(t *testing.T, remoteAddr string, event nostrAuthEvent) *httptest.ResponseRecorder {
	t.Helper()
	body, err := json.Marshal(event)
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "http://example.com/api/nostr/auth", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = remoteAddr
	rec := httptest.NewRecorder()
	NostrAuth(rec, req)
	return rec
}

func TestNostrAuthAuthenticatesExistingUser(t *testing.T) {
	udb := setupAuthTestUser(t)
	priv, pubkey := newNostrTestKey(t)
	if err := udb.Add(pubkey, "password123", 1); err != nil {
		t.Fatal(err)
	}
	challenge := requestNostrChallenge(t, "192.0.2.31:1234")
	event := signedNostrAuthEvent(t, priv, pubkey, challenge, "http://example.com", time.Now().Unix())

	rec := postNostrAuth(t, "192.0.2.31:1234", event)
	if rec.Code != http.StatusOK {
		t.Fatalf("NostrAuth = %d, want 200", rec.Code)
	}
	var response struct {
		UserType string `json:"usertype"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&response); err != nil {
		t.Fatal(err)
	}
	if response.UserType != "admin" {
		t.Fatalf("usertype = %q, want admin", response.UserType)
	}
	foundCookie := false
	for _, cookie := range rec.Result().Cookies() {
		if cookie.Name == "session_token" && cookie.Value != "" {
			foundCookie = true
		}
	}
	if !foundCookie {
		t.Fatal("NostrAuth did not set a session cookie")
	}

	replay := postNostrAuth(t, "192.0.2.31:1234", event)
	if replay.Code != http.StatusUnauthorized {
		t.Fatalf("replayed NostrAuth = %d, want 401", replay.Code)
	}
}

func TestNostrAuthRejectsInvalidEvents(t *testing.T) {
	udb := setupAuthTestUser(t)
	priv, pubkey := newNostrTestKey(t)
	if err := udb.Add(pubkey, "password123", 0); err != nil {
		t.Fatal(err)
	}
	unknownPriv, unknownPubkey := newNostrTestKey(t)

	cases := []struct {
		name      string
		eventFunc func(challenge string) nostrAuthEvent
	}{
		{
			name: "wrong signature",
			eventFunc: func(challenge string) nostrAuthEvent {
				event := signedNostrAuthEvent(t, priv, pubkey, challenge, "http://example.com", time.Now().Unix())
				event.Sig = hex.EncodeToString(bytes.Repeat([]byte{0}, schnorr.SignatureSize))
				return event
			},
		},
		{
			name: "unknown user",
			eventFunc: func(challenge string) nostrAuthEvent {
				return signedNostrAuthEvent(t, unknownPriv, unknownPubkey, challenge, "http://example.com", time.Now().Unix())
			},
		},
		{
			name: "wrong relay",
			eventFunc: func(challenge string) nostrAuthEvent {
				return signedNostrAuthEvent(t, priv, pubkey, challenge, "http://other.example", time.Now().Unix())
			},
		},
		{
			name: "stale timestamp",
			eventFunc: func(challenge string) nostrAuthEvent {
				return signedNostrAuthEvent(t, priv, pubkey, challenge, "http://example.com", time.Now().Add(-20*time.Minute).Unix())
			},
		},
		{
			name: "wrong challenge",
			eventFunc: func(challenge string) nostrAuthEvent {
				return signedNostrAuthEvent(t, priv, pubkey, challenge+"-wrong", "http://example.com", time.Now().Unix())
			},
		},
	}

	for i, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			remoteAddr := fmt.Sprintf("192.0.2.%d:1234", 40+i)
			challenge := requestNostrChallenge(t, remoteAddr)
			rec := postNostrAuth(t, remoteAddr, tc.eventFunc(challenge))
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("NostrAuth = %d, want 401", rec.Code)
			}
		})
	}
}
