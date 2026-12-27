package core

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/metainfo"
)

// ExtractRemoteTorrent reconstructs a remote torrent's files under the local
// torrent directory. It deliberately leaves remote mode untouched: this is a
// safe local copy/backup operation, not a destructive migration. Existing
// files are never overwritten.
func ExtractRemoteTorrent(User string, infohash metainfo.Hash, notify ...string) {
	ack := notifyTarget(User, notify)
	ihs := infohash.HexString()
	if User != "" {
		if !Engine.TUDb.HasUser(User, ihs) {
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Torrent Not Present!")
			return
		}
		if !isTorrentOwnerOrAdmin(User, infohash) {
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Only torrent owner can extract this torrent")
			return
		}
	}
	if !Engine.S3.IsRemote(infohash) {
		MainHub.SendMsgU(ack, "nfn", ihs, "error", "Torrent is not using S3 remote pieces")
		return
	}
	t, ok := Engine.Torc.Torrent(infohash)
	if !ok || t == nil || t.Info() == nil {
		MainHub.SendMsgU(ack, "nfn", ihs, "error", "Torrent Not Present or Metainfo Not Loaded!")
		return
	}
	if t.BytesCompleted() < t.Length() {
		MainHub.SendMsgU(ack, "nfn", ihs, "error", "Torrent is not fully stored in S3 yet")
		return
	}
	if err := extractRemoteFiles(t, filepath.Join(Dirconfig.TrntDir, ihs)); err != nil {
		Warn.Println("S3 extraction error:", err)
		MainHub.SendMsgU(ack, "nfn", ihs, "error", "Unable to extract remote torrent: "+err.Error())
		return
	}
	Info.Println("Remote torrent", ihs, "extracted by", ack)
	MainHub.SendMsgU(ack, "resp", ihs, "success", "Remote torrent files extracted to local storage")
}

func extractRemoteFiles(t *torrent.Torrent, root string) error {
	created := make([]string, 0, len(t.Files()))
	cleanup := func() {
		for _, p := range created {
			_ = os.Remove(p)
		}
	}
	for _, f := range t.Files() {
		if f == nil {
			continue
		}
		rel, ok := cleanTorrentRelPath(f.Path())
		if !ok || rel == "" {
			cleanup()
			return fmt.Errorf("invalid torrent file path %q", f.Path())
		}
		target, err := joinWithinRoot(root, rel)
		if err != nil {
			cleanup()
			return err
		}
		if _, err := os.Stat(target); err == nil {
			cleanup()
			return fmt.Errorf("local file already exists: %s", rel)
		} else if !errors.Is(err, os.ErrNotExist) {
			cleanup()
			return err
		}
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			cleanup()
			return err
		}
		tmp, err := os.CreateTemp(filepath.Dir(target), ".exatorrent-extract-*")
		if err != nil {
			cleanup()
			return err
		}
		tmpName := tmp.Name()
		_ = tmp.Chmod(0644)
		reader := f.NewReader()
		n, copyErr := io.Copy(tmp, reader)
		_ = reader.Close()
		if copyErr == nil {
			copyErr = tmp.Sync()
		}
		closeErr := tmp.Close()
		if copyErr == nil {
			copyErr = closeErr
		}
		if copyErr != nil {
			_ = os.Remove(tmpName)
			cleanup()
			return fmt.Errorf("extract %s: %w", rel, copyErr)
		}
		if n != f.Length() {
			_ = os.Remove(tmpName)
			cleanup()
			return fmt.Errorf("extract %s: wrote %d bytes, expected %d", rel, n, f.Length())
		}
		// Link is atomic and fails if another file appeared at target.
		if err := os.Link(tmpName, target); err != nil {
			_ = os.Remove(tmpName)
			cleanup()
			return fmt.Errorf("extract %s: %w", rel, err)
		}
		_ = os.Remove(tmpName)
		created = append(created, target)
	}
	return nil
}
