//go:build cgo

package db

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/anacrolix/torrent/metainfo"
	"github.com/go-llsqlite/crawshaw"
	"github.com/go-llsqlite/crawshaw/sqlitex"
)

func TestSqliteTorrentOwner(t *testing.T) {
	dir := t.TempDir()
	tdb := &Sqlite3Db{}
	tdb.Open(filepath.Join(dir, "torrent.db"))
	defer tdb.Close()

	ih := metainfo.NewHashFromHex(strings.Repeat("ab", 20))
	if err := tdb.Add(ih, "alice"); err != nil {
		t.Fatal(err)
	}
	trnt, err := tdb.GetTorrent(ih)
	if err != nil {
		t.Fatal(err)
	}
	if trnt.Owner != "alice" {
		t.Fatalf("owner = %q, want alice", trnt.Owner)
	}
	if err := tdb.Add(ih, "bob"); err != nil {
		t.Fatal(err)
	}
	trnt, err = tdb.GetTorrent(ih)
	if err != nil {
		t.Fatal(err)
	}
	if trnt.Owner != "alice" {
		t.Fatalf("owner after conflict = %q, want alice", trnt.Owner)
	}
	list, err := tdb.GetTorrents()
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 || list[0].Owner != "alice" {
		t.Fatalf("torrents = %+v, want one torrent owned by alice", list)
	}
}

func TestSqliteTorrentOwnerMigration(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "torrent.db")
	conn, err := sqlite.OpenConn(path, 0)
	if err != nil {
		t.Fatal(err)
	}
	ih := metainfo.NewHashFromHex(strings.Repeat("cd", 20))
	now := time.Now().Format(time.RFC3339)
	err = sqlitex.ExecScript(conn, `create table torrent (infohash text primary key,started boolean,addedat text,startedat text);`)
	if err == nil {
		err = sqlitex.Exec(conn, `insert into torrent (infohash,started,addedat,startedat) values (?,?,?,?);`, nil, ih.HexString(), 0, now, now)
	}
	if err == nil {
		err = conn.Close()
	}
	if err != nil {
		t.Fatal(err)
	}

	tdb := &Sqlite3Db{}
	tdb.Open(path)
	defer tdb.Close()
	trnt, err := tdb.GetTorrent(ih)
	if err != nil {
		t.Fatal(err)
	}
	if trnt.Owner != "" {
		t.Fatalf("legacy owner = %q, want empty", trnt.Owner)
	}
}

func TestSqliteTorrentStartedAtLifecycle(t *testing.T) {
	dir := t.TempDir()
	tdb := &Sqlite3Db{}
	tdb.Open(filepath.Join(dir, "torrent.db"))
	defer tdb.Close()

	ih := metainfo.NewHashFromHex(strings.Repeat("ef", 20))
	if err := tdb.Add(ih, "alice"); err != nil {
		t.Fatal(err)
	}
	trnt, err := tdb.GetTorrent(ih)
	if err != nil {
		t.Fatal(err)
	}
	if trnt.Started || !trnt.StartedAt.IsZero() {
		t.Fatalf("new torrent started=%v startedAt=%v, want false/zero", trnt.Started, trnt.StartedAt)
	}
	if err := tdb.Start(ih); err != nil {
		t.Fatal(err)
	}
	trnt, err = tdb.GetTorrent(ih)
	if err != nil {
		t.Fatal(err)
	}
	if !trnt.Started || trnt.StartedAt.IsZero() {
		t.Fatalf("started torrent started=%v startedAt=%v, want true/nonzero", trnt.Started, trnt.StartedAt)
	}
	startedAt := trnt.StartedAt
	if err := tdb.Add(ih, "bob"); err != nil {
		t.Fatal(err)
	}
	trnt, err = tdb.GetTorrent(ih)
	if err != nil {
		t.Fatal(err)
	}
	if trnt.Owner != "alice" || trnt.StartedAt != startedAt {
		t.Fatalf("re-add overwrote owner/startedAt: owner=%q startedAt=%v", trnt.Owner, trnt.StartedAt)
	}
	if err := tdb.SetStarted(ih, false); err != nil {
		t.Fatal(err)
	}
	trnt, err = tdb.GetTorrent(ih)
	if err != nil {
		t.Fatal(err)
	}
	if trnt.Started || !trnt.StartedAt.IsZero() {
		t.Fatalf("stopped torrent started=%v startedAt=%v, want false/zero", trnt.Started, trnt.StartedAt)
	}
}
