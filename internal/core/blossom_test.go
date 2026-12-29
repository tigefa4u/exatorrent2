//go:build cgo

package core

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/btcsuite/btcd/btcec/v2"
)

func blossomAuthHeader(t *testing.T, priv *btcec.PrivateKey, pubkey, action, sha, host string) string {
	t.Helper()
	now := time.Now().Unix()
	tags := [][]string{
		{"t", action},
		{"expiration", strconv.FormatInt(now+600, 10)},
		{"server", host},
	}
	if sha != "" {
		tags = append(tags, []string{"x", sha})
	}
	event := signedNostrEvent(t, priv, pubkey, blossomAuthKind, tags, "Blossom "+action, now)
	raw, err := json.Marshal(event)
	if err != nil {
		t.Fatal(err)
	}
	return "Nostr " + base64.RawURLEncoding.EncodeToString(raw)
}

func TestBlossomUploadGetAndDelete(t *testing.T) {
	oldDir := Dirconfig.DataDir
	Dirconfig.DataDir = t.TempDir()
	t.Cleanup(func() { Dirconfig.DataDir = oldDir })

	priv, pubkey := newNostrTestKey(t)
	content := []byte("hello blossom")
	sum := sha256.Sum256(content)
	sha := hex.EncodeToString(sum[:])
	const host = "example.com"

	uploadReq := httptest.NewRequest(http.MethodPut, "http://example.com/blossom/upload", bytes.NewReader(content))
	uploadReq.Header.Set("Content-Type", "text/plain")
	uploadReq.Header.Set("Authorization", blossomAuthHeader(t, priv, pubkey, "upload", "", host))
	uploadRec := httptest.NewRecorder()
	Blossom(uploadRec, uploadReq)
	if uploadRec.Code != http.StatusCreated {
		t.Fatalf("upload = %d, body: %s", uploadRec.Code, uploadRec.Body.String())
	}
	if uploadRec.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Fatal("upload response missing CORS header")
	}
	var descriptor blossomDescriptor
	if err := json.NewDecoder(uploadRec.Body).Decode(&descriptor); err != nil {
		t.Fatal(err)
	}
	if descriptor.SHA256 != sha || descriptor.Size != int64(len(content)) {
		t.Fatalf("unexpected descriptor: %+v", descriptor)
	}
	parsedURL, err := url.Parse(descriptor.URL)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(parsedURL.Path, "/blossom/"+sha) {
		t.Fatalf("descriptor URL = %q", descriptor.URL)
	}

	getReq := httptest.NewRequest(http.MethodGet, "http://example.com"+parsedURL.Path, nil)
	getRec := httptest.NewRecorder()
	Blossom(getRec, getReq)
	if getRec.Code != http.StatusOK || getRec.Body.String() != string(content) {
		t.Fatalf("get = %d body %q", getRec.Code, getRec.Body.String())
	}
	if getRec.Header().Get("Content-Type") != "text/plain" {
		t.Fatalf("content type = %q, want text/plain", getRec.Header().Get("Content-Type"))
	}

	headReq := httptest.NewRequest(http.MethodHead, "http://example.com"+parsedURL.Path, nil)
	headRec := httptest.NewRecorder()
	Blossom(headRec, headReq)
	if headRec.Code != http.StatusOK || headRec.Body.Len() != 0 {
		t.Fatalf("head = %d body length %d", headRec.Code, headRec.Body.Len())
	}

	optionsReq := httptest.NewRequest(http.MethodOptions, "http://example.com/blossom/upload", nil)
	optionsRec := httptest.NewRecorder()
	Blossom(optionsRec, optionsReq)
	if optionsRec.Code != http.StatusNoContent || !strings.Contains(optionsRec.Header().Get("Allow"), "PUT") {
		t.Fatalf("options = %d allow %q", optionsRec.Code, optionsRec.Header().Get("Allow"))
	}

	deleteReq := httptest.NewRequest(http.MethodDelete, "http://example.com"+parsedURL.Path, nil)
	deleteReq.Header.Set("Authorization", blossomAuthHeader(t, priv, pubkey, "delete", sha, host))
	deleteRec := httptest.NewRecorder()
	Blossom(deleteRec, deleteReq)
	if deleteRec.Code != http.StatusNoContent {
		t.Fatalf("delete = %d body: %s", deleteRec.Code, deleteRec.Body.String())
	}

	missingReq := httptest.NewRequest(http.MethodGet, "http://example.com"+parsedURL.Path, nil)
	missingRec := httptest.NewRecorder()
	Blossom(missingRec, missingReq)
	if missingRec.Code != http.StatusNotFound {
		t.Fatalf("get after delete = %d, want 404", missingRec.Code)
	}
}

func TestBlossomRequiresUploadAuthorization(t *testing.T) {
	oldDir := Dirconfig.DataDir
	Dirconfig.DataDir = t.TempDir()
	t.Cleanup(func() { Dirconfig.DataDir = oldDir })

	req := httptest.NewRequest(http.MethodPut, "http://example.com/blossom/upload", strings.NewReader("data"))
	rec := httptest.NewRecorder()
	Blossom(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthorized upload = %d, want 401", rec.Code)
	}
}
