//go:build cgo
// +build cgo

package db

import (
	"sync"
	"time"

	"github.com/go-llsqlite/crawshaw"
	"github.com/go-llsqlite/crawshaw/sqlitex"

	"github.com/tigefa4u/exatorrent2/internal/s3"
)

type SqliteS3Db struct {
	mu sync.Mutex
	db *sqlite.Conn
}

func NewSqliteS3Db(path string) (*SqliteS3Db, error) {
	conn, err := sqlite.OpenConn(path, 0)
	if err != nil {
		return nil, err
	}
	script := `
create table if not exists s3_torrents (infohash text primary key);
create table if not exists s3_pieces (
  infohash text not null,
  pindex integer not null,
  objectkey text not null,
  objectsize integer not null,
  guardmode text not null,
  etag text not null default '',
  versionid text not null default '',
  sha256 text not null,
  updatedat text not null,
  primary key (infohash, pindex)
);
create table if not exists s3_archives (
  infohash text primary key,
  state text not null,
  message text not null default '',
  updatedat text not null
);
create table if not exists s3_archive_files (
  infohash text not null,
  filepath text not null,
  objectkey text not null,
  objectsize integer not null,
  guardmode text not null,
  etag text not null default '',
  versionid text not null default '',
  sha256 text not null,
  updatedat text not null,
  primary key (infohash, filepath)
);`
	if err := sqlitex.ExecScript(conn, script); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return &SqliteS3Db{db: conn}, nil
}

func (d *SqliteS3Db) Close() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.db != nil {
		_ = d.db.Close()
		d.db = nil
	}
}

func (d *SqliteS3Db) AddRemoteTorrent(infohash string) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `insert or ignore into s3_torrents (infohash) values (?);`, nil, infohash)
}

func (d *SqliteS3Db) RemoveRemoteTorrent(infohash string) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `delete from s3_torrents where infohash=?;`, nil, infohash)
}

func (d *SqliteS3Db) IsRemoteTorrent(infohash string) (bool, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	found := false
	err := sqlitex.Exec(d.db, `select 1 from s3_torrents where infohash=? limit 1;`, func(stmt *sqlite.Stmt) error {
		found = true
		return nil
	}, infohash)
	return found, err
}

func (d *SqliteS3Db) ListRemoteTorrents() ([]string, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	var result []string
	err := sqlitex.Exec(d.db, `select infohash from s3_torrents order by infohash;`, func(stmt *sqlite.Stmt) error {
		result = append(result, stmt.ColumnText(0))
		return nil
	})
	return result, err
}

func (d *SqliteS3Db) PutPiece(rec s3.PieceRecord) error {
	if rec.UpdatedAt.IsZero() {
		rec.UpdatedAt = time.Now().UTC()
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `
insert into s3_pieces (infohash,pindex,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat)
values (?,?,?,?,?,?,?,?,?)
on conflict (infohash,pindex) do update set
  objectkey=excluded.objectkey,
  objectsize=excluded.objectsize,
  guardmode=excluded.guardmode,
  etag=excluded.etag,
  versionid=excluded.versionid,
  sha256=excluded.sha256,
  updatedat=excluded.updatedat;`, nil,
		rec.InfoHash, rec.Index, rec.Key, rec.Size, string(rec.Guard),
		rec.ETag, rec.VersionID, rec.SHA256, rec.UpdatedAt.UTC().Format(time.RFC3339Nano))
}

func (d *SqliteS3Db) GetPiece(infohash string, index int) (*s3.PieceRecord, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	var rec *s3.PieceRecord
	err := sqlitex.Exec(d.db, `
select infohash,pindex,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat
from s3_pieces where infohash=? and pindex=?;`, func(stmt *sqlite.Stmt) error {
		updated, _ := time.Parse(time.RFC3339Nano, stmt.ColumnText(8))
		r := s3.PieceRecord{
			InfoHash:  stmt.ColumnText(0),
			Index:     stmt.ColumnInt(1),
			Key:       stmt.ColumnText(2),
			Size:      stmt.ColumnInt64(3),
			Guard:     s3.GuardMode(stmt.ColumnText(4)),
			ETag:      stmt.ColumnText(5),
			VersionID: stmt.ColumnText(6),
			SHA256:    stmt.ColumnText(7),
			UpdatedAt: updated,
		}
		rec = &r
		return nil
	}, infohash, index)
	return rec, err
}

func (d *SqliteS3Db) ListPieces(infohash string) ([]s3.PieceRecord, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	var result []s3.PieceRecord
	err := sqlitex.Exec(d.db, `
select infohash,pindex,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat
from s3_pieces where infohash=? order by pindex;`, func(stmt *sqlite.Stmt) error {
		updated, _ := time.Parse(time.RFC3339Nano, stmt.ColumnText(8))
		result = append(result, s3.PieceRecord{
			InfoHash:  stmt.ColumnText(0),
			Index:     stmt.ColumnInt(1),
			Key:       stmt.ColumnText(2),
			Size:      stmt.ColumnInt64(3),
			Guard:     s3.GuardMode(stmt.ColumnText(4)),
			ETag:      stmt.ColumnText(5),
			VersionID: stmt.ColumnText(6),
			SHA256:    stmt.ColumnText(7),
			UpdatedAt: updated,
		})
		return nil
	}, infohash)
	return result, err
}

func (d *SqliteS3Db) DeletePiece(infohash string, index int) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `delete from s3_pieces where infohash=? and pindex=?;`, nil, infohash, index)
}

func (d *SqliteS3Db) DeletePieces(infohash string) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `delete from s3_pieces where infohash=?;`, nil, infohash)
}

func (d *SqliteS3Db) SetArchiveStatus(st s3.ArchiveStatus) error {
	if st.UpdatedAt.IsZero() {
		st.UpdatedAt = time.Now().UTC()
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `
insert into s3_archives (infohash,state,message,updatedat) values (?,?,?,?)
on conflict (infohash) do update set
  state=excluded.state,
  message=excluded.message,
  updatedat=excluded.updatedat;`, nil,
		st.InfoHash, st.State, st.Message, st.UpdatedAt.UTC().Format(time.RFC3339Nano))
}

func (d *SqliteS3Db) GetArchiveStatus(infohash string) (*s3.ArchiveStatus, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	var st *s3.ArchiveStatus
	err := sqlitex.Exec(d.db, `
select infohash,state,message,updatedat from s3_archives where infohash=?;`, func(row *sqlite.Stmt) error {
		updated, _ := time.Parse(time.RFC3339Nano, row.ColumnText(3))
		v := s3.ArchiveStatus{
			InfoHash:  row.ColumnText(0),
			State:     row.ColumnText(1),
			Message:   row.ColumnText(2),
			UpdatedAt: updated,
		}
		st = &v
		return nil
	}, infohash)
	return st, err
}

func (d *SqliteS3Db) DeleteArchiveStatus(infohash string) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `delete from s3_archives where infohash=?;`, nil, infohash)
}

func (d *SqliteS3Db) PutArchiveFile(rec s3.ArchiveFileRecord) error {
	if rec.UpdatedAt.IsZero() {
		rec.UpdatedAt = time.Now().UTC()
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `
insert into s3_archive_files (infohash,filepath,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat)
values (?,?,?,?,?,?,?,?,?)
on conflict (infohash,filepath) do update set
  objectkey=excluded.objectkey,
  objectsize=excluded.objectsize,
  guardmode=excluded.guardmode,
  etag=excluded.etag,
  versionid=excluded.versionid,
  sha256=excluded.sha256,
  updatedat=excluded.updatedat;`, nil,
		rec.InfoHash, rec.FilePath, rec.Key, rec.Size, string(rec.Guard),
		rec.ETag, rec.VersionID, rec.SHA256, rec.UpdatedAt.UTC().Format(time.RFC3339Nano))
}

func (d *SqliteS3Db) ListArchiveFiles(infohash string) ([]s3.ArchiveFileRecord, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	var result []s3.ArchiveFileRecord
	err := sqlitex.Exec(d.db, `
select infohash,filepath,objectkey,objectsize,guardmode,etag,versionid,sha256,updatedat
from s3_archive_files where infohash=? order by filepath;`, func(row *sqlite.Stmt) error {
		updated, _ := time.Parse(time.RFC3339Nano, row.ColumnText(8))
		result = append(result, s3.ArchiveFileRecord{
			InfoHash:  row.ColumnText(0),
			FilePath:  row.ColumnText(1),
			Key:       row.ColumnText(2),
			Size:      row.ColumnInt64(3),
			Guard:     s3.GuardMode(row.ColumnText(4)),
			ETag:      row.ColumnText(5),
			VersionID: row.ColumnText(6),
			SHA256:    row.ColumnText(7),
			UpdatedAt: updated,
		})
		return nil
	}, infohash)
	return result, err
}

func (d *SqliteS3Db) DeleteArchiveFile(infohash, filepath string) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `delete from s3_archive_files where infohash=? and filepath=?;`, nil, infohash, filepath)
}

func (d *SqliteS3Db) DeleteArchiveFiles(infohash string) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	return sqlitex.Exec(d.db, `delete from s3_archive_files where infohash=?;`, nil, infohash)
}
