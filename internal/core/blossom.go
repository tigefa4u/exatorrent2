package core

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	blossomMaxUploadBytes = 256 << 20
	blossomAuthKind       = 24242
)

var (
	errBlossomUnauthorized = errors.New("unauthorized")
	errBlossomNotFound     = errors.New("not found")
)

type blossomMeta struct {
	SHA256   string `json:"sha256"`
	Size     int64  `json:"size"`
	Type     string `json:"type"`
	Uploaded int64  `json:"uploaded"`
	Pubkey   string `json:"pubkey,omitempty"`
	Ext      string `json:"ext,omitempty"`
}

type blossomDescriptor struct {
	URL      string `json:"url"`
	SHA256   string `json:"sha256"`
	Size     int64  `json:"size"`
	Type     string `json:"type"`
	Uploaded int64  `json:"uploaded"`
}

func blossomBaseDir() string {
	return filepath.Join(Dirconfig.DataDir, "blossom")
}

func blossomBlobPath(sha string) string {
	return filepath.Join(blossomBaseDir(), "blobs", sha)
}

func blossomMetaPath(sha string) string {
	return filepath.Join(blossomBaseDir(), "meta", sha+".json")
}

func Blossom(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Headers", "Authorization, *")
	w.Header().Set("Access-Control-Expose-Headers", "Allow")
	path := strings.TrimPrefix(r.URL.Path, "/blossom")
	if path == "" {
		path = "/"
	}
	if r.Method == http.MethodOptions {
		blossomOptions(w, path)
		return
	}
	switch {
	case path == "/upload":
		if r.Method != http.MethodPut {
			blossomMethodNotAllowed(w, "PUT, OPTIONS")
			return
		}
		blossomUpload(w, r)
	case strings.HasPrefix(path, "/list/"):
		pubkey := strings.TrimPrefix(path, "/list/")
		if r.Method != http.MethodGet {
			blossomMethodNotAllowed(w, "GET, OPTIONS")
			return
		}
		blossomList(w, r, pubkey)
	default:
		sha, ok := blossomHashFromPath(path)
		if !ok {
			blossomNotFound(w)
			return
		}
		switch r.Method {
		case http.MethodGet, http.MethodHead:
			blossomGet(w, r, sha)
		case http.MethodDelete:
			blossomDelete(w, r, sha)
		default:
			blossomMethodNotAllowed(w, "GET, HEAD, DELETE, OPTIONS")
		}
	}
}

func blossomOptions(w http.ResponseWriter, path string) {
	var allow string
	switch {
	case path == "/upload":
		allow = "PUT, OPTIONS"
	case strings.HasPrefix(path, "/list/"):
		allow = "GET, OPTIONS"
	default:
		if _, ok := blossomHashFromPath(path); ok {
			allow = "GET, HEAD, DELETE, OPTIONS"
		} else {
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	w.Header().Set("Allow", allow)
	w.Header().Set("Access-Control-Allow-Methods", allow)
	w.WriteHeader(http.StatusNoContent)
}

func blossomMethodNotAllowed(w http.ResponseWriter, allow string) {
	w.Header().Set("Allow", allow)
	w.Header().Set("Access-Control-Allow-Methods", allow)
	http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
}

func blossomNotFound(w http.ResponseWriter) {
	http.Error(w, "Not Found", http.StatusNotFound)
}

func blossomHashFromPath(path string) (string, bool) {
	path = strings.TrimPrefix(path, "/")
	if path == "" || strings.Contains(path, "/") {
		return "", false
	}
	name := path
	if dot := strings.IndexByte(name, '.'); dot >= 0 {
		name = name[:dot]
	}
	if len(name) != 64 {
		return "", false
	}
	if _, err := hex.DecodeString(name); err != nil {
		return "", false
	}
	return strings.ToLower(name), true
}

func blossomUpload(w http.ResponseWriter, r *http.Request) {
	authEvent, err := validateBlossomAuth(r, "upload", "", false)
	if err != nil {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	blobsDir := filepath.Join(blossomBaseDir(), "blobs")
	metaDir := filepath.Join(blossomBaseDir(), "meta")
	if err := os.MkdirAll(blobsDir, 0755); err != nil {
		http.Error(w, "Could not prepare blob storage", http.StatusInternalServerError)
		return
	}
	if err := os.MkdirAll(metaDir, 0755); err != nil {
		http.Error(w, "Could not prepare blob storage", http.StatusInternalServerError)
		return
	}
	temp, err := os.CreateTemp(blobsDir, ".upload-*")
	if err != nil {
		http.Error(w, "Could not prepare upload", http.StatusInternalServerError)
		return
	}
	tempPath := temp.Name()
	cleanup := true
	defer func() {
		_ = temp.Close()
		if cleanup {
			_ = os.Remove(tempPath)
		}
	}()
	limited := http.MaxBytesReader(w, r.Body, blossomMaxUploadBytes)
	hasher := sha256.New()
	size, err := io.Copy(io.MultiWriter(temp, hasher), limited)
	if err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			http.Error(w, "Content Too Large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "Could not read upload", http.StatusBadRequest)
		return
	}
	if err := temp.Close(); err != nil {
		http.Error(w, "Could not store upload", http.StatusInternalServerError)
		return
	}
	sha := hex.EncodeToString(hasher.Sum(nil))
	if provided := strings.ToLower(strings.TrimSpace(r.Header.Get("X-SHA-256"))); provided != "" && provided != sha {
		http.Error(w, "X-SHA-256 does not match body", http.StatusConflict)
		return
	}
	if !blossomAuthAllowsHash(authEvent, sha) {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	metaPath := blossomMetaPath(sha)
	if meta, err := readBlossomMeta(sha); err == nil {
		_ = os.Remove(tempPath)
		cleanup = false
		writeJSONResponse(w, http.StatusOK, blossomDescriptorFor(r, meta))
		return
	}
	blobPath := blossomBlobPath(sha)
	if err := os.Rename(tempPath, blobPath); err != nil {
		http.Error(w, "Could not store blob", http.StatusInternalServerError)
		return
	}
	cleanup = false
	contentType := strings.TrimSpace(r.Header.Get("Content-Type"))
	if parsed, _, err := mime.ParseMediaType(contentType); err == nil && parsed != "" {
		contentType = parsed
	} else {
		contentType = "application/octet-stream"
	}
	meta := blossomMeta{
		SHA256:   sha,
		Size:     size,
		Type:     contentType,
		Uploaded: time.Now().Unix(),
		Pubkey:   authEvent.Pubkey,
		Ext:      blossomExtension(contentType),
	}
	data, err := json.Marshal(meta)
	if err != nil {
		http.Error(w, "Could not store blob metadata", http.StatusInternalServerError)
		return
	}
	if err := os.WriteFile(metaPath, data, 0600); err != nil {
		_ = os.Remove(blobPath)
		http.Error(w, "Could not store blob metadata", http.StatusInternalServerError)
		return
	}
	writeJSONResponse(w, http.StatusCreated, blossomDescriptorFor(r, meta))
}

func blossomGet(w http.ResponseWriter, r *http.Request, sha string) {
	meta, err := readBlossomMeta(sha)
	if err != nil {
		blossomNotFound(w)
		return
	}
	blob, err := os.Open(blossomBlobPath(sha))
	if err != nil {
		blossomNotFound(w)
		return
	}
	defer blob.Close()
	if meta.Type != "" {
		w.Header().Set("Content-Type", meta.Type)
	}
	http.ServeContent(w, r, sha+meta.Ext, time.Unix(meta.Uploaded, 0), blob)
}

func blossomDelete(w http.ResponseWriter, r *http.Request, sha string) {
	authEvent, err := validateBlossomAuth(r, "delete", sha, true)
	if err != nil {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	meta, err := readBlossomMeta(sha)
	if err != nil {
		blossomNotFound(w)
		return
	}
	if meta.Pubkey != "" && !strings.EqualFold(meta.Pubkey, authEvent.Pubkey) {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	if err := os.Remove(blossomBlobPath(sha)); err != nil && !os.IsNotExist(err) {
		http.Error(w, "Could not delete blob", http.StatusInternalServerError)
		return
	}
	_ = os.Remove(blossomMetaPath(sha))
	w.WriteHeader(http.StatusNoContent)
}

func blossomList(w http.ResponseWriter, r *http.Request, pubkey string) {
	authEvent, err := validateBlossomAuth(r, "list", "", false)
	if err != nil {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	if len(pubkey) != 64 {
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}
	if _, err := hex.DecodeString(pubkey); err != nil {
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}
	if !strings.EqualFold(pubkey, authEvent.Pubkey) {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	entries, err := os.ReadDir(filepath.Join(blossomBaseDir(), "meta"))
	if err != nil {
		writeJSONResponse(w, http.StatusOK, []blossomDescriptor{})
		return
	}
	metas := make([]blossomMeta, 0)
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		data, err := os.ReadFile(filepath.Join(blossomBaseDir(), "meta", entry.Name()))
		if err != nil {
			continue
		}
		var meta blossomMeta
		if json.Unmarshal(data, &meta) != nil || !strings.EqualFold(meta.Pubkey, pubkey) {
			continue
		}
		metas = append(metas, meta)
	}
	sort.Slice(metas, func(i, j int) bool { return metas[i].Uploaded > metas[j].Uploaded })
	limit := 100
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
			limit = parsed
		}
	}
	if len(metas) > limit {
		metas = metas[:limit]
	}
	result := make([]blossomDescriptor, 0, len(metas))
	for _, meta := range metas {
		result = append(result, blossomDescriptorFor(r, meta))
	}
	writeJSONResponse(w, http.StatusOK, result)
}

func readBlossomMeta(sha string) (blossomMeta, error) {
	data, err := os.ReadFile(blossomMetaPath(sha))
	if err != nil {
		return blossomMeta{}, errBlossomNotFound
	}
	var meta blossomMeta
	if err := json.Unmarshal(data, &meta); err != nil {
		return blossomMeta{}, errBlossomNotFound
	}
	return meta, nil
}

func blossomDescriptorFor(r *http.Request, meta blossomMeta) blossomDescriptor {
	scheme := "http"
	if isHTTPSRequest(r) {
		scheme = "https"
	}
	return blossomDescriptor{
		URL:      scheme + "://" + r.Host + "/blossom/" + meta.SHA256 + meta.Ext,
		SHA256:   meta.SHA256,
		Size:     meta.Size,
		Type:     meta.Type,
		Uploaded: meta.Uploaded,
	}
}

func blossomExtension(contentType string) string {
	extensions, err := mime.ExtensionsByType(contentType)
	if err == nil && len(extensions) > 0 {
		sort.Strings(extensions)
		for _, ext := range extensions {
			if ext != "" {
				return ext
			}
		}
	}
	return ".bin"
}

func validateBlossomAuth(r *http.Request, action, expectedX string, requireX bool) (*nostrAuthEvent, error) {
	header := strings.TrimSpace(r.Header.Get("Authorization"))
	parts := strings.Fields(header)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Nostr") {
		return nil, errBlossomUnauthorized
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		raw, err = base64.URLEncoding.DecodeString(parts[1])
	}
	if err != nil {
		return nil, errBlossomUnauthorized
	}
	var event nostrAuthEvent
	if err := json.Unmarshal(raw, &event); err != nil {
		return nil, errBlossomUnauthorized
	}
	if event.Kind != blossomAuthKind {
		return nil, errBlossomUnauthorized
	}
	if err := verifyNostrEventSignature(&event); err != nil {
		return nil, errBlossomUnauthorized
	}
	now := time.Now().Unix()
	if event.CreatedAt > now+60 {
		return nil, errBlossomUnauthorized
	}
	expiration := firstTagValue(event.Tags, "expiration")
	if expiration == "" {
		return nil, errBlossomUnauthorized
	}
	expiresAt, err := strconv.ParseInt(expiration, 10, 64)
	if err != nil || expiresAt <= now {
		return nil, errBlossomUnauthorized
	}
	if !hasTagValue(event.Tags, "t", action) {
		return nil, errBlossomUnauthorized
	}
	host := strings.ToLower(r.Host)
	hostname := host
	if h, _, err := net.SplitHostPort(host); err == nil {
		hostname = h
	}
	if servers := tagValues(event.Tags, "server"); len(servers) > 0 {
		matched := false
		for _, server := range servers {
			normalized := strings.ToLower(strings.TrimPrefix(strings.TrimPrefix(server, "https://"), "http://"))
			normalized = strings.TrimSuffix(normalized, "/")
			if normalized == host || normalized == hostname {
				matched = true
				break
			}
		}
		if !matched {
			return nil, errBlossomUnauthorized
		}
	}
	if requireX && !hasTagValue(event.Tags, "x", expectedX) {
		return nil, errBlossomUnauthorized
	}
	return &event, nil
}

func blossomAuthAllowsHash(event *nostrAuthEvent, sha string) bool {
	hashes := tagValues(event.Tags, "x")
	if len(hashes) == 0 {
		return true
	}
	for _, hash := range hashes {
		if strings.EqualFold(hash, sha) {
			return true
		}
	}
	return false
}

func firstTagValue(tags [][]string, name string) string {
	for _, tag := range tags {
		if len(tag) >= 2 && tag[0] == name {
			return tag[1]
		}
	}
	return ""
}

func tagValues(tags [][]string, name string) []string {
	var values []string
	for _, tag := range tags {
		if len(tag) >= 2 && tag[0] == name {
			values = append(values, tag[1])
		}
	}
	return values
}

func hasTagValue(tags [][]string, name, value string) bool {
	for _, tag := range tags {
		if len(tag) >= 2 && tag[0] == name && strings.EqualFold(tag[1], value) {
			return true
		}
	}
	return false
}
