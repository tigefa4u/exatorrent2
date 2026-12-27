//go:build cgo
// +build cgo

package db

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/tigefa4u/exatorrent2/internal/s3"
)

func TestSqliteS3Catalog(t *testing.T) {
	d, err := NewSqliteS3Db(filepath.Join(t.TempDir(), "s3.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()

	const ih = "0123456789abcdef0123456789abcdef01234567"
	if ok, err := d.IsRemoteTorrent(ih); err != nil || ok {
		t.Fatalf("initially remote: ok=%v err=%v", ok, err)
	}
	if err := d.AddRemoteTorrent(ih); err != nil {
		t.Fatal(err)
	}
	if err := d.AddRemoteTorrent(ih); err != nil {
		t.Fatal(err)
	}
	if ok, err := d.IsRemoteTorrent(ih); err != nil || !ok {
		t.Fatalf("remote after add: ok=%v err=%v", ok, err)
	}
	list, err := d.ListRemoteTorrents()
	if err != nil || len(list) != 1 || list[0] != ih {
		t.Fatalf("remote list = %v, err=%v", list, err)
	}
	if err := d.RemoveRemoteTorrent(ih); err != nil {
		t.Fatal(err)
	}
	if ok, _ := d.IsRemoteTorrent(ih); ok {
		t.Fatal("remote mode not removed")
	}

	rec := s3.PieceRecord{
		InfoHash:  ih,
		Index:     3,
		Key:       "exa/pieces/" + ih + "/0000000003",
		Size:      16384,
		Guard:     s3.GuardStableEtag,
		ETag:      `"etag"`,
		SHA256:    "abc",
		UpdatedAt: time.Now().UTC(),
	}
	if err := d.PutPiece(rec); err != nil {
		t.Fatal(err)
	}
	got, err := d.GetPiece(ih, 3)
	if err != nil || got == nil {
		t.Fatalf("get piece: %v, %v", got, err)
	}
	if got.Key != rec.Key || got.ETag != rec.ETag || got.Guard != rec.Guard || got.Size != rec.Size {
		t.Fatalf("piece mismatch: %+v", got)
	}
	if missing, err := d.GetPiece(ih, 4); err != nil || missing != nil {
		t.Fatalf("missing piece = %+v, err=%v", missing, err)
	}
	pieces, err := d.ListPieces(ih)
	if err != nil || len(pieces) != 1 || pieces[0].Index != 3 {
		t.Fatalf("pieces = %+v, err=%v", pieces, err)
	}
	if err := d.DeletePiece(ih, 3); err != nil {
		t.Fatal(err)
	}
	if got, _ := d.GetPiece(ih, 3); got != nil {
		t.Fatal("piece not deleted")
	}
	if err := d.PutPiece(rec); err != nil {
		t.Fatal(err)
	}
	if err := d.DeletePieces(ih); err != nil {
		t.Fatal(err)
	}
	if pieces, _ := d.ListPieces(ih); len(pieces) != 0 {
		t.Fatal("pieces not cleared")
	}

	status := s3.ArchiveStatus{
		InfoHash:  ih,
		State:     s3.ArchiveUploading,
		Message:   "uploading",
		UpdatedAt: time.Now().UTC(),
	}
	if err := d.SetArchiveStatus(status); err != nil {
		t.Fatal(err)
	}
	gotStatus, err := d.GetArchiveStatus(ih)
	if err != nil || gotStatus == nil || gotStatus.State != s3.ArchiveUploading {
		t.Fatalf("archive status = %+v, err=%v", gotStatus, err)
	}
	af := s3.ArchiveFileRecord{
		InfoHash:  ih,
		FilePath:  "folder/file.bin",
		Key:       "exa/archives/" + ih + "/folder/file.bin",
		Size:      100000,
		Guard:     s3.GuardStableEtag,
		ETag:      `"archive-etag"`,
		SHA256:    "def",
		UpdatedAt: time.Now().UTC(),
	}
	if err := d.PutArchiveFile(af); err != nil {
		t.Fatal(err)
	}
	files, err := d.ListArchiveFiles(ih)
	if err != nil || len(files) != 1 || files[0].FilePath != af.FilePath || files[0].ETag != af.ETag {
		t.Fatalf("archive files = %+v, err=%v", files, err)
	}
	if err := d.DeleteArchiveFile(ih, af.FilePath); err != nil {
		t.Fatal(err)
	}
	if err := d.PutArchiveFile(af); err != nil {
		t.Fatal(err)
	}
	if err := d.DeleteArchiveFiles(ih); err != nil {
		t.Fatal(err)
	}
	if files, _ := d.ListArchiveFiles(ih); len(files) != 0 {
		t.Fatal("archive files not cleared")
	}
	if err := d.DeleteArchiveStatus(ih); err != nil {
		t.Fatal(err)
	}
	if st, _ := d.GetArchiveStatus(ih); st != nil {
		t.Fatal("archive status not deleted")
	}
}
