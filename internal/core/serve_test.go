package core

import (
	"archive/tar"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/anacrolix/torrent/metainfo"

	"github.com/tigefa4u/exatorrent2/internal/db"
)

type testLockStateDB struct {
	locked bool
	err    error
}

func (f *testLockStateDB) Open(string) {}
func (f *testLockStateDB) Close()      {}
func (f *testLockStateDB) Lock(metainfo.Hash) error {
	return nil
}
func (f *testLockStateDB) Unlock(metainfo.Hash) error {
	return nil
}
func (f *testLockStateDB) IsLocked(string) (bool, error) {
	return f.locked, f.err
}

func setupTestTorrentRoot(t *testing.T, lockDB db.LockStateDb) (string, string) {
	t.Helper()
	oldDB := Engine.LsDb
	oldDir := Dirconfig.TrntDir
	Engine.LsDb = lockDB
	Dirconfig.TrntDir = t.TempDir()
	t.Cleanup(func() {
		Engine.LsDb = oldDB
		Dirconfig.TrntDir = oldDir
	})
	ih := metainfo.NewHashFromHex(strings.Repeat("ab", 20))
	return ih.HexString(), Dirconfig.TrntDir
}

func TestTorrentServeRejectsPathTraversal(t *testing.T) {
	hash, root := setupTestTorrentRoot(t, &testLockStateDB{})
	if err := os.MkdirAll(filepath.Join(root, "data"), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "data", "secret.txt"), []byte("secret"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, hash), 0755); err != nil {
		t.Fatal(err)
	}

	tests := []string{
		"http://example.com/api/torrent/%2e%2e/data?dl=tar",
		"http://example.com/api/torrent/" + hash + "/../data?dl=tar",
		"http://example.com/api/torrent/" + hash + "/..%2fdata?dl=tar",
	}
	for _, target := range tests {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, target, nil)
		TorrentServe(rec, req)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("GET %s = %d, want 404 (body %q)", target, rec.Code, rec.Body.String())
		}
	}
}

func TestTorrentServeCanonicalizesInfohashForLock(t *testing.T) {
	hash, root := setupTestTorrentRoot(t, &testLockStateDB{locked: true})
	if err := os.MkdirAll(filepath.Join(root, hash), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, hash, "private.txt"), []byte("private"), 0644); err != nil {
		t.Fatal(err)
	}

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "http://example.com/api/torrent/"+strings.ToUpper(hash)+"/?dl=tar", nil)
	TorrentServe(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("uppercase infohash request = %d, want 404", rec.Code)
	}
}

func TestTorrentServeFailsClosedOnLockError(t *testing.T) {
	hash, _ := setupTestTorrentRoot(t, &testLockStateDB{err: os.ErrClosed})
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "http://example.com/api/torrent/"+hash+"/", nil)
	TorrentServe(rec, req)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("lock DB error request = %d, want 500", rec.Code)
	}
}

func TestTorrentServeAllowsArchiveInsideTorrent(t *testing.T) {
	hash, root := setupTestTorrentRoot(t, &testLockStateDB{})
	torrentDir := filepath.Join(root, hash)
	if err := os.MkdirAll(torrentDir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(torrentDir, "file.txt"), []byte("hello"), 0644); err != nil {
		t.Fatal(err)
	}

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "http://example.com/api/torrent/"+hash+"/?dl=tar", nil)
	TorrentServe(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("archive request = %d, want 200", rec.Code)
	}
	tr := tar.NewReader(rec.Body)
	hdr, err := tr.Next()
	if err != nil {
		t.Fatalf("reading tar: %v", err)
	}
	if hdr.Name != "file.txt" {
		t.Fatalf("tar entry = %q, want file.txt", hdr.Name)
	}
	data, err := io.ReadAll(tr)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "hello" {
		t.Fatalf("tar content = %q, want hello", data)
	}
}

func TestTorrentServeAllowsLockedDownloadWithScopedToken(t *testing.T) {
	hash, root := setupTestTorrentRoot(t, &testLockStateDB{locked: true})
	ih := metainfo.NewHashFromHex(hash)
	torrentDir := filepath.Join(root, hash)
	if err := os.MkdirAll(torrentDir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(torrentDir, "file.txt"), []byte("hello"), 0644); err != nil {
		t.Fatal(err)
	}
	token, err := downloadTokens.Issue("alice", ih, "")
	if err != nil {
		t.Fatal(err)
	}

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "http://example.com/api/torrent/"+hash+"/?dl=tar&token="+token, nil)
	TorrentServe(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("token-authorized archive = %d, want 200", rec.Code)
	}

	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "http://example.com/api/torrent/"+hash+"/?dl=tar&token=wrong", nil)
	TorrentServe(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("wrong-token archive = %d, want 404", rec.Code)
	}
}

func TestCleanTorrentRelPath(t *testing.T) {
	valid := map[string]string{
		"":            "",
		"/":           "",
		"/file.txt":   "file.txt",
		"dir/file.md": "dir/file.md",
	}
	for in, want := range valid {
		got, ok := cleanTorrentRelPath(in)
		if !ok || got != want {
			t.Fatalf("cleanTorrentRelPath(%q) = (%q, %v), want (%q, true)", in, got, ok, want)
		}
	}
	for _, in := range []string{"..", "../secret", "dir/../secret", "dir//file", "./file"} {
		if got, ok := cleanTorrentRelPath(in); ok {
			t.Fatalf("cleanTorrentRelPath(%q) = %q, true; want rejection", in, got)
		}
	}
}

func TestArchiveErrorsReturnServerError(t *testing.T) {
	missing := filepath.Join(t.TempDir(), "missing")
	rec := httptest.NewRecorder()
	TarDir(missing, rec, "test")
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("TarDir missing path = %d, want 500", rec.Code)
	}
	rec = httptest.NewRecorder()
	ZipDir(missing, rec, "test")
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("ZipDir missing path = %d, want 500", rec.Code)
	}
}
