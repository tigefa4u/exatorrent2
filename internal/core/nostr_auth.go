package core

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/btcsuite/btcd/btcec/v2/schnorr"
)

const (
	nostrAuthKind      = 22242
	nostrAuthMaxSkew   = 10 * time.Minute
	nostrChallengeTTL  = 10 * time.Minute
	nostrMaxEventBytes = 64 * 1024
)

var (
	errNostrAuth    = errors.New("nostr authentication failed")
	nostrChallenges = struct {
		sync.Mutex
		byValue map[string]time.Time
	}{byValue: make(map[string]time.Time)}
)

type nostrAuthEvent struct {
	ID        string     `json:"id"`
	Pubkey    string     `json:"pubkey"`
	CreatedAt int64      `json:"created_at"`
	Kind      int        `json:"kind"`
	Tags      [][]string `json:"tags"`
	Content   string     `json:"content"`
	Sig       string     `json:"sig"`
}

func NostrAuth(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		nostrChallenge(w, r)
	case http.MethodPost:
		nostrVerify(w, r)
	default:
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
	}
}

func nostrChallenge(w http.ResponseWriter, r *http.Request) {
	if !allowAuthAttempt(r.RemoteAddr) {
		http.Error(w, "Too Many Requests", http.StatusTooManyRequests)
		return
	}
	random := make([]byte, 32)
	if _, err := rand.Read(random); err != nil {
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	challenge := hex.EncodeToString(random)
	now := time.Now()
	nostrChallenges.Lock()
	for value, expiresAt := range nostrChallenges.byValue {
		if now.After(expiresAt) {
			delete(nostrChallenges.byValue, value)
		}
	}
	nostrChallenges.byValue[challenge] = now.Add(nostrChallengeTTL)
	nostrChallenges.Unlock()

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"challenge": challenge})
}

func nostrVerify(w http.ResponseWriter, r *http.Request) {
	if !allowAuthAttempt(r.RemoteAddr) {
		http.Error(w, "Too Many Requests", http.StatusTooManyRequests)
		return
	}
	var event nostrAuthEvent
	if err := json.NewDecoder(io.LimitReader(r.Body, nostrMaxEventBytes)).Decode(&event); err != nil {
		http.Error(w, "Invalid request", http.StatusBadRequest)
		return
	}
	username, usertype, err := verifyNostrAuthEvent(r, &event)
	if err != nil {
		Warn.Printf("Nostr authentication failed: %v (%s)\n", err, r.RemoteAddr)
		http.Error(w, "Not authorized", http.StatusUnauthorized)
		return
	}
	if _, err := issueSession(w, r, username); err != nil {
		http.Error(w, "Not authorized", http.StatusUnauthorized)
		return
	}
	usertypeName := "user"
	if usertype == 1 {
		usertypeName = "admin"
	} else if usertype == -1 {
		usertypeName = "disabled"
	}
	body, err := json.Marshal(&ConnectionMsg{Type: usertypeName})
	if err != nil {
		return
	}
	_, _ = w.Write(body)
	Info.Printf("User %s (%s) Authenticated with Nostr", username, r.RemoteAddr)
}

func verifyNostrAuthEvent(r *http.Request, event *nostrAuthEvent) (string, int, error) {
	if event.Kind != nostrAuthKind {
		return "", 0, errNostrAuth
	}
	createdAt := time.Unix(event.CreatedAt, 0)
	now := time.Now()
	if createdAt.Before(now.Add(-nostrAuthMaxSkew)) || createdAt.After(now.Add(nostrAuthMaxSkew)) {
		return "", 0, errNostrAuth
	}
	challenge, relay, ok := nostrAuthTags(event.Tags)
	if !ok || !validNostrRelay(relay, r) || !nostrChallengeValid(challenge) {
		return "", 0, errNostrAuth
	}
	if err := verifyNostrEventSignature(event); err != nil {
		return "", 0, err
	}
	if !consumeNostrChallenge(challenge) {
		return "", 0, errNostrAuth
	}
	return findNostrUser(event.Pubkey)
}

func verifyNostrEventSignature(event *nostrAuthEvent) error {
	eventID, err := hex.DecodeString(event.ID)
	if err != nil || len(eventID) != sha256.Size {
		return errNostrAuth
	}
	computedID, err := computeNostrEventID(event)
	if err != nil || !bytes.Equal(eventID, computedID[:]) {
		return errNostrAuth
	}
	pubkeyBytes, err := hex.DecodeString(event.Pubkey)
	if err != nil || len(pubkeyBytes) != schnorr.PubKeyBytesLen {
		return errNostrAuth
	}
	pubkey, err := schnorr.ParsePubKey(pubkeyBytes)
	if err != nil {
		return errNostrAuth
	}
	sigBytes, err := hex.DecodeString(event.Sig)
	if err != nil || len(sigBytes) != schnorr.SignatureSize {
		return errNostrAuth
	}
	sig, err := schnorr.ParseSignature(sigBytes)
	if err != nil || !sig.Verify(eventID, pubkey) {
		return errNostrAuth
	}
	return nil
}

func computeNostrEventID(event *nostrAuthEvent) ([32]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode([]any{0, event.Pubkey, event.CreatedAt, event.Kind, event.Tags, event.Content}); err != nil {
		return [32]byte{}, err
	}
	payload := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
	return sha256.Sum256(payload), nil
}

func nostrAuthTags(tags [][]string) (challenge, relay string, ok bool) {
	for _, tag := range tags {
		if len(tag) < 2 {
			continue
		}
		switch tag[0] {
		case "challenge":
			if challenge == "" {
				challenge = tag[1]
			}
		case "relay":
			if relay == "" {
				relay = tag[1]
			}
		}
	}
	return challenge, relay, challenge != "" && relay != ""
}

func validNostrRelay(raw string, r *http.Request) bool {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" {
		return false
	}
	scheme := "http"
	if isHTTPSRequest(r) {
		scheme = "https"
	}
	return strings.EqualFold(parsed.Scheme, scheme) && strings.EqualFold(parsed.Host, r.Host)
}

func nostrChallengeValid(challenge string) bool {
	now := time.Now()
	nostrChallenges.Lock()
	defer nostrChallenges.Unlock()
	expiresAt, ok := nostrChallenges.byValue[challenge]
	if !ok {
		return false
	}
	if now.After(expiresAt) {
		delete(nostrChallenges.byValue, challenge)
		return false
	}
	return true
}

func consumeNostrChallenge(challenge string) bool {
	now := time.Now()
	nostrChallenges.Lock()
	defer nostrChallenges.Unlock()
	expiresAt, ok := nostrChallenges.byValue[challenge]
	delete(nostrChallenges.byValue, challenge)
	return ok && !now.After(expiresAt)
}

func findNostrUser(pubkey string) (string, int, error) {
	users, err := Engine.UDb.GetUsers()
	if err != nil {
		return "", 0, err
	}
	for _, user := range users {
		if strings.EqualFold(user.Username, pubkey) {
			return user.Username, user.UserType, nil
		}
	}
	return "", 0, errNostrAuth
}
