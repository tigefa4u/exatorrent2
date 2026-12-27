package db

import (
	"context"
	"time"

	"github.com/anacrolix/torrent/metainfo"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type PsqlTrntDb struct {
	Db *pgxpool.Pool
}

func (db *PsqlTrntDb) Open(dburl string) {
	var err error
	db.Db, err = openPsqlPool(dburl)
	if err != nil {
		DbL.Fatalln(err)
	}
	_, err = db.Db.Exec(context.Background(), `create table if not exists torrent (infohash text primary key,started boolean,addedat timestamptz,startedat timestamptz,owner text);`)
	if err != nil {
		DbL.Fatalln(err)
	}
	_, err = db.Db.Exec(context.Background(), `alter table torrent add column if not exists owner text;`)
	if err != nil {
		DbL.Fatalln(err)
	}
}

func (db *PsqlTrntDb) Close() {
	db.Db.Close()
}

func (db *PsqlTrntDb) Exists(ih metainfo.Hash) (ret bool) {
	var err error
	row := db.Db.QueryRow(context.Background(), `select true from torrent where infohash=$1;`, ih.HexString())
	err = row.Scan(&ret)
	if err != nil {
		return false
	}
	return
}

func (db *PsqlTrntDb) HasStarted(ih string) (ret bool) {
	row := db.Db.QueryRow(context.Background(), `select started from torrent where infohash=$1;`, ih)
	err := row.Scan(&ret)
	if err != nil {
		return false
	}
	return
}

func (db *PsqlTrntDb) Add(ih metainfo.Hash, owner string) (err error) {
	_, err = db.Db.Exec(context.Background(), `insert into torrent (infohash,started,addedat,startedat,owner) values ($1,$2,$3,NULL,$4) on conflict (infohash) do nothing;`, ih.HexString(), false, time.Now(), owner)
	return
}

func (db *PsqlTrntDb) Delete(ih metainfo.Hash) (err error) {
	_, err = db.Db.Exec(context.Background(), `delete from torrent where infohash=$1;`, ih.HexString())
	return
}

func (db *PsqlTrntDb) Start(ih metainfo.Hash) (err error) {
	_, err = db.Db.Exec(context.Background(), `update torrent set started=$1,startedat=$2 where infohash=$3;`, true, time.Now(), ih.HexString())
	return
}

func (db *PsqlTrntDb) SetStarted(ih metainfo.Hash, inp bool) (err error) {
	if inp {
		_, err = db.Db.Exec(context.Background(), `update torrent set started=$1 where infohash=$2;`, true, ih.HexString())
	} else {
		_, err = db.Db.Exec(context.Background(), `update torrent set started=$1,startedat=NULL where infohash=$2;`, false, ih.HexString())
	}
	return
}

func (db *PsqlTrntDb) GetTorrent(ih metainfo.Hash) (*Torrent, error) {
	var trnt Torrent
	var infoh string
	var startedAt pgtype.Timestamptz
	row := db.Db.QueryRow(context.Background(), `select infohash,started,addedat,startedat,owner from torrent where infohash=$1;`, ih.HexString())
	err := row.Scan(&infoh, &trnt.Started, &trnt.AddedAt, &startedAt, &trnt.Owner)
	if err != nil {
		return nil, err
	}
	if startedAt.Valid {
		trnt.StartedAt = startedAt.Time
	}
	trnt.Infohash = ih
	return &trnt, nil
}

func (db *PsqlTrntDb) GetTorrents() (Trnts []*Torrent, err error) {
	Trnts = make([]*Torrent, 0)
	rows, err := db.Db.Query(context.Background(), `select infohash,started,addedat,startedat,owner from torrent;`)
	if err != nil {
		DbL.Println(err)
		return
	}
	defer rows.Close()

	for rows.Next() {
		var trnt Torrent
		var ih string
		var startedAt pgtype.Timestamptz
		err = rows.Scan(&ih, &trnt.Started, &trnt.AddedAt, &startedAt, &trnt.Owner)
		if err != nil {
			DbL.Println(err)
			return Trnts, err
		}
		if startedAt.Valid {
			trnt.StartedAt = startedAt.Time
		}

		trnt.Infohash, err = MetafromHex(ih)
		if err != nil {
			DbL.Println(err)

			return Trnts, err
		}
		Trnts = append(Trnts, &trnt)
	}

	return Trnts, rows.Err()
}
