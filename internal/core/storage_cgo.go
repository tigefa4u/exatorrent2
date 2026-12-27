//go:build cgo
// +build cgo

package core

import (
	"os"
	"path/filepath"

	"github.com/tigefa4u/exatorrent2/internal/db"

	"github.com/anacrolix/torrent"
)

func sqliteSetup(tc *torrent.ClientConfig) {
	var err error

	Engine.TorDb = &db.Sqlite3Db{}
	torcPath := filepath.Join(Dirconfig.DataDir, "torc.db")
	Engine.TorDb.Open(torcPath)
	chmodPrivate(torcPath)

	Engine.TrackerDB = &db.SqliteTdb{}
	trackersPath := filepath.Join(Dirconfig.DataDir, "trackers.db")
	Engine.TrackerDB.Open(trackersPath)
	chmodPrivate(trackersPath)

	Engine.FsDb = &db.SqliteFSDb{}
	fileStatePath := filepath.Join(Dirconfig.DataDir, "filestate.db")
	Engine.FsDb.Open(fileStatePath)
	chmodPrivate(fileStatePath)

	Engine.LsDb = &db.SqliteLSDb{}
	lockStatePath := filepath.Join(Dirconfig.DataDir, "lockstate.db")
	Engine.LsDb.Open(lockStatePath)
	chmodPrivate(lockStatePath)

	Engine.UDb = &db.Sqlite3UserDb{}
	userPath := filepath.Join(Dirconfig.DataDir, "user.db")
	Engine.UDb.Open(userPath)
	chmodPrivate(userPath)

	Engine.TUDb = &db.SqliteTorrentUserDb{}
	torrentUserPath := filepath.Join(Dirconfig.DataDir, "torrentuser.db")
	Engine.TUDb.Open(torrentUserPath)
	chmodPrivate(torrentUserPath)

	Engine.PcDb, err = db.NewSqlitePieceCompletion(Dirconfig.DataDir)

	if err != nil {
		Err.Fatalln("Unable to create sqlite3 database for PieceCompletion")
	}
	chmodPrivate(filepath.Join(Dirconfig.DataDir, "pcomp.db"))

	s3path := filepath.Join(Dirconfig.DataDir, "s3.db")
	Engine.S3.DB, err = db.NewSqliteS3Db(s3path)
	if err != nil {
		Err.Fatalln("Unable to create sqlite3 database for S3 catalog", err)
	}
	chmodPrivate(s3path)

}

func chmodPrivate(path string) {
	if err := os.Chmod(path, 0600); err != nil {
		Warn.Println("Unable to set permissions on", path, err)
	}
}
