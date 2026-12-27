package db

import (
	"context"
	"errors"

	"github.com/anacrolix/torrent/metainfo"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type PsqlLsDb struct {
	Db *pgxpool.Pool
}

func (db *PsqlLsDb) Open(dburl string) {
	var err error
	db.Db, err = openPsqlPool(dburl)
	if err != nil {
		DbL.Fatalln(err)
	}

	_, err = db.Db.Exec(context.Background(), `create table if not exists lockstatedb (infohash text primary key);`)
	if err != nil {
		DbL.Fatalln(err)
	}
}

func (db *PsqlLsDb) Close() {
	db.Db.Close()
}

func (db *PsqlLsDb) Lock(m metainfo.Hash) (err error) {
	_, err = db.Db.Exec(context.Background(), `insert into lockstatedb (infohash) values ($1) on conflict (infohash) do nothing;`, m.HexString())
	return
}

func (db *PsqlLsDb) Unlock(m metainfo.Hash) (err error) {
	_, err = db.Db.Exec(context.Background(), `delete from lockstatedb where infohash=$1;`, m.HexString())
	return
}

func (db *PsqlLsDb) IsLocked(m string) (bool, error) {
	var b bool
	err := db.Db.QueryRow(context.Background(), `select true from lockstatedb where infohash=$1;`, m).Scan(&b)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return b, nil
}
