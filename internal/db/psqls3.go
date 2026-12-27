package db

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tigefa4u/exatorrent2/internal/s3"
)

type PsqlS3Db struct {
	db *pgxpool.Pool
}

func NewPsqlS3Db(databaseurl string) (*PsqlS3Db, error) {
	db, err := openPsqlPool(databaseurl)
	if err != nil {
		return nil, err
	}
	script := `
create table if not exists s3_torrents (infohash text primary key);
create table if not exists s3_pieces (
  infohash text not null,
  pindex integer not null,
  objectkey text not null,
  objectsize bigint not null,
  guardmode text not null,
  etag text not null default '',
  versionid text not null default '',
  sha256 text not null,
  updatedat timestamptz not null,
  primary key (infohash, pindex)
);
create table if not exists s3_archives (
  infohash text primary key,
  state text not null,
  message text not null default '',
  updatedat timestamptz not null
);
create table if not exists s3_archive_files (
  infohash text not null,
  filepath text not null,
  objectkey text not null,
  objectsize bigint not null,
  guardmode text not null,
  etag text not null default '',
  versionid text not null default '',
  sha256 text not null,
  updatedat timestamptz not null,
  primary key (infohash, filepath)
);`
	if _, err := db.Exec(context.Background(), script); err != nil {
		db.Close()
		return nil, err
	}
	return &PsqlS3Db{db: db}, nil
}

func (d *PsqlS3Db) Close() {
	if d.db != nil {
		d.db.Close()
	}
}

func (d *PsqlS3Db) AddRemoteTorrent(infohash string) error {
	_, err := d.db.Exec(context.Background(), `insert into s3_torrents (infohash) values ($1) on conflict (infohash) do nothing;`, infohash)
	return err
}

func (d *PsqlS3Db) RemoveRemoteTorrent(infohash string) error {
	_, err := d.db.Exec(context.Background(), `delete from s3_torrents where infohash=$1;`, infohash)
	return err
}

func (d *PsqlS3Db) IsRemoteTorrent(infohash string) (bool, error) {
	var found bool
	err := d.db.QueryRow(context.Background(), `select true from s3_torrents where infohash=$1;`, infohash).Scan(&found)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return found, err
}

func (d *PsqlS3Db) ListRemoteTorrents() ([]string, error) {
	rows, err := d.db.Query(context.Background(), `select infohash from s3_torrents order by infohash;`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []string
	for rows.Next() {
		var ih string
		if err := rows.Scan(&ih); err != nil {
			return nil, err
		}
		result = append(result, ih)
	}
	return result, rows.Err()
}

func (d *PsqlS3Db) PutPiece(rec s3.PieceRecord) error {
	if rec.UpdatedAt.IsZero() {
		rec.UpdatedAt = time.Now().UTC()
	}
	_, err := d.db.Exec(context.Background(), `
insert into s3_pieces (infohash,pindex,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat)
values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
on conflict (infohash,pindex) do update set
  objectkey=excluded.objectkey,
  objectsize=excluded.objectsize,
  guardmode=excluded.guardmode,
  etag=excluded.etag,
  versionid=excluded.versionid,
  sha256=excluded.sha256,
  updatedat=excluded.updatedat;`,
		rec.InfoHash, rec.Index, rec.Key, rec.Size, string(rec.Guard), rec.ETag, rec.VersionID, rec.SHA256, rec.UpdatedAt)
	return err
}

func (d *PsqlS3Db) GetPiece(infohash string, index int) (*s3.PieceRecord, error) {
	var rec s3.PieceRecord
	var guard string
	err := d.db.QueryRow(context.Background(), `
select infohash,pindex,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat
from s3_pieces where infohash=$1 and pindex=$2;`, infohash, index).Scan(
		&rec.InfoHash, &rec.Index, &rec.Key, &rec.Size, &guard, &rec.ETag, &rec.VersionID, &rec.SHA256, &rec.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	rec.Guard = s3.GuardMode(guard)
	return &rec, nil
}

func (d *PsqlS3Db) ListPieces(infohash string) ([]s3.PieceRecord, error) {
	rows, err := d.db.Query(context.Background(), `
select infohash,pindex,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat
from s3_pieces where infohash=$1 order by pindex;`, infohash)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []s3.PieceRecord
	for rows.Next() {
		var rec s3.PieceRecord
		var guard string
		if err := rows.Scan(&rec.InfoHash, &rec.Index, &rec.Key, &rec.Size, &guard, &rec.ETag, &rec.VersionID, &rec.SHA256, &rec.UpdatedAt); err != nil {
			return nil, err
		}
		rec.Guard = s3.GuardMode(guard)
		result = append(result, rec)
	}
	return result, rows.Err()
}

func (d *PsqlS3Db) DeletePiece(infohash string, index int) error {
	_, err := d.db.Exec(context.Background(), `delete from s3_pieces where infohash=$1 and pindex=$2;`, infohash, index)
	return err
}

func (d *PsqlS3Db) DeletePieces(infohash string) error {
	_, err := d.db.Exec(context.Background(), `delete from s3_pieces where infohash=$1;`, infohash)
	return err
}

func (d *PsqlS3Db) SetArchiveStatus(st s3.ArchiveStatus) error {
	if st.UpdatedAt.IsZero() {
		st.UpdatedAt = time.Now().UTC()
	}
	_, err := d.db.Exec(context.Background(), `
insert into s3_archives (infohash,state,message,updatedat) values ($1,$2,$3,$4)
on conflict (infohash) do update set
  state=excluded.state,
  message=excluded.message,
  updatedat=excluded.updatedat;`, st.InfoHash, st.State, st.Message, st.UpdatedAt)
	return err
}

func (d *PsqlS3Db) GetArchiveStatus(infohash string) (*s3.ArchiveStatus, error) {
	var st s3.ArchiveStatus
	err := d.db.QueryRow(context.Background(), `
select infohash,state,message,updatedat from s3_archives where infohash=$1;`, infohash).Scan(
		&st.InfoHash, &st.State, &st.Message, &st.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &st, nil
}

func (d *PsqlS3Db) DeleteArchiveStatus(infohash string) error {
	_, err := d.db.Exec(context.Background(), `delete from s3_archives where infohash=$1;`, infohash)
	return err
}

func (d *PsqlS3Db) PutArchiveFile(rec s3.ArchiveFileRecord) error {
	if rec.UpdatedAt.IsZero() {
		rec.UpdatedAt = time.Now().UTC()
	}
	_, err := d.db.Exec(context.Background(), `
insert into s3_archive_files (infohash,filepath,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat)
values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
on conflict (infohash,filepath) do update set
  objectkey=excluded.objectkey,
  objectsize=excluded.objectsize,
  guardmode=excluded.guardmode,
  etag=excluded.etag,
  versionid=excluded.versionid,
  sha256=excluded.sha256,
  updatedat=excluded.updatedat;`,
		rec.InfoHash, rec.FilePath, rec.Key, rec.Size, string(rec.Guard), rec.ETag, rec.VersionID, rec.SHA256, rec.UpdatedAt)
	return err
}

func (d *PsqlS3Db) ListArchiveFiles(infohash string) ([]s3.ArchiveFileRecord, error) {
	rows, err := d.db.Query(context.Background(), `
select infohash,filepath,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat
from s3_archive_files where infohash=$1 order by filepath;`, infohash)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []s3.ArchiveFileRecord
	for rows.Next() {
		var rec s3.ArchiveFileRecord
		var guard string
		if err := rows.Scan(&rec.InfoHash, &rec.FilePath, &rec.Key, &rec.Size, &guard, &rec.ETag, &rec.VersionID, &rec.SHA256, &rec.UpdatedAt); err != nil {
			return nil, err
		}
		rec.Guard = s3.GuardMode(guard)
		result = append(result, rec)
	}
	return result, rows.Err()
}

func (d *PsqlS3Db) DeleteArchiveFile(infohash, filepath string) error {
	_, err := d.db.Exec(context.Background(), `delete from s3_archive_files where infohash=$1 and filepath=$2;`, infohash, filepath)
	return err
}

func (d *PsqlS3Db) DeleteArchiveFiles(infohash string) error {
	_, err := d.db.Exec(context.Background(), `delete from s3_archive_files where infohash=$1;`, infohash)
	return err
}
