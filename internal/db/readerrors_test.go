//go:build cgo

package db

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/anacrolix/torrent/metainfo"
)

func TestSqliteReadErrors(t *testing.T) {
	dir := t.TempDir()
	ih := metainfo.NewHashFromHex(strings.Repeat("ab", 20))

	fsdb := &SqliteFSDb{}
	fsdb.Open(filepath.Join(dir, "filestate.db"))
	fsdb.Close()
	if _, err := fsdb.Get(ih); err == nil {
		t.Fatal("FsDb.Get returned no error after close")
	}

	tdb := &SqliteTdb{}
	tdb.Open(filepath.Join(dir, "trackers.db"))
	tdb.Close()
	if _, err := tdb.Count(); err == nil {
		t.Fatal("TrackerDb.Count returned no error after close")
	}
	if _, err := tdb.Get(); err == nil {
		t.Fatal("TrackerDb.Get returned no error after close")
	}

	tudb := &SqliteTorrentUserDb{}
	tudb.Open(filepath.Join(dir, "torrentuser.db"))
	tudb.Close()
	if _, err := tudb.ListTorrents("aliceuser"); err == nil {
		t.Fatal("TorrentUserDb.ListTorrents returned no error after close")
	}
	if _, err := tudb.ListUsers(ih); err == nil {
		t.Fatal("TorrentUserDb.ListUsers returned no error after close")
	}

	udb := &Sqlite3UserDb{}
	udb.Open(filepath.Join(dir, "user.db"))
	udb.Close()
	if _, err := udb.GetUsers(); err == nil {
		t.Fatal("UserDb.GetUsers returned no error after close")
	}
}
