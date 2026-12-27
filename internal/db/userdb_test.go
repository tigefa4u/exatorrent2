//go:build cgo

package db

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/go-llsqlite/crawshaw"
	"github.com/go-llsqlite/crawshaw/sqlitex"
)

func TestSqliteUserTokenExpiry(t *testing.T) {
	dir := t.TempDir()
	udb := &Sqlite3UserDb{}
	udb.Open(filepath.Join(dir, "user.db"))
	defer udb.Close()

	if err := udb.Add("aliceuser", "password123", 0); err != nil {
		t.Fatal(err)
	}
	users, err := udb.GetUsers()
	if err != nil {
		t.Fatal(err)
	}
	if len(users) != 1 {
		t.Fatalf("users = %d, want 1", len(users))
	}
	if _, _, err := udb.ValidateToken(users[0].Token); err == nil {
		t.Fatal("initial admin-created token should be expired")
	}

	const token = "valid-session-token"
	if err := udb.SetToken("aliceuser", token, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	user, usertype, err := udb.ValidateToken(token)
	if err != nil {
		t.Fatal(err)
	}
	if user != "aliceuser" || usertype != 0 {
		t.Fatalf("ValidateToken = (%q, %d), want (aliceuser, 0)", user, usertype)
	}

	if err := udb.SetToken("aliceuser", "expired-token", time.Now().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := udb.ValidateToken("expired-token"); err == nil {
		t.Fatal("expired token accepted")
	}
	if _, _, err := udb.ValidateToken(token); err == nil {
		t.Fatal("rotated token still accepted")
	}
}

func TestSqliteUserTokenExpiryMigration(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "user.db")
	conn, err := sqlite.OpenConn(path, 0)
	if err != nil {
		t.Fatal(err)
	}
	err = sqlitex.ExecScript(conn, `create table userdb (username text unique,password text,token text unique,usertype integer,createdat text);`)
	if err == nil {
		err = sqlitex.Exec(conn, `insert into userdb (username,password,token,usertype,createdat) values (?,?,?,?,?);`, nil, "aliceuser", "hash", "old-token", 0, time.Now().UTC().Format(time.RFC3339))
	}
	if err == nil {
		err = conn.Close()
	}
	if err != nil {
		t.Fatal(err)
	}

	udb := &Sqlite3UserDb{}
	udb.Open(path)
	defer udb.Close()
	if _, _, err := udb.ValidateToken("old-token"); err == nil {
		t.Fatal("legacy token without expiry accepted")
	}
	if err := udb.SetToken("aliceuser", "new-token", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := udb.ValidateToken("new-token"); err != nil {
		t.Fatal(err)
	}
}
