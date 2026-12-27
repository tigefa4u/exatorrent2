package core

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/metainfo"

	"github.com/tigefa4u/exatorrent2/internal/s3"
)

func setArchiveStatus(ihs, state, message string) {
	if Engine.S3.DB == nil {
		return
	}
	if err := Engine.S3.DB.SetArchiveStatus(s3.ArchiveStatus{
		InfoHash:  ihs,
		State:     state,
		Message:   message,
		UpdatedAt: time.Now().UTC(),
	}); err != nil {
		Warn.Println("s3 archive status update error:", err)
	}
}

// ArchiveTorrent uploads a completed local torrent's whole files to S3
// (Mode A). Local files are intentionally kept. force re-uploads files even
// if an archive record already exists.
func ArchiveTorrent(User string, infohash metainfo.Hash, force bool, notify ...string) {
	ack := notifyTarget(User, notify)
	ihs := infohash.HexString()
	if User != "" {
		if !Engine.TUDb.HasUser(User, ihs) {
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Torrent Not Present!")
			return
		}
		if !isTorrentOwnerOrAdmin(User, infohash) {
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Only torrent owner can archive this torrent")
			return
		}
	}
	if !Engine.S3.Ready() {
		MainHub.SendMsgU(ack, "nfn", ihs, "error", "S3 storage is not configured or disabled")
		return
	}
	if Engine.S3.IsRemote(infohash) {
		MainHub.SendMsgU(ack, "nfn", ihs, "error", "Torrent uses S3 remote pieces; use Extract to local files instead of archiving")
		return
	}
	if !Engine.S3.beginArchive(infohash) {
		MainHub.SendMsgU(ack, "nfn", ihs, "warning", "S3 archive is already in progress for this torrent")
		return
	}
	defer Engine.S3.endArchive(infohash)

	t, ok := Engine.Torc.Torrent(infohash)
	if !ok || t == nil || t.Info() == nil {
		MainHub.SendMsgU(ack, "nfn", ihs, "error", "Torrent Not Present or Metainfo Not Loaded!")
		return
	}
	if t.BytesCompleted() < t.Length() {
		MainHub.SendMsgU(ack, "nfn", ihs, "error", "Torrent is not fully downloaded; cannot archive yet")
		return
	}

	existing := make(map[string]s3.ArchiveFileRecord)
	if !force {
		recs, err := Engine.S3.DB.ListArchiveFiles(ihs)
		if err != nil {
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Unable to read archive records: "+err.Error())
			return
		}
		for _, rec := range recs {
			existing[rec.FilePath] = rec
		}
	}
	setArchiveStatus(ihs, s3.ArchiveUploading, "Uploading archived files")

	root := filepath.Join(Dirconfig.TrntDir, ihs)
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Hour)
	defer cancel()
	uploaded, skipped := 0, 0
	for _, f := range t.Files() {
		if f == nil {
			continue
		}
		rel, ok := cleanTorrentRelPath(f.Path())
		if !ok || rel == "" {
			msg := fmt.Sprintf("invalid torrent file path %q", f.Path())
			setArchiveStatus(ihs, s3.ArchiveFailed, msg)
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Unable to archive torrent: "+msg)
			return
		}
		if rec, ok := existing[rel]; ok && rec.Size == f.Length() {
			skipped++
			continue
		}
		localPath, err := joinWithinRoot(root, rel)
		if err != nil {
			setArchiveStatus(ihs, s3.ArchiveFailed, err.Error())
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Unable to archive torrent: "+err.Error())
			return
		}
		file, err := os.Open(localPath)
		if err != nil {
			setArchiveStatus(ihs, s3.ArchiveFailed, "local file missing: "+rel)
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Unable to archive torrent: local file missing: "+rel)
			return
		}
		stat, statErr := file.Stat()
		if statErr != nil || stat.Size() != f.Length() {
			_ = file.Close()
			msg := fmt.Sprintf("local file size mismatch: %s", rel)
			setArchiveStatus(ihs, s3.ArchiveFailed, msg)
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Unable to archive torrent: "+msg)
			return
		}
		key := Engine.S3.Backend.ArchiveKey(ihs, rel)
		obj, err := Engine.S3.Backend.PutArchiveFile(ctx, key, file, f.Length())
		closeErr := file.Close()
		if err == nil {
			err = closeErr
		}
		if err != nil {
			setArchiveStatus(ihs, s3.ArchiveFailed, err.Error())
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Unable to archive torrent: "+err.Error())
			return
		}
		rec := s3.ArchiveFileRecord{
			InfoHash:  ihs,
			FilePath:  rel,
			Key:       obj.Key,
			Size:      obj.Size,
			Guard:     obj.Guard,
			ETag:      obj.ETag,
			VersionID: obj.VersionID,
			SHA256:    obj.SHA256,
			UpdatedAt: obj.UpdatedAt,
		}
		if err := Engine.S3.DB.PutArchiveFile(rec); err != nil {
			setArchiveStatus(ihs, s3.ArchiveFailed, err.Error())
			MainHub.SendMsgU(ack, "nfn", ihs, "error", "Unable to record archive file: "+err.Error())
			return
		}
		uploaded++
	}
	msg := fmt.Sprintf("Archived %d files to S3", uploaded)
	if skipped > 0 {
		msg += fmt.Sprintf(" (%d already archived)", skipped)
	}
	setArchiveStatus(ihs, s3.ArchiveUploaded, msg)
	if ack == "" {
		Info.Println("Torrent", ihs, "auto-archived to S3:", msg)
	} else {
		Info.Println("Torrent", ihs, "archived to S3 by", ack+":", msg)
	}
	MainHub.SendMsgU(ack, "resp", ihs, "success", "Torrent archived to S3: "+msg)
}

// watchAutoArchive queues a Mode A upload after a local torrent completes,
// without depending on the completion-notification setting.
func watchAutoArchive(infohash metainfo.Hash, t *torrent.Torrent) {
	if t == nil || !Engine.S3.Ready() || !Engine.S3.Config.ArchiveAuto || Engine.S3.IsRemote(infohash) {
		return
	}
	go func() {
		select {
		case <-t.Complete().On():
		case <-t.Closed():
			return
		}
		if st, err := Engine.S3.DB.GetArchiveStatus(infohash.HexString()); err == nil && st != nil && st.State == s3.ArchiveUploaded {
			return
		}
		ArchiveTorrent("", infohash, false)
	}()
}

func GetS3ArchiveStatus(infohash metainfo.Hash) []byte {
	var st *s3.ArchiveStatus
	if Engine.S3.DB != nil {
		var err error
		st, err = Engine.S3.DB.GetArchiveStatus(infohash.HexString())
		if err != nil {
			Warn.Println("s3 archive status read error:", err)
		}
	}
	ret, _ := json.Marshal(DataMsg{Type: "s3archive", Infohash: infohash.HexString(), Data: st})
	return ret
}

func purgeArchiveTorrent(ih metainfo.Hash) error {
	if Engine.S3.DB == nil {
		return nil
	}
	ihs := ih.HexString()
	files, err := Engine.S3.DB.ListArchiveFiles(ihs)
	if err != nil {
		return fmt.Errorf("list archive files: %w", err)
	}
	status, err := Engine.S3.DB.GetArchiveStatus(ihs)
	if err != nil {
		return fmt.Errorf("get archive status: %w", err)
	}
	if len(files) == 0 && status == nil {
		return nil
	}
	if len(files) > 0 && !Engine.S3.Ready() {
		return errors.New("S3 is disabled but archive files exist; re-enable S3 to delete them")
	}
	if Engine.S3.Ready() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
		defer cancel()
		for _, rec := range files {
			if err := Engine.S3.Backend.DeleteStoredObject(ctx, rec.Key, rec.Guard, rec.ETag, rec.VersionID); err != nil {
				return err
			}
			if err := Engine.S3.DB.DeleteArchiveFile(ihs, rec.FilePath); err != nil {
				return fmt.Errorf("delete archive catalog row %s: %w", rec.FilePath, err)
			}
		}
		if _, err := Engine.S3.Backend.DeleteKeys(ctx, Engine.S3.Backend.ArchivePrefix(ihs)); err != nil {
			return fmt.Errorf("cleanup archive prefix: %w", err)
		}
	}
	if err := Engine.S3.DB.DeleteArchiveFiles(ihs); err != nil {
		return err
	}
	if err := Engine.S3.DB.DeleteArchiveStatus(ihs); err != nil {
		return err
	}
	return nil
}
