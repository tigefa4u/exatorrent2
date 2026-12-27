package core

import (
	"strings"
	"testing"
	"time"

	"github.com/anacrolix/torrent/metainfo"
)

func TestDownloadTokenScope(t *testing.T) {
	ih := metainfo.NewHashFromHex(strings.Repeat("ab", 20))
	other := metainfo.NewHashFromHex(strings.Repeat("cd", 20))
	token, err := downloadTokens.Issue("alice", ih, "dir/file.txt")
	if err != nil {
		t.Fatal(err)
	}
	if !downloadTokens.Validate(token, ih, "dir/file.txt") {
		t.Fatal("valid scoped token rejected")
	}
	if downloadTokens.Validate(token, other, "dir/file.txt") {
		t.Fatal("token accepted for a different infohash")
	}
	if downloadTokens.Validate(token, ih, "dir/other.txt") {
		t.Fatal("token accepted for a different path")
	}
	if downloadTokens.Validate("", ih, "dir/file.txt") {
		t.Fatal("empty token accepted")
	}

	downloadTokens.mu.Lock()
	grant := downloadTokens.tokens[token]
	grant.expires = time.Now().Add(-time.Minute)
	downloadTokens.tokens[token] = grant
	downloadTokens.mu.Unlock()
	if downloadTokens.Validate(token, ih, "dir/file.txt") {
		t.Fatal("expired token accepted")
	}
}
