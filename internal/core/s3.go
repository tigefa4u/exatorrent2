package core

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/anacrolix/torrent/metainfo"

	"github.com/tigefa4u/exatorrent2/internal/db"
	"github.com/tigefa4u/exatorrent2/internal/s3"
)

// S3Runtime owns the optional S3 backend and the cached remote-torrent mode
// set used by the storage router. Configuration is loaded at startup; the
// admin API can validate/test a different config but changing an in-use
// endpoint requires a restart.
type S3Runtime struct {
	Config  s3.Config
	Backend *s3.Backend
	Storage *s3.PieceStorage
	DB      db.S3Db

	mu     sync.RWMutex
	remote map[metainfo.Hash]struct{}

	archiveMu     sync.Mutex
	archiveActive map[metainfo.Hash]bool
}

func initS3Runtime() error {
	if Engine.S3.DB == nil {
		return errors.New("s3 catalog database is not initialized")
	}
	path := filepath.Join(Dirconfig.ConfigDir, s3.DefaultConfigFile)
	_, statErr := os.Stat(path)
	cfg, err := s3.LoadConfig(path)
	if err != nil {
		return err
	}
	if os.IsNotExist(statErr) {
		if err := s3.DefaultConfig().Save(path); err != nil {
			return fmt.Errorf("create default S3 config: %w", err)
		}
	} else if statErr == nil {
		// The file contains credentials; tighten permissions for configs
		// created manually or by an older release.
		if err := os.Chmod(path, 0600); err != nil {
			Warn.Println("Unable to set permissions on S3 config:", err)
		}
	}
	Engine.S3.Config = cfg
	Engine.S3.remote = make(map[metainfo.Hash]struct{})
	Engine.S3.archiveActive = make(map[metainfo.Hash]bool)

	list, err := Engine.S3.DB.ListRemoteTorrents()
	if err != nil {
		return fmt.Errorf("load remote torrent catalog: %w", err)
	}
	for _, s := range list {
		ih, err := MetafromHex(s)
		if err != nil {
			Warn.Printf("s3: ignoring invalid remote torrent infohash %q", s)
			continue
		}
		Engine.S3.remote[ih] = struct{}{}
	}

	if cfg.Enabled {
		backend, err := s3.NewBackend(context.Background(), cfg)
		if err != nil {
			return err
		}
		storage, err := s3.NewPieceStorage(backend, Engine.S3.DB)
		if err != nil {
			return err
		}
		Engine.S3.Backend = backend
		Engine.S3.Storage = storage
		Info.Printf("S3 remote piece storage enabled (bucket=%s, prefix=%s, guard=%s)", cfg.Bucket, cfg.Prefix, cfg.Guard)
	} else if len(Engine.S3.remote) > 0 {
		Warn.Printf("s3: %d torrent(s) are marked for remote pieces but S3 is disabled; they cannot be read until S3 is enabled", len(Engine.S3.remote))
	}
	return nil
}

func (s *S3Runtime) Ready() bool {
	return s != nil && s.Config.Enabled && s.Backend != nil && s.Storage != nil && s.DB != nil
}

func (s *S3Runtime) IsRemote(ih metainfo.Hash) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	_, ok := s.remote[ih]
	return ok
}

func (s *S3Runtime) markRemote(ih metainfo.Hash) error {
	if s.DB == nil {
		return errors.New("s3 catalog is not initialized")
	}
	if err := s.DB.AddRemoteTorrent(ih.HexString()); err != nil {
		return err
	}
	s.mu.Lock()
	if s.remote == nil {
		s.remote = make(map[metainfo.Hash]struct{})
	}
	s.remote[ih] = struct{}{}
	s.mu.Unlock()
	return nil
}

func (s *S3Runtime) unmarkRemote(ih metainfo.Hash) error {
	if s.DB == nil {
		return errors.New("s3 catalog is not initialized")
	}
	if err := s.DB.RemoveRemoteTorrent(ih.HexString()); err != nil {
		return err
	}
	s.mu.Lock()
	delete(s.remote, ih)
	s.mu.Unlock()
	return nil
}

func (s *S3Runtime) RemoteCount() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.remote)
}

func (s *S3Runtime) beginArchive(ih metainfo.Hash) bool {
	s.archiveMu.Lock()
	defer s.archiveMu.Unlock()
	if s.archiveActive == nil {
		s.archiveActive = make(map[metainfo.Hash]bool)
	}
	if s.archiveActive[ih] {
		return false
	}
	s.archiveActive[ih] = true
	return true
}

func (s *S3Runtime) endArchive(ih metainfo.Hash) {
	s.archiveMu.Lock()
	defer s.archiveMu.Unlock()
	delete(s.archiveActive, ih)
}

func isRemoteAdd(v string) bool {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "true", "1", "s3", "remote", "pieces":
		return true
	}
	return false
}

// purgeRemoteTorrent deletes every cataloged piece object using its immutable
// guard and then removes the catalog rows. Catalog rows are removed one by one
// so a retry after a transient failure does not need to guess what is left.
func purgeRemoteTorrent(ih metainfo.Hash) error {
	if !Engine.S3.Ready() {
		return errors.New("S3 remote storage is not configured or disabled")
	}
	ihs := ih.HexString()
	records, err := Engine.S3.DB.ListPieces(ihs)
	if err != nil {
		return fmt.Errorf("list S3 pieces: %w", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	for _, rec := range records {
		if err := Engine.S3.Backend.DeletePiece(ctx, rec); err != nil {
			return err
		}
		if err := Engine.S3.DB.DeletePiece(ihs, rec.Index); err != nil {
			return fmt.Errorf("delete catalog row for piece %d: %w", rec.Index, err)
		}
	}
	// Also remove any stray rows. Objects without catalog rows are never
	// trusted for reads; DeleteKeys is an explicit best-effort cleanup.
	if err := Engine.S3.DB.DeletePieces(ihs); err != nil {
		return fmt.Errorf("clear S3 piece catalog: %w", err)
	}
	if Engine.S3.Storage != nil {
		Engine.S3.Storage.ForgetTorrent(ihs)
	}
	deleteCtx, deleteCancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer deleteCancel()
	if _, err := Engine.S3.Backend.DeleteKeys(deleteCtx, Engine.S3.Backend.PiecePrefix(ihs)); err != nil {
		return fmt.Errorf("cleanup S3 prefix: %w", err)
	}
	if err := Engine.S3.unmarkRemote(ih); err != nil {
		return fmt.Errorf("clear remote torrent marker: %w", err)
	}
	return nil
}
