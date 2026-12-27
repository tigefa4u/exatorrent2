package db

import "github.com/tigefa4u/exatorrent2/internal/s3"

// S3Db is the persistent catalog for S3 remote piece storage.
type S3Db interface {
	s3.Catalog
	s3.RemoteTorrentStore
	s3.ArchiveStore
	Close()
}
