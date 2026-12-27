package s3

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"sort"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/feature/s3/manager"
	awss3 "github.com/aws/aws-sdk-go-v2/service/s3"
)

// ObjectAPI is the subset of the AWS S3 client used by exatorrent. Keeping
// it as an interface lets unit tests inject failures without a live bucket.
type ObjectAPI interface {
	PutObject(context.Context, *awss3.PutObjectInput, ...func(*awss3.Options)) (*awss3.PutObjectOutput, error)
	GetObject(context.Context, *awss3.GetObjectInput, ...func(*awss3.Options)) (*awss3.GetObjectOutput, error)
	DeleteObject(context.Context, *awss3.DeleteObjectInput, ...func(*awss3.Options)) (*awss3.DeleteObjectOutput, error)
	HeadBucket(context.Context, *awss3.HeadBucketInput, ...func(*awss3.Options)) (*awss3.HeadBucketOutput, error)
	ListObjectsV2(context.Context, *awss3.ListObjectsV2Input, ...func(*awss3.Options)) (*awss3.ListObjectsV2Output, error)
}

const (
	defaultOperationTimeout = 5 * time.Minute
	maxAttempts             = 4
)

type Backend struct {
	cfg      Config
	api      ObjectAPI
	uploader *manager.Uploader
}

func NewBackend(ctx context.Context, cfg Config) (*Backend, error) {
	cfg.Normalize()
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	if !cfg.Enabled {
		return nil, errors.New("s3: backend is disabled")
	}

	awsCfg, err := awsconfig.LoadDefaultConfig(ctx, awsconfig.WithRegion(cfg.Region))
	if err != nil {
		return nil, fmt.Errorf("s3: load AWS config: %w", err)
	}
	if cfg.AccessKeyID != "" || cfg.SecretAccessKey != "" {
		awsCfg.Credentials = credentials.NewStaticCredentialsProvider(cfg.AccessKeyID, cfg.SecretAccessKey, "")
	}

	api := awss3.NewFromConfig(awsCfg, func(o *awss3.Options) {
		o.UsePathStyle = cfg.PathStyle
		// S3-compatible providers commonly omit response checksums; don't
		// fill the server log with a debug line for every guarded GET.
		o.DisableLogOutputChecksumValidationSkipped = true
		if cfg.Endpoint != "" {
			o.BaseEndpoint = aws.String(cfg.Endpoint)
		}
	})
	backend := NewBackendWithAPI(cfg, api)
	backend.uploader = manager.NewUploader(api)
	return backend, nil
}

// NewBackendWithAPI constructs a backend around a supplied S3 API. It is used
// by tests and by callers that already own an S3 client.
func NewBackendWithAPI(cfg Config, api ObjectAPI) *Backend {
	cfg.Normalize()
	return &Backend{cfg: cfg, api: api}
}

func (b *Backend) Config() Config {
	if b == nil {
		return DefaultConfig()
	}
	return b.cfg
}

func (b *Backend) Enabled() bool {
	return b != nil && b.cfg.Enabled && b.cfg.Bucket != "" && b.api != nil
}

func (b *Backend) PieceKey(infohash string, index int) string {
	parts := make([]string, 0, 3)
	if b.cfg.Prefix != "" {
		parts = append(parts, b.cfg.Prefix)
	}
	parts = append(parts, "pieces", strings.ToLower(infohash), fmt.Sprintf("%010d", index))
	return strings.Join(parts, "/")
}

func (b *Backend) PiecePrefix(infohash string) string {
	parts := make([]string, 0, 3)
	if b.cfg.Prefix != "" {
		parts = append(parts, b.cfg.Prefix)
	}
	parts = append(parts, "pieces", strings.ToLower(infohash))
	return strings.Join(parts, "/") + "/"
}

func (b *Backend) ArchiveKey(infohash, relpath string) string {
	parts := make([]string, 0, 4)
	if b.cfg.Prefix != "" {
		parts = append(parts, b.cfg.Prefix)
	}
	parts = append(parts, "archives", strings.ToLower(infohash), strings.TrimPrefix(relpath, "/"))
	return strings.Join(parts, "/")
}

func (b *Backend) ArchivePrefix(infohash string) string {
	parts := make([]string, 0, 4)
	if b.cfg.Prefix != "" {
		parts = append(parts, b.cfg.Prefix)
	}
	parts = append(parts, "archives", strings.ToLower(infohash))
	return strings.Join(parts, "/") + "/"
}

type ArchiveObject struct {
	Key       string
	Size      int64
	Guard     GuardMode
	ETag      string
	VersionID string
	SHA256    string
	UpdatedAt time.Time
}

type countWriter struct {
	n int64
}

func (w *countWriter) Write(p []byte) (int, error) {
	w.n += int64(len(p))
	return len(p), nil
}

// PutArchiveFile uploads a whole local file for Mode A. The SHA-256 digest is
// computed over the same bytes streamed to S3 and recorded with the object
// guard so the archive can be verified later.
func (b *Backend) PutArchiveFile(ctx context.Context, key string, r io.Reader, size int64) (ArchiveObject, error) {
	if !b.Enabled() {
		return ArchiveObject{}, errors.New("s3: backend is not enabled")
	}
	if size < 0 {
		return ArchiveObject{}, errors.New("s3: negative archive size")
	}
	hasher := sha256.New()
	counter := &countWriter{}
	input := &awss3.PutObjectInput{
		Bucket:        aws.String(b.cfg.Bucket),
		Key:           aws.String(key),
		Body:          io.TeeReader(r, io.MultiWriter(hasher, counter)),
		ContentLength: aws.Int64(size),
	}
	var (
		etag        string
		versionID   string
		checksumB64 string
		multipart   bool
		err         error
	)
	if b.uploader != nil {
		var out *manager.UploadOutput
		out, err = b.uploader.Upload(ctx, input)
		if err == nil {
			if out.ETag != nil {
				etag = *out.ETag
			}
			if out.VersionID != nil {
				versionID = *out.VersionID
			}
			if out.ChecksumSHA256 != nil {
				checksumB64 = *out.ChecksumSHA256
			}
			multipart = out.UploadID != ""
		}
	} else {
		var out *awss3.PutObjectOutput
		out, err = b.api.PutObject(ctx, input)
		if err == nil {
			if out.ETag != nil {
				etag = *out.ETag
			}
			if out.VersionId != nil {
				versionID = *out.VersionId
			}
			if out.ChecksumSHA256 != nil {
				checksumB64 = *out.ChecksumSHA256
			}
		}
	}
	if err != nil {
		return ArchiveObject{}, fmt.Errorf("s3: PUT archive %s: %w", key, err)
	}
	if counter.n != size {
		return ArchiveObject{}, fmt.Errorf("s3: PUT archive %s read %d bytes, expected %d", key, counter.n, size)
	}
	sum := hasher.Sum(nil)
	sumB64 := base64.StdEncoding.EncodeToString(sum)
	if checksumB64 != "" && !multipart && checksumB64 != sumB64 {
		return ArchiveObject{}, fmt.Errorf("s3: PUT archive %s returned checksum %q, expected %q", key, checksumB64, sumB64)
	}
	if etag == "" && versionID == "" {
		return ArchiveObject{}, fmt.Errorf("s3: PUT archive %s returned no usable guard", key)
	}
	guard := b.cfg.Guard
	if guard == GuardVersion {
		if versionID == "" {
			return ArchiveObject{}, fmt.Errorf("s3: PUT archive %s returned no version ID; use guard StableEtag or enable bucket versioning", key)
		}
	} else {
		guard = GuardStableEtag
		if etag == "" {
			return ArchiveObject{}, fmt.Errorf("s3: PUT archive %s returned no ETag", key)
		}
	}
	return ArchiveObject{
		Key:       key,
		Size:      size,
		Guard:     guard,
		ETag:      etag,
		VersionID: versionID,
		SHA256:    hex.EncodeToString(sum),
		UpdatedAt: time.Now().UTC(),
	}, nil
}

func (b *Backend) Test(ctx context.Context) error {
	if !b.Enabled() {
		return errors.New("s3: backend is not enabled")
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return withRetry(ctx, func() error {
		_, err := b.api.HeadBucket(ctx, &awss3.HeadBucketInput{Bucket: aws.String(b.cfg.Bucket)})
		if err != nil {
			return fmt.Errorf("s3: check bucket %q: %w", b.cfg.Bucket, err)
		}
		return nil
	})
}

func (b *Backend) PutPiece(ctx context.Context, infohash string, index int, data []byte, guard GuardMode) (PieceRecord, error) {
	if !b.Enabled() {
		return PieceRecord{}, errors.New("s3: backend is not enabled")
	}
	if guard == "" {
		guard = b.cfg.Guard
	}
	if guard != GuardStableEtag && guard != GuardVersion {
		return PieceRecord{}, fmt.Errorf("s3: invalid guard %q", guard)
	}
	sum := sha256.Sum256(data)
	shaHex := hex.EncodeToString(sum[:])
	shaB64 := base64.StdEncoding.EncodeToString(sum[:])
	key := b.PieceKey(infohash, index)

	var out *awss3.PutObjectOutput
	err := withRetry(ctx, func() error {
		var putErr error
		out, putErr = b.api.PutObject(ctx, &awss3.PutObjectInput{
			Bucket:         aws.String(b.cfg.Bucket),
			Key:            aws.String(key),
			Body:           bytes.NewReader(data),
			ContentLength:  aws.Int64(int64(len(data))),
			ChecksumSHA256: aws.String(shaB64),
		})
		if putErr != nil {
			return fmt.Errorf("s3: PUT %s: %w", key, putErr)
		}
		return nil
	})
	if err != nil {
		return PieceRecord{}, err
	}
	if out.ChecksumSHA256 != nil && *out.ChecksumSHA256 != "" && *out.ChecksumSHA256 != shaB64 {
		return PieceRecord{}, fmt.Errorf("s3: PUT %s returned checksum %q, expected %q", key, *out.ChecksumSHA256, shaB64)
	}

	rec := PieceRecord{
		InfoHash:  strings.ToLower(infohash),
		Index:     index,
		Key:       key,
		Size:      int64(len(data)),
		Guard:     guard,
		SHA256:    shaHex,
		UpdatedAt: time.Now().UTC(),
	}
	switch guard {
	case GuardStableEtag:
		if out.ETag == nil || strings.TrimSpace(*out.ETag) == "" {
			return PieceRecord{}, fmt.Errorf("s3: PUT %s did not return a strong ETag", key)
		}
		rec.ETag = *out.ETag
	case GuardVersion:
		if out.VersionId == nil || strings.TrimSpace(*out.VersionId) == "" {
			return PieceRecord{}, fmt.Errorf("s3: PUT %s did not return a version ID; enable bucket versioning or use guard StableEtag", key)
		}
		rec.VersionID = *out.VersionId
	}
	return rec, nil
}

func (b *Backend) GetPieceRange(ctx context.Context, rec PieceRecord, start, length int64) ([]byte, error) {
	if !b.Enabled() {
		return nil, errors.New("s3: backend is not enabled")
	}
	if rec.Key == "" || length <= 0 || start < 0 || start+length > rec.Size {
		return nil, fmt.Errorf("s3: invalid range start=%d length=%d size=%d", start, length, rec.Size)
	}
	if start+length < start {
		return nil, errors.New("s3: range overflow")
	}

	var out *awss3.GetObjectOutput
	err := withRetry(ctx, func() error {
		input := &awss3.GetObjectInput{
			Bucket: aws.String(b.cfg.Bucket),
			Key:    aws.String(rec.Key),
			Range:  aws.String(fmt.Sprintf("bytes=%d-%d", start, start+length-1)),
		}
		switch rec.Guard {
		case GuardStableEtag:
			if rec.ETag == "" {
				return errors.New("s3: catalog record has no ETag guard")
			}
			input.IfMatch = aws.String(rec.ETag)
		case GuardVersion:
			if rec.VersionID == "" {
				return errors.New("s3: catalog record has no version guard")
			}
			input.VersionId = aws.String(rec.VersionID)
		default:
			return fmt.Errorf("s3: unsupported guard %q", rec.Guard)
		}
		var getErr error
		out, getErr = b.api.GetObject(ctx, input)
		if getErr != nil {
			return fmt.Errorf("s3: GET %s: %w", rec.Key, getErr)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if out == nil || out.Body == nil {
		return nil, fmt.Errorf("s3: GET %s returned an empty response", rec.Key)
	}
	defer out.Body.Close()

	if rec.Guard == GuardStableEtag && out.ETag != nil && !equalETag(*out.ETag, rec.ETag) {
		return nil, fmt.Errorf("s3: GET %s returned unexpected ETag", rec.Key)
	}
	if rec.Guard == GuardVersion && out.VersionId != nil && *out.VersionId != "" && *out.VersionId != rec.VersionID {
		return nil, fmt.Errorf("s3: GET %s returned unexpected version ID", rec.Key)
	}
	data, err := io.ReadAll(io.LimitReader(out.Body, length+1))
	if err != nil {
		return nil, fmt.Errorf("s3: read %s body: %w", rec.Key, err)
	}
	if int64(len(data)) != length {
		return nil, fmt.Errorf("s3: GET %s returned %d bytes, expected %d", rec.Key, len(data), length)
	}
	return data, nil
}

func equalETag(a, b string) bool {
	return strings.Trim(strings.TrimSpace(a), "\"") == strings.Trim(strings.TrimSpace(b), "\"")
}

func (b *Backend) DeletePiece(ctx context.Context, rec PieceRecord) error {
	return b.DeleteStoredObject(ctx, rec.Key, rec.Guard, rec.ETag, rec.VersionID)
}

func (b *Backend) DeleteStoredObject(ctx context.Context, key string, guard GuardMode, etag, versionID string) error {
	if !b.Enabled() {
		return errors.New("s3: backend is not enabled")
	}
	if key == "" {
		return errors.New("s3: delete object has no key")
	}
	return withRetry(ctx, func() error {
		input := &awss3.DeleteObjectInput{
			Bucket: aws.String(b.cfg.Bucket),
			Key:    aws.String(key),
		}
		if guard == GuardVersion && versionID != "" {
			input.VersionId = aws.String(versionID)
		}
		_, err := b.api.DeleteObject(ctx, input)
		if err != nil {
			return fmt.Errorf("s3: DELETE %s: %w", key, err)
		}
		return nil
	})
}

// DeleteKeys removes all listed keys under a prefix. It is used by explicit
// purge when a catalog may be missing or when the operator wants to clean up
// orphan objects. Versioned buckets only get delete markers here unless the
// caller supplies exact version guards via DeletePiece.
func (b *Backend) DeleteKeys(ctx context.Context, prefix string) (int, error) {
	if !b.Enabled() {
		return 0, errors.New("s3: backend is not enabled")
	}
	var keys []string
	var token *string
	for {
		out, err := b.api.ListObjectsV2(ctx, &awss3.ListObjectsV2Input{
			Bucket:            aws.String(b.cfg.Bucket),
			Prefix:            aws.String(prefix),
			ContinuationToken: token,
		})
		if err != nil {
			return 0, fmt.Errorf("s3: list %q: %w", prefix, err)
		}
		for _, obj := range out.Contents {
			if obj.Key != nil {
				keys = append(keys, *obj.Key)
			}
		}
		if !aws.ToBool(out.IsTruncated) || out.NextContinuationToken == nil {
			break
		}
		token = out.NextContinuationToken
	}
	sort.Strings(keys)
	deleted := 0
	for _, key := range keys {
		err := withRetry(ctx, func() error {
			_, derr := b.api.DeleteObject(ctx, &awss3.DeleteObjectInput{
				Bucket: aws.String(b.cfg.Bucket),
				Key:    aws.String(key),
			})
			if derr != nil {
				return fmt.Errorf("s3: DELETE %s: %w", key, derr)
			}
			return nil
		})
		if err != nil {
			return deleted, err
		}
		deleted++
	}
	return deleted, nil
}

func withRetry(ctx context.Context, op func() error) error {
	var err error
	for attempt := 0; attempt < maxAttempts; attempt++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		err = op()
		if err == nil {
			return nil
		}
		if !IsRetryable(err) || attempt == maxAttempts-1 {
			return err
		}
		delay := time.Duration(100*(1<<attempt)) * time.Millisecond
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
	return err
}

// Ensure the concrete AWS client satisfies ObjectAPI at compile time.
var _ ObjectAPI = (*awss3.Client)(nil)
