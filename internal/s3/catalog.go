package s3

import "time"

// PieceRecord is the catalog entry for one verified piece object. The object
// guard (ETag or version ID) makes reads immutable even if a key is reused.
type PieceRecord struct {
	InfoHash  string    `json:"infohash"`
	Index     int       `json:"pindex"`
	Key       string    `json:"key"`
	Size      int64     `json:"size"`
	Guard     GuardMode `json:"guard"`
	ETag      string    `json:"etag,omitempty"`
	VersionID string    `json:"version_id,omitempty"`
	SHA256    string    `json:"sha256"`
	UpdatedAt time.Time `json:"updated_at"`
}

// Catalog persists verified piece records. A missing record means the piece
// is not complete; raw bucket objects without a catalog record are never
// trusted.
type Catalog interface {
	PutPiece(PieceRecord) error
	GetPiece(infohash string, index int) (*PieceRecord, error)
	ListPieces(infohash string) ([]PieceRecord, error)
	DeletePiece(infohash string, index int) error
	DeletePieces(infohash string) error
}

// RemoteTorrentStore persists which torrents use remote piece storage. It is
// intentionally separate from piece completion so a removed torrent can be
// re-added without downloading its pieces again.
type RemoteTorrentStore interface {
	AddRemoteTorrent(infohash string) error
	RemoveRemoteTorrent(infohash string) error
	IsRemoteTorrent(infohash string) (bool, error)
	ListRemoteTorrents() ([]string, error)
}

const (
	ArchiveQueued    = "queued"
	ArchiveUploading = "uploading"
	ArchiveUploaded  = "uploaded"
	ArchiveFailed    = "failed"
)

// ArchiveStatus is the torrent-level Mode A state shown in the UI.
type ArchiveStatus struct {
	InfoHash  string    `json:"infohash"`
	State     string    `json:"state"`
	Message   string    `json:"message,omitempty"`
	UpdatedAt time.Time `json:"updated_at"`
}

// ArchiveFileRecord is one whole file uploaded by Mode A.
type ArchiveFileRecord struct {
	InfoHash  string    `json:"infohash"`
	FilePath  string    `json:"filepath"`
	Key       string    `json:"key"`
	Size      int64     `json:"size"`
	Guard     GuardMode `json:"guard"`
	ETag      string    `json:"etag,omitempty"`
	VersionID string    `json:"version_id,omitempty"`
	SHA256    string    `json:"sha256"`
	UpdatedAt time.Time `json:"updated_at"`
}

type ArchiveStore interface {
	SetArchiveStatus(ArchiveStatus) error
	GetArchiveStatus(infohash string) (*ArchiveStatus, error)
	DeleteArchiveStatus(infohash string) error
	PutArchiveFile(ArchiveFileRecord) error
	ListArchiveFiles(infohash string) ([]ArchiveFileRecord, error)
	DeleteArchiveFile(infohash, filepath string) error
	DeleteArchiveFiles(infohash string) error
}
