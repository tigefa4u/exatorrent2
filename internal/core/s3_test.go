//go:build cgo
// +build cgo

package core

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/anacrolix/torrent/metainfo"

	"github.com/tigefa4u/exatorrent2/internal/db"
	"github.com/tigefa4u/exatorrent2/internal/s3"
)

func TestS3ConfigSecretHandling(t *testing.T) {
	oldDir := Dirconfig.ConfigDir
	Dirconfig.ConfigDir = t.TempDir()
	t.Cleanup(func() { Dirconfig.ConfigDir = oldDir })

	saved := s3.DefaultConfig()
	saved.Enabled = true
	saved.Bucket = "bucket"
	saved.AccessKeyID = "access"
	saved.SecretAccessKey = "top-secret"
	if err := saveS3ConfigRaw(saved); err != nil {
		t.Fatal(err)
	}

	view, err := SaveS3Config([]byte(`{"endpoint":"http://127.0.0.1:19000","secret_access_key":""}`))
	if err != nil {
		t.Fatal(err)
	}
	if view.SecretAccessKey != "" {
		t.Fatal("API view leaked secret")
	}
	if !view.SecretAccessKeySet {
		t.Fatal("view should report stored secret")
	}
	rawView, _ := json.Marshal(view)
	if strings.Contains(string(rawView), "top-secret") {
		t.Fatal("secret appeared in marshaled API view")
	}
	loaded, err := s3.LoadConfig(s3ConfigPath())
	if err != nil {
		t.Fatal(err)
	}
	if loaded.SecretAccessKey != "top-secret" {
		t.Fatal("secret was not preserved after partial update")
	}
	if loaded.Endpoint != "http://127.0.0.1:19000" {
		t.Fatalf("endpoint not updated: %q", loaded.Endpoint)
	}

	updated, err := decodeS3Config([]byte(`{"access_key_id":"","secret_access_key":""}`))
	if err != nil {
		t.Fatal(err)
	}
	if updated.AccessKeyID != "" || updated.SecretAccessKey != "" {
		t.Fatal("clearing access key should switch to the default credential chain")
	}
}

func TestS3RemoteModePersistence(t *testing.T) {
	d, err := db.NewSqliteS3Db(filepath.Join(t.TempDir(), "s3.db"))
	if err != nil {
		t.Fatal(err)
	}
	old := Engine.S3.DB
	Engine.S3.DB = d
	t.Cleanup(func() {
		Engine.S3.DB = old
		Engine.S3.mu.Lock()
		Engine.S3.remote = nil
		Engine.S3.mu.Unlock()
		d.Close()
	})
	ih := metainfo.Hash{7, 8, 9}
	if Engine.S3.IsRemote(ih) {
		t.Fatal("torrent should start local")
	}
	if err := Engine.S3.markRemote(ih); err != nil {
		t.Fatal(err)
	}
	if !Engine.S3.IsRemote(ih) {
		t.Fatal("torrent should be remote after mark")
	}
	ok, err := d.IsRemoteTorrent(ih.HexString())
	if err != nil || !ok {
		t.Fatalf("remote mode not persisted: ok=%v err=%v", ok, err)
	}
	if err := Engine.S3.unmarkRemote(ih); err != nil {
		t.Fatal(err)
	}
	if Engine.S3.IsRemote(ih) {
		t.Fatal("torrent should be local after unmark")
	}
	ok, err = d.IsRemoteTorrent(ih.HexString())
	if err != nil || ok {
		t.Fatalf("remote mode not removed from DB: ok=%v err=%v", ok, err)
	}
}

func TestRemoteAddValueAndPathHelpers(t *testing.T) {
	for _, v := range []string{"true", "s3", "remote", "pieces", "1"} {
		if !isRemoteAdd(v) {
			t.Fatalf("expected %q to mean remote", v)
		}
	}
	for _, v := range []string{"", "false", "local", "0"} {
		if isRemoteAdd(v) {
			t.Fatalf("expected %q to mean local", v)
		}
	}
	if rel, ok := normalizeRemoteRel("/folder/file.bin"); !ok || rel != "folder/file.bin" {
		t.Fatalf("normalizeRemoteRel = %q, %v", rel, ok)
	}
	if _, ok := normalizeRemoteRel("../escape"); ok {
		t.Fatal("traversal path accepted")
	}
}
