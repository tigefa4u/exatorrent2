package s3_test

import (
	"bytes"
	"context"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"

	"github.com/tigefa4u/exatorrent2/internal/s3"
)

type memCatalog struct {
	mu      sync.Mutex
	pieces  map[metainfo.Hash]map[int]s3.PieceRecord
	remotes map[metainfo.Hash]bool
}

func newMemCatalog() *memCatalog {
	return &memCatalog{
		pieces:  make(map[metainfo.Hash]map[int]s3.PieceRecord),
		remotes: make(map[metainfo.Hash]bool),
	}
}

func (c *memCatalog) PutPiece(rec s3.PieceRecord) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	ih := metainfo.NewHashFromHex(rec.InfoHash)
	if c.pieces[ih] == nil {
		c.pieces[ih] = make(map[int]s3.PieceRecord)
	}
	c.pieces[ih][rec.Index] = rec
	return nil
}

func (c *memCatalog) GetPiece(infohash string, index int) (*s3.PieceRecord, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	ih := metainfo.NewHashFromHex(infohash)
	rec, ok := c.pieces[ih][index]
	if !ok {
		return nil, nil
	}
	copy := rec
	return &copy, nil
}

func (c *memCatalog) ListPieces(infohash string) ([]s3.PieceRecord, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	ih := metainfo.NewHashFromHex(infohash)
	result := make([]s3.PieceRecord, 0, len(c.pieces[ih]))
	for _, rec := range c.pieces[ih] {
		result = append(result, rec)
	}
	return result, nil
}

func (c *memCatalog) DeletePiece(infohash string, index int) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	ih := metainfo.NewHashFromHex(infohash)
	delete(c.pieces[ih], index)
	return nil
}

func (c *memCatalog) DeletePieces(infohash string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	ih := metainfo.NewHashFromHex(infohash)
	delete(c.pieces, ih)
	return nil
}

func (c *memCatalog) AddRemoteTorrent(infohash string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.remotes[metainfo.NewHashFromHex(infohash)] = true
	return nil
}

func (c *memCatalog) RemoveRemoteTorrent(infohash string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.remotes, metainfo.NewHashFromHex(infohash))
	return nil
}

func (c *memCatalog) IsRemoteTorrent(infohash string) (bool, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.remotes[metainfo.NewHashFromHex(infohash)], nil
}

func (c *memCatalog) ListRemoteTorrents() ([]string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	var result []string
	for ih := range c.remotes {
		result = append(result, ih.HexString())
	}
	return result, nil
}

func testConfig(t *testing.T) s3.Config {
	t.Helper()
	endpoint := os.Getenv("EXA_S3_TEST_ENDPOINT")
	if endpoint == "" {
		t.Skip("EXA_S3_TEST_ENDPOINT is not set")
	}
	cfg := s3.DefaultConfig()
	cfg.Enabled = true
	cfg.Endpoint = endpoint
	cfg.Bucket = os.Getenv("EXA_S3_TEST_BUCKET")
	if cfg.Bucket == "" {
		cfg.Bucket = "exa-test"
	}
	cfg.Region = os.Getenv("EXA_S3_TEST_REGION")
	if cfg.Region == "" {
		cfg.Region = "us-east-1"
	}
	cfg.PathStyle = true
	cfg.AccessKeyID = os.Getenv("EXA_S3_TEST_ACCESS_KEY")
	cfg.SecretAccessKey = os.Getenv("EXA_S3_TEST_SECRET_KEY")
	cfg.Guard = s3.GuardStableEtag
	cfg.AssemblyBytes = 4 << 20
	cfg.ReadCacheBytes = 1 << 20
	cfg.ReadWindow = 2
	cfg.GetWorkers = 2
	cfg.PutWorkers = 2
	cfg.Normalize()
	return cfg
}

func TestBackendIntegration(t *testing.T) {
	cfg := testConfig(t)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	backend, err := s3.NewBackend(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if err := backend.Test(ctx); err != nil {
		t.Fatal(err)
	}

	seed := sha1.Sum([]byte("exatorrent-s3-integration-" + time.Now().String()))
	ih := metainfo.Hash(seed)
	defer func() {
		_, _ = backend.DeleteKeys(context.Background(), backend.PiecePrefix(ih.HexString()))
	}()

	data := make([]byte, 100000)
	for i := range data {
		data[i] = byte(i*31 + 7)
	}
	info := &metainfo.Info{
		Name:        "integration.bin",
		Length:      int64(len(data)),
		PieceLength: 16384,
		Pieces:      make([]byte, 20*((len(data)+16383)/16384)),
	}
	catalog := newMemCatalog()
	ps, err := s3.NewPieceStorage(backend, catalog)
	if err != nil {
		t.Fatal(err)
	}
	ti, err := ps.OpenTorrent(ctx, info, ih)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < info.NumPieces(); i++ {
		piece := info.Piece(i)
		start := int64(i) * info.PieceLength
		end := start + piece.Length()
		p := ti.Piece(piece)
		n, err := p.WriteAt(data[start:end], 0)
		if err != nil {
			t.Fatalf("piece %d write: %v", i, err)
		}
		if int64(n) != piece.Length() {
			t.Fatalf("piece %d wrote %d, expected %d", i, n, piece.Length())
		}
		if err := p.MarkComplete(); err != nil {
			t.Fatalf("piece %d mark complete: %v", i, err)
		}
		if c := p.Completion(); !c.Ok || !c.Complete {
			t.Fatalf("piece %d completion = %+v", i, c)
		}
	}
	if err := ti.Close(); err != nil {
		t.Fatal(err)
	}

	// Reopen through the catalog, forcing reads to come from S3.
	ps2, err := s3.NewPieceStorage(backend, catalog)
	if err != nil {
		t.Fatal(err)
	}
	ti2, err := ps2.OpenTorrent(ctx, info, ih)
	if err != nil {
		t.Fatal(err)
	}
	defer ti2.Close()
	for i := 0; i < info.NumPieces(); i++ {
		piece := info.Piece(i)
		start := int64(i) * info.PieceLength
		end := start + piece.Length()
		got := make([]byte, piece.Length())
		n, err := ti2.Piece(piece).ReadAt(got, 0)
		if err != nil && n != len(got) {
			t.Fatalf("piece %d remote read: n=%d err=%v", i, n, err)
		}
		if !bytes.Equal(got, data[start:end]) {
			t.Fatalf("piece %d remote data mismatch", i)
		}
	}
}

func TestTorrentClientRemotePieces(t *testing.T) {
	cfg := testConfig(t)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	backend, err := s3.NewBackend(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if err := backend.Test(ctx); err != nil {
		t.Fatal(err)
	}

	seedDir := t.TempDir()
	seedFile := filepath.Join(seedDir, "payload.bin")
	data := make([]byte, 200000)
	for i := range data {
		data[i] = byte(i*17 + 3)
	}
	if err := os.WriteFile(seedFile, data, 0644); err != nil {
		t.Fatal(err)
	}
	info := &metainfo.Info{PieceLength: 16384}
	if err := info.BuildFromFilePath(seedFile); err != nil {
		t.Fatal(err)
	}
	mi := &metainfo.MetaInfo{}
	mi.InfoBytes, err = bencode.Marshal(info)
	if err != nil {
		t.Fatal(err)
	}
	ih := mi.HashInfoBytes()
	defer func() {
		_, _ = backend.DeleteKeys(context.Background(), backend.PiecePrefix(ih.HexString()))
	}()

	seedCfg := torrent.NewDefaultClientConfig()
	seedCfg.Seed = true
	seedCfg.NoDHT = true
	seedCfg.DisableTrackers = true
	seedCfg.NoDefaultPortForwarding = true
	seedCfg.ListenPort = 0
	seedCfg.DisableIPv6 = true
	seedCfg.DefaultStorage = storage.NewFile(seedDir)
	seeder, err := torrent.NewClient(seedCfg)
	if err != nil {
		t.Fatal(err)
	}
	defer seeder.Close()
	seedTT, _, err := seeder.AddTorrentSpec(torrent.TorrentSpecFromMetaInfo(mi))
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-seedTT.GotInfo():
	case <-time.After(15 * time.Second):
		t.Fatal("seeder did not load info")
	}
	select {
	case <-seedTT.Complete().On():
	case <-time.After(15 * time.Second):
		t.Fatal("seeder did not become complete")
	}

	catalog := newMemCatalog()
	ps, err := s3.NewPieceStorage(backend, catalog)
	if err != nil {
		t.Fatal(err)
	}
	leechDir := t.TempDir()
	router := &s3.Router{
		Local:    storage.NewFile(leechDir),
		Remote:   ps,
		IsRemote: func(h metainfo.Hash) bool { return h == ih },
	}
	defer router.Close()
	leechCfg := torrent.NewDefaultClientConfig()
	leechCfg.NoDHT = true
	leechCfg.DisableTrackers = true
	leechCfg.NoDefaultPortForwarding = true
	leechCfg.ListenPort = 0
	leechCfg.DisableIPv6 = true
	leechCfg.DefaultStorage = router
	leecher, err := torrent.NewClient(leechCfg)
	if err != nil {
		t.Fatal(err)
	}
	defer leecher.Close()
	tt, _, err := leecher.AddTorrentSpec(torrent.TorrentSpecFromMetaInfo(mi))
	if err != nil {
		t.Fatal(err)
	}
	tt.DownloadAll()
	tt.AddPeers([]torrent.PeerInfo{{Addr: &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: seeder.LocalPort()}}})
	select {
	case <-tt.Complete().On():
	case <-time.After(60 * time.Second):
		t.Fatalf("remote leecher did not complete: have=%d want=%d", tt.BytesCompleted(), tt.Length())
	}
	records, err := catalog.ListPieces(ih.HexString())
	if err != nil {
		t.Fatal(err)
	}
	if len(records) != info.NumPieces() {
		t.Fatalf("catalog has %d pieces, want %d", len(records), info.NumPieces())
	}
	for _, rec := range records {
		if rec.Key == "" || rec.ETag == "" {
			t.Fatalf("catalog record missing guard: %+v", rec)
		}
	}
	files := tt.Files()
	if len(files) != 1 {
		t.Fatalf("expected one file, got %d", len(files))
	}
	reader := files[0].NewReader()
	got, err := io.ReadAll(reader)
	_ = reader.Close()
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, data) {
		t.Fatal("data read back from remote leecher did not match")
	}
}

func TestArchiveUploadIntegration(t *testing.T) {
	cfg := testConfig(t)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	backend, err := s3.NewBackend(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if err := backend.Test(ctx); err != nil {
		t.Fatal(err)
	}
	seed := sha1.Sum([]byte("exatorrent-s3-archive-" + time.Now().String()))
	ih := metainfo.Hash(seed)
	key := backend.ArchiveKey(ih.HexString(), "folder/archive.bin")
	defer func() {
		_, _ = backend.DeleteKeys(context.Background(), backend.ArchivePrefix(ih.HexString()))
	}()
	data := make([]byte, 64000)
	for i := range data {
		data[i] = byte(i*11 + 5)
	}
	obj, err := backend.PutArchiveFile(ctx, key, bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(data)
	if obj.SHA256 != hex.EncodeToString(sum[:]) {
		t.Fatalf("archive sha256 mismatch: got %s", obj.SHA256)
	}
	if obj.Key != key || obj.Size != int64(len(data)) {
		t.Fatalf("unexpected archive object: %+v", obj)
	}
	if obj.Guard == s3.GuardStableEtag && obj.ETag == "" {
		t.Fatal("stable ETag guard is empty")
	}
	got, err := backend.GetPieceRange(ctx, s3.PieceRecord{
		InfoHash:  ih.HexString(),
		Key:       obj.Key,
		Size:      obj.Size,
		Guard:     obj.Guard,
		ETag:      obj.ETag,
		VersionID: obj.VersionID,
	}, 0, int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, data) {
		t.Fatal("archive read-back mismatch")
	}
}
