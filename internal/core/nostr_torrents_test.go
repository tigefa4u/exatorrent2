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

func TestSearchNostrTorrents(t *testing.T) {
	priv, pubkey := newNostrTestKey(t)
	const infoHash = "0123456789abcdef0123456789abcdef01234567"
	event := nostrAuthEvent{
		Pubkey:    pubkey,
		CreatedAt: time.Now().Unix(),
		Kind:      nostrTorrentKind,
		Tags: [][]string{
			{"title", "Dune Part Two 4K"},
			{"x", infoHash},
			{"file", "Dune.Part.Two.mkv", "123456"},
			{"tracker", "udp://tracker.example:1337"},
			{"i", "tcat:video,movie,4k"},
			{"t", "movie"},
		},
		Content: "A torrent published on Nostr.",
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
		var filter map[string]any
		if err := json.Unmarshal(request[2], &filter); err != nil {
			return
		}
		if filter["search"] != "dune" {
			return
		}
		_ = conn.WriteJSON([]any{"EVENT", "exa-torrents-test", event})
		_ = conn.WriteJSON([]any{"EOSE", "exa-torrents-test"})
	}))
	defer srv.Close()

	oldRelays := defaultNostrRelays
	defaultNostrRelays = []string{"ws" + strings.TrimPrefix(srv.URL, "http")}
	t.Cleanup(func() {
		defaultNostrRelays = oldRelays
	})

	results, err := searchNostrTorrents(context.Background(), "dune", 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 1 {
		t.Fatalf("got %d results, want 1", len(results))
	}
	result := results[0]
	if result.Title != "Dune Part Two 4K" || result.InfoHash != infoHash {
		t.Fatalf("unexpected torrent: %+v", result)
	}
	if len(result.Files) != 1 || result.Files[0].Name != "Dune.Part.Two.mkv" || result.Files[0].Size != 123456 {
		t.Fatalf("unexpected files: %+v", result.Files)
	}
	if len(result.Trackers) != 1 || result.Trackers[0] != "udp://tracker.example:1337" {
		t.Fatalf("unexpected trackers: %+v", result.Trackers)
	}
	if !strings.Contains(result.MagnetURL, "magnet:?xt=urn:btih:"+infoHash) {
		t.Fatalf("magnet URL = %q", result.MagnetURL)
	}
	if !strings.Contains(result.MagnetURL, "&tr=udp%3A%2F%2Ftracker.example%3A1337") {
		t.Fatalf("magnet URL missing tracker: %q", result.MagnetURL)
	}
}
