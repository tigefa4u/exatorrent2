//go:build cgo

package core

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/anacrolix/torrent/metainfo"

	"github.com/tigefa4u/exatorrent2/internal/db"
)

func TestTorrentOwnerAuthorization(t *testing.T) {
	dir := t.TempDir()
	oldTor := Engine.TorDb
	oldTU := Engine.TUDb
	oldDir := Dirconfig.TrntDir
	Engine.TorDb = &db.Sqlite3Db{}
	Engine.TorDb.Open(filepath.Join(dir, "torrent.db"))
	Engine.TUDb = &db.SqliteTorrentUserDb{}
	Engine.TUDb.Open(filepath.Join(dir, "torrentuser.db"))
	Dirconfig.TrntDir = dir
	t.Cleanup(func() {
		Engine.TorDb.Close()
		Engine.TUDb.Close()
		Engine.TorDb = oldTor
		Engine.TUDb = oldTU
		Dirconfig.TrntDir = oldDir
	})

	ih := metainfo.NewHashFromHex(strings.Repeat("ef", 20))
	if err := Engine.TorDb.Add(ih, "bob"); err != nil {
		t.Fatal(err)
	}
	if err := Engine.TUDb.Add("alice", ih); err != nil {
		t.Fatal(err)
	}
	if err := Engine.TUDb.Add("bob", ih); err != nil {
		t.Fatal(err)
	}
	if isTorrentOwnerOrAdmin("alice", ih) {
		t.Fatal("non-owner alice was authorized")
	}
	if !isTorrentOwnerOrAdmin("bob", ih) {
		t.Fatal("owner bob was not authorized")
	}
	if !isTorrentOwnerOrAdmin("", ih) {
		t.Fatal("admin bypass was not authorized")
	}

	torrentDir := filepath.Join(dir, ih.HexString())
	if err := os.MkdirAll(torrentDir, 0755); err != nil {
		t.Fatal(err)
	}
	dataFile := filepath.Join(torrentDir, "data.bin")
	if err := os.WriteFile(dataFile, []byte("keep"), 0644); err != nil {
		t.Fatal(err)
	}
	DeleteTorrent("alice", ih)
	if _, err := os.Stat(dataFile); err != nil {
		t.Fatalf("non-owner deleted torrent data: %v", err)
	}
}

func TestTorrentOwnerMissingDeniesNonAdmin(t *testing.T) {
	dir := t.TempDir()
	oldTor := Engine.TorDb
	Engine.TorDb = &db.Sqlite3Db{}
	Engine.TorDb.Open(filepath.Join(dir, "torrent.db"))
	t.Cleanup(func() {
		Engine.TorDb.Close()
		Engine.TorDb = oldTor
	})

	ih := metainfo.NewHashFromHex(strings.Repeat("12", 20))
	if err := Engine.TorDb.Add(ih, ""); err != nil {
		t.Fatal(err)
	}
	if isTorrentOwnerOrAdmin("alice", ih) {
		t.Fatal("legacy ownerless torrent authorized a normal user")
	}
}
