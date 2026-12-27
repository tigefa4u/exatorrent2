package s3

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	nethttp "net/http"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/anacrolix/torrent/metainfo"
	"github.com/aws/aws-sdk-go-v2/aws"
	awss3 "github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	smithyhttp "github.com/aws/smithy-go/transport/http"
)

type unitObject struct {
	data    []byte
	etag    string
	version string
}

type unitAPI struct {
	mu         sync.Mutex
	objects    map[string]unitObject
	versioning bool
	seq        int
	puts       int
}

func newUnitAPI() *unitAPI {
	return &unitAPI{objects: make(map[string]unitObject)}
}

func (u *unitAPI) PutObject(_ context.Context, in *awss3.PutObjectInput, _ ...func(*awss3.Options)) (*awss3.PutObjectOutput, error) {
	data, err := io.ReadAll(in.Body)
	if err != nil {
		return nil, err
	}
	sum := md5.Sum(data)
	etag := `"` + hex.EncodeToString(sum[:]) + `"`
	u.mu.Lock()
	defer u.mu.Unlock()
	u.puts++
	obj := unitObject{data: data, etag: etag}
	if u.versioning {
		u.seq++
		obj.version = fmt.Sprintf("v%d", u.seq)
	}
	u.objects[aws.ToString(in.Key)] = obj
	out := &awss3.PutObjectOutput{ETag: aws.String(etag)}
	if obj.version != "" {
		out.VersionId = aws.String(obj.version)
	}
	return out, nil
}

func (u *unitAPI) GetObject(_ context.Context, in *awss3.GetObjectInput, _ ...func(*awss3.Options)) (*awss3.GetObjectOutput, error) {
	u.mu.Lock()
	obj, ok := u.objects[aws.ToString(in.Key)]
	u.mu.Unlock()
	if !ok {
		return nil, &smithyhttp.ResponseError{
			Response: &smithyhttp.Response{Response: &nethttp.Response{StatusCode: 404}},
			Err:      errors.New("NoSuchKey"),
		}
	}
	if in.IfMatch != nil && *in.IfMatch != obj.etag {
		return nil, &smithyhttp.ResponseError{
			Response: &smithyhttp.Response{Response: &nethttp.Response{StatusCode: 412}},
			Err:      errors.New("PreconditionFailed"),
		}
	}
	if in.VersionId != nil && *in.VersionId != obj.version {
		return nil, &smithyhttp.ResponseError{
			Response: &smithyhttp.Response{Response: &nethttp.Response{StatusCode: 404}},
			Err:      errors.New("NoSuchVersion"),
		}
	}
	data := obj.data
	if in.Range != nil {
		r := strings.TrimPrefix(*in.Range, "bytes=")
		parts := strings.Split(r, "-")
		if len(parts) != 2 {
			return nil, errors.New("bad range")
		}
		start, _ := strconv.Atoi(parts[0])
		end, _ := strconv.Atoi(parts[1])
		if start < 0 || end < start || end >= len(data) {
			return nil, &smithyhttp.ResponseError{
				Response: &smithyhttp.Response{Response: &nethttp.Response{StatusCode: 416}},
				Err:      errors.New("InvalidRange"),
			}
		}
		data = data[start : end+1]
	}
	return &awss3.GetObjectOutput{
		Body:          io.NopCloser(bytes.NewReader(data)),
		ContentLength: aws.Int64(int64(len(data))),
		ETag:          aws.String(obj.etag),
		VersionId:     optionalString(obj.version),
	}, nil
}

func optionalString(s string) *string {
	if s == "" {
		return nil
	}
	return aws.String(s)
}

func (u *unitAPI) DeleteObject(_ context.Context, in *awss3.DeleteObjectInput, _ ...func(*awss3.Options)) (*awss3.DeleteObjectOutput, error) {
	u.mu.Lock()
	delete(u.objects, aws.ToString(in.Key))
	u.mu.Unlock()
	return &awss3.DeleteObjectOutput{}, nil
}

func (u *unitAPI) HeadBucket(_ context.Context, _ *awss3.HeadBucketInput, _ ...func(*awss3.Options)) (*awss3.HeadBucketOutput, error) {
	return &awss3.HeadBucketOutput{}, nil
}

func (u *unitAPI) ListObjectsV2(_ context.Context, in *awss3.ListObjectsV2Input, _ ...func(*awss3.Options)) (*awss3.ListObjectsV2Output, error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	prefix := aws.ToString(in.Prefix)
	out := &awss3.ListObjectsV2Output{}
	for key := range u.objects {
		if strings.HasPrefix(key, prefix) {
			k := key
			out.Contents = append(out.Contents, types.Object{Key: &k})
		}
	}
	return out, nil
}

type unitCatalog struct {
	mu   sync.Mutex
	recs map[string]PieceRecord
}

func newUnitCatalog() *unitCatalog {
	return &unitCatalog{recs: make(map[string]PieceRecord)}
}

func unitPieceKey(ih string, index int) string {
	return fmt.Sprintf("%s/%d", ih, index)
}

func (c *unitCatalog) PutPiece(rec PieceRecord) error {
	c.mu.Lock()
	c.recs[unitPieceKey(rec.InfoHash, rec.Index)] = rec
	c.mu.Unlock()
	return nil
}

func (c *unitCatalog) GetPiece(ih string, index int) (*PieceRecord, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	rec, ok := c.recs[unitPieceKey(ih, index)]
	if !ok {
		return nil, nil
	}
	return &rec, nil
}

func (c *unitCatalog) ListPieces(ih string) ([]PieceRecord, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	var result []PieceRecord
	for k, rec := range c.recs {
		if strings.HasPrefix(k, ih+"/") {
			result = append(result, rec)
		}
	}
	return result, nil
}

func (c *unitCatalog) DeletePiece(ih string, index int) error {
	c.mu.Lock()
	delete(c.recs, unitPieceKey(ih, index))
	c.mu.Unlock()
	return nil
}

func (c *unitCatalog) DeletePieces(ih string) error {
	c.mu.Lock()
	for k := range c.recs {
		if strings.HasPrefix(k, ih+"/") {
			delete(c.recs, k)
		}
	}
	c.mu.Unlock()
	return nil
}

func unitConfig() Config {
	cfg := DefaultConfig()
	cfg.Enabled = true
	cfg.Bucket = "bucket"
	cfg.Endpoint = "http://127.0.0.1:1"
	cfg.AssemblyBytes = 4 << 20
	cfg.ReadCacheBytes = 1 << 20
	cfg.ReadWindow = 2
	cfg.GetWorkers = 2
	cfg.PutWorkers = 2
	cfg.Normalize()
	return cfg
}

func unitInfo(length int64) *metainfo.Info {
	pieceLength := int64(16384)
	n := int((length + pieceLength - 1) / pieceLength)
	return &metainfo.Info{
		Name:        "unit.bin",
		Length:      length,
		PieceLength: pieceLength,
		Pieces:      make([]byte, 20*n),
	}
}

func TestPieceStorageRoundTripWithFakeS3(t *testing.T) {
	api := newUnitAPI()
	cfg := unitConfig()
	backend := NewBackendWithAPI(cfg, api)
	catalog := newUnitCatalog()
	ps, err := NewPieceStorage(backend, catalog)
	if err != nil {
		t.Fatal(err)
	}
	ih := metainfo.Hash{1, 2, 3}
	info := unitInfo(30000)
	ti, err := ps.OpenTorrent(context.Background(), info, ih)
	if err != nil {
		t.Fatal(err)
	}
	data := make([]byte, 30000)
	for i := range data {
		data[i] = byte(i)
	}
	for i := 0; i < info.NumPieces(); i++ {
		p := info.Piece(i)
		start := int64(i) * info.PieceLength
		pieceData := data[start : start+p.Length()]
		piece := ti.Piece(p)
		if _, err := piece.WriteAt(pieceData, 0); err != nil {
			t.Fatal(err)
		}
		if err := piece.MarkComplete(); err != nil {
			t.Fatal(err)
		}
	}
	if len(catalog.recs) != info.NumPieces() {
		t.Fatalf("catalog records = %d, want %d", len(catalog.recs), info.NumPieces())
	}
	_ = ti.Close()
	ps2, err := NewPieceStorage(backend, catalog)
	if err != nil {
		t.Fatal(err)
	}
	ti2, err := ps2.OpenTorrent(context.Background(), info, ih)
	if err != nil {
		t.Fatal(err)
	}
	got := make([]byte, len(data))
	for i := 0; i < info.NumPieces(); i++ {
		p := info.Piece(i)
		start := int64(i) * info.PieceLength
		n, err := ti2.Piece(p).ReadAt(got[start:start+p.Length()], 0)
		if err != nil {
			t.Fatalf("piece %d read: %v", i, err)
		}
		if int64(n) != p.Length() {
			t.Fatalf("piece %d read %d, want %d", i, n, p.Length())
		}
	}
	if !bytes.Equal(got, data) {
		t.Fatal("round-trip data mismatch")
	}
}

func TestGuardMismatchAndCacheInvalidation(t *testing.T) {
	api := newUnitAPI()
	backend := NewBackendWithAPI(unitConfig(), api)
	catalog := newUnitCatalog()
	ps, err := NewPieceStorage(backend, catalog)
	if err != nil {
		t.Fatal(err)
	}
	ih := metainfo.Hash{4, 5, 6}
	info := unitInfo(16384)
	ti, err := ps.OpenTorrent(context.Background(), info, ih)
	if err != nil {
		t.Fatal(err)
	}
	piece := ti.Piece(info.Piece(0))
	first := bytes.Repeat([]byte{1}, 16384)
	if _, err := piece.WriteAt(first, 0); err != nil {
		t.Fatal(err)
	}
	if err := piece.MarkComplete(); err != nil {
		t.Fatal(err)
	}
	got := make([]byte, 16384)
	if _, err := piece.ReadAt(got, 0); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, first) {
		t.Fatal("first read mismatch")
	}
	if err := piece.MarkNotComplete(); err != nil {
		t.Fatal(err)
	}
	second := bytes.Repeat([]byte{2}, 16384)
	if _, err := piece.WriteAt(second, 0); err != nil {
		t.Fatal(err)
	}
	if err := piece.MarkComplete(); err != nil {
		t.Fatal(err)
	}
	if _, err := piece.ReadAt(got, 0); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, second) {
		t.Fatal("stale cached data returned after piece re-upload")
	}

	rec, err := catalog.GetPiece(ih.HexString(), 0)
	if err != nil || rec == nil {
		t.Fatalf("catalog after reupload: %v %v", rec, err)
	}
	rec.ETag = `"wrong"`
	if _, err := backend.GetPieceRange(context.Background(), *rec, 0, 16); err == nil {
		t.Fatal("expected guard mismatch error")
	}
}

func TestErrorClassification(t *testing.T) {
	perm := &smithyhttp.ResponseError{
		Response: &smithyhttp.Response{Response: &nethttp.Response{StatusCode: 403}},
		Err:      errors.New("denied"),
	}
	if !IsPermanent(perm) || IsRetryable(perm) {
		t.Fatal("403 should be permanent and not retryable")
	}
	transient := &smithyhttp.ResponseError{
		Response: &smithyhttp.Response{Response: &nethttp.Response{StatusCode: 503}},
		Err:      errors.New("unavailable"),
	}
	if IsPermanent(transient) || !IsRetryable(transient) {
		t.Fatal("503 should be transient and retryable")
	}
}
