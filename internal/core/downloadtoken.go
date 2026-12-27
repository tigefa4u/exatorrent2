package core

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"sync"
	"time"

	"github.com/anacrolix/torrent/metainfo"
)

const downloadTokenTTL = time.Hour

type downloadGrant struct {
	username string
	infohash metainfo.Hash
	path     string
	expires  time.Time
}

type downloadTokenStore struct {
	mu     sync.Mutex
	tokens map[string]downloadGrant
}

var downloadTokens = &downloadTokenStore{tokens: make(map[string]downloadGrant)}

func (s *downloadTokenStore) Issue(username string, ih metainfo.Hash, rel string) (string, error) {
	clean, ok := cleanTorrentRelPath(rel)
	if !ok {
		return "", fmt.Errorf("invalid path")
	}
	var raw [32]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	token := hex.EncodeToString(raw[:])
	now := time.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.tokens == nil {
		s.tokens = make(map[string]downloadGrant)
	}
	for key, grant := range s.tokens {
		if now.After(grant.expires) {
			delete(s.tokens, key)
		}
	}
	s.tokens[token] = downloadGrant{
		username: username,
		infohash: ih,
		path:     clean,
		expires:  now.Add(downloadTokenTTL),
	}
	return token, nil
}

func (s *downloadTokenStore) Validate(token string, ih metainfo.Hash, rel string) bool {
	if token == "" {
		return false
	}
	clean, ok := cleanTorrentRelPath(rel)
	if !ok {
		return false
	}
	now := time.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	grant, ok := s.tokens[token]
	if !ok {
		return false
	}
	if now.After(grant.expires) {
		delete(s.tokens, token)
		return false
	}
	return grant.infohash == ih && grant.path == clean
}
