//go:build cgo
// +build cgo

package db

import (
	"fmt"
	"sync"
	"time"

	"github.com/go-llsqlite/crawshaw"
	"github.com/go-llsqlite/crawshaw/sqlitex"

	"github.com/anacrolix/torrent/metainfo"
)

type Sqlite3Db struct {
	Db *sqlite.Conn
	mu sync.Mutex
}

func (db *Sqlite3Db) Open(fp string) {
	var err error

	db.Db, err = sqlite.OpenConn(fp, 0)
	if err != nil {
		DbL.Fatalln(err)
	}

	err = sqlitex.ExecScript(db.Db, `create table if not exists torrent (infohash text primary key,started boolean,addedat text,startedat text,owner text);`)

	if err != nil {
		DbL.Fatalln(err)
	}

	var hasOwner bool
	err = sqlitex.Exec(db.Db, `pragma table_info(torrent);`, func(stmt *sqlite.Stmt) error {
		if stmt.GetText("name") == "owner" {
			hasOwner = true
		}
		return nil
	})
	if err != nil {
		DbL.Fatalln(err)
	}
	if !hasOwner {
		err = sqlitex.ExecScript(db.Db, `alter table torrent add column owner text;`)
		if err != nil {
			DbL.Fatalln(err)
		}
	}
}

func (db *Sqlite3Db) Close() {
	db.mu.Lock()
	defer db.mu.Unlock()
	err := db.Db.Close()
	if err != nil {
		DbL.Fatalln(err)
	}
}

func (db *Sqlite3Db) Exists(ih metainfo.Hash) (ret bool) {
	db.mu.Lock()
	defer db.mu.Unlock()

	serr := sqlitex.Exec(
		db.Db, `select 1 from torrent where infohash=?;`,
		func(stmt *sqlite.Stmt) error {
			ret = stmt.ColumnInt(0) == 1
			return nil
		}, ih.HexString())
	if serr != nil {
		return false
	}
	return
}

func (db *Sqlite3Db) HasStarted(ih string) (ret bool) {
	db.mu.Lock()
	defer db.mu.Unlock()
	_ = sqlitex.Exec(
		db.Db, `select started from torrent where infohash=?;`,
		func(stmt *sqlite.Stmt) error {
			ret = stmt.ColumnInt(0) != 0
			return nil
		}, ih)

	return
}

func (db *Sqlite3Db) Add(ih metainfo.Hash, owner string) (err error) {
	db.mu.Lock()
	defer db.mu.Unlock()
	tn := time.Now().Format(time.RFC3339)
	err = sqlitex.Exec(db.Db, `insert into torrent (infohash,started,addedat,startedat,owner) values (?,?,?,?,?) on conflict (infohash) do nothing;`, nil, ih.HexString(), 0, tn, nil, owner)
	return
}

func (db *Sqlite3Db) Delete(ih metainfo.Hash) (err error) {
	db.mu.Lock()
	defer db.mu.Unlock()
	err = sqlitex.Exec(db.Db, `delete from torrent where infohash=?;`, nil, ih.HexString())
	return
}

func (db *Sqlite3Db) Start(ih metainfo.Hash) (err error) {
	db.mu.Lock()
	defer db.mu.Unlock()
	tn := time.Now().Format(time.RFC3339)
	err = sqlitex.Exec(db.Db, `update torrent set started=?,startedat=? where infohash=?;`, nil, 1, tn, ih.HexString())
	return
}

func (db *Sqlite3Db) SetStarted(ih metainfo.Hash, inp bool) (err error) {
	db.mu.Lock()
	defer db.mu.Unlock()
	if inp {
		err = sqlitex.Exec(db.Db, `update torrent set started=? where infohash=?;`, nil, 1, ih.HexString())
	} else {
		err = sqlitex.Exec(db.Db, `update torrent set started=?,startedat=NULL where infohash=?;`, nil, 0, ih.HexString())
	}
	return
}

func (db *Sqlite3Db) GetTorrent(ih metainfo.Hash) (*Torrent, error) {
	var trnt Torrent
	var exists bool
	var serr error
	var terr error

	db.mu.Lock()
	defer db.mu.Unlock()
	serr = sqlitex.Exec(
		db.Db, `select infohash,started,addedat,startedat,owner from torrent where infohash=?;`,
		func(stmt *sqlite.Stmt) error {
			exists = true
			trnt.Infohash = ih
			trnt.Owner = stmt.GetText("owner")
			trnt.Started = stmt.ColumnInt(1) != 0
			trnt.AddedAt, terr = time.Parse(time.RFC3339, stmt.GetText("addedat"))
			if terr != nil {
				DbL.Println(terr)
				return terr
			}
			if startedAt := stmt.GetText("startedat"); startedAt != "" {
				trnt.StartedAt, terr = time.Parse(time.RFC3339, startedAt)
				if terr != nil {
					DbL.Println(terr)
					return terr
				}
			}
			return nil
		}, ih.HexString())

	if serr != nil {
		return nil, serr
	}
	if !exists {
		return nil, fmt.Errorf("Torrent doesn't exist")
	}
	return &trnt, nil
}

func (db *Sqlite3Db) GetTorrents() (Trnts []*Torrent, err error) {
	Trnts = make([]*Torrent, 0)

	var serr error
	var terr error
	db.mu.Lock()
	defer db.mu.Unlock()
	serr = sqlitex.Exec(
		db.Db, `select infohash,started,addedat,startedat,owner from torrent;`,
		func(stmt *sqlite.Stmt) error {
			var trnt Torrent
			trnt.Infohash, terr = MetafromHex(stmt.GetText("infohash"))
			if terr != nil {
				DbL.Println(terr)
				return terr
			}
			trnt.Owner = stmt.GetText("owner")
			trnt.Started = stmt.ColumnInt(1) != 0
			trnt.AddedAt, terr = time.Parse(time.RFC3339, stmt.GetText("addedat"))
			if terr != nil {
				DbL.Println(terr)
				return terr
			}
			if startedAt := stmt.GetText("startedat"); startedAt != "" {
				trnt.StartedAt, terr = time.Parse(time.RFC3339, startedAt)
				if terr != nil {
					DbL.Println(terr)
					return terr
				}
			}
			Trnts = append(Trnts, &trnt)
			return nil
		})
	if serr != nil {
		return Trnts, serr
	}

	return Trnts, nil
}
