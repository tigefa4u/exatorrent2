package core

import (
	"archive/tar"
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/metainfo"
)

// serveRemoteTorrent serves a file or a streamed archive for a torrent whose
// pieces live in S3. Local-mode behavior stays in TorrentServe.
func serveRemoteTorrent(w http.ResponseWriter, r *http.Request, ih metainfo.Hash, rel string) {
	t, ok := Engine.Torc.Torrent(ih)
	if !ok || t == nil || t.Info() == nil {
		http.Error(w, "404 Not Found", http.StatusNotFound)
		return
	}
	if f := findTorrentFile(t, rel); f != nil {
		reader := f.NewReader()
		defer reader.Close()
		reader.SetReadahead(streamReadahead)
		http.ServeContent(w, r, rel, time.Time{}, reader)
		return
	}
	if rel != "" && !torrentDirExists(t, rel) {
		http.Error(w, "404 Not Found", http.StatusNotFound)
		return
	}
	switch r.URL.Query().Get("dl") {
	case "tar":
		streamTorrentTar(w, r, t, rel)
	case "zip":
		streamTorrentZip(w, r, t, rel)
	default:
		http.Error(w, "404 Not Found", http.StatusNotFound)
	}
}

func findTorrentFile(t *torrent.Torrent, rel string) *torrent.File {
	for _, f := range t.Files() {
		if f != nil && f.Path() == rel {
			return f
		}
	}
	return nil
}

func torrentDirExists(t *torrent.Torrent, rel string) bool {
	prefix := rel + "/"
	for _, f := range t.Files() {
		if f != nil && strings.HasPrefix(f.Path(), prefix) {
			return true
		}
	}
	return false
}

func torrentArchiveName(r *http.Request, t *torrent.Torrent, rel string) string {
	if rel != "" {
		return path.Base(rel)
	}
	name := path.Base(strings.TrimSuffix(r.URL.Path, "/"))
	if name == "" || name == "." || name == "/" {
		name = t.Name()
	}
	if name == "" {
		name = "torrent"
	}
	return name
}

func archiveEntryName(relDir, filePath string) (string, bool) {
	rel := filePath
	if relDir != "" {
		prefix := relDir + "/"
		if !strings.HasPrefix(filePath, prefix) {
			return "", false
		}
		rel = strings.TrimPrefix(filePath, prefix)
	}
	clean, ok := cleanTorrentRelPath(rel)
	if !ok || clean == "" {
		return "", false
	}
	return clean, true
}

func streamTorrentTar(w http.ResponseWriter, r *http.Request, t *torrent.Torrent, relDir string) {
	name := torrentArchiveName(r, t, relDir)
	w.Header().Set("Content-Type", "application/x-tar")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name + ".tar"}))
	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	w.WriteHeader(http.StatusOK)
	tw := tar.NewWriter(w)
	for _, f := range t.Files() {
		if f == nil {
			continue
		}
		entry, ok := archiveEntryName(relDir, f.Path())
		if !ok {
			continue
		}
		h := &tar.Header{
			Name:    entry,
			Mode:    0644,
			Size:    f.Length(),
			ModTime: time.Now(),
		}
		if err := tw.WriteHeader(h); err != nil {
			Warn.Println("S3 tar write header error:", err)
			return
		}
		reader := f.NewReader()
		_, err := io.Copy(tw, reader)
		_ = reader.Close()
		if err != nil {
			Warn.Println("S3 tar read error:", entry, err)
			return
		}
	}
	if err := tw.Close(); err != nil {
		Warn.Println("S3 tar close error:", err)
	}
}

func streamTorrentZip(w http.ResponseWriter, r *http.Request, t *torrent.Torrent, relDir string) {
	name := torrentArchiveName(r, t, relDir)
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name + ".zip"}))
	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	w.WriteHeader(http.StatusOK)
	zw := zip.NewWriter(w)
	for _, f := range t.Files() {
		if f == nil {
			continue
		}
		entry, ok := archiveEntryName(relDir, f.Path())
		if !ok {
			continue
		}
		h := &zip.FileHeader{
			Name:     entry,
			Method:   zip.Deflate,
			Modified: time.Now(),
		}
		h.SetMode(0644)
		zf, err := zw.CreateHeader(h)
		if err != nil {
			Warn.Println("S3 zip create error:", err)
			return
		}
		reader := f.NewReader()
		_, err = io.Copy(zf, reader)
		_ = reader.Close()
		if err != nil {
			Warn.Println("S3 zip read error:", entry, err)
			return
		}
	}
	if err := zw.Close(); err != nil {
		Warn.Println("S3 zip close error:", err)
	}
}

func normalizeRemoteRel(fp string) (string, bool) {
	fp = strings.TrimPrefix(filepath.ToSlash(fp), "/")
	if fp == "." {
		fp = ""
	}
	return cleanTorrentRelPath(fp)
}

func remoteFsDirInfo(ih metainfo.Hash, fp string) ([]FsFileInfo, error) {
	rel, ok := normalizeRemoteRel(fp)
	if !ok {
		return nil, errors.New("invalid path")
	}
	t, ok := Engine.Torc.Torrent(ih)
	if !ok || t == nil || t.Info() == nil {
		return nil, errors.New("torrent is not loaded")
	}
	return remoteFsDirEntries(t, rel), nil
}

func remoteFsDirEntries(t *torrent.Torrent, rel string) []FsFileInfo {
	prefix := ""
	if rel != "" {
		prefix = rel + "/"
	}
	entries := make(map[string]*FsFileInfo)
	for _, f := range t.Files() {
		if f == nil {
			continue
		}
		p := f.Path()
		if prefix != "" && !strings.HasPrefix(p, prefix) {
			continue
		}
		if rel == "" {
			prefix = ""
		}
		rest := strings.TrimPrefix(p, prefix)
		if rest == "" || rest == p && prefix == "" && p == "" {
			continue
		}
		if i := strings.IndexByte(rest, '/'); i >= 0 {
			name := rest[:i]
			entry := entries[name]
			if entry == nil {
				entry = &FsFileInfo{
					Name:  name,
					Path:  path.Join(rel, name),
					IsDir: true,
				}
				entries[name] = entry
			}
			entry.Size += f.Length()
		} else {
			entries[rest] = &FsFileInfo{
				Name:  rest,
				Path:  path.Join(rel, rest),
				Size:  f.Length(),
				IsDir: false,
			}
		}
	}
	result := make([]FsFileInfo, 0, len(entries))
	for _, e := range entries {
		result = append(result, *e)
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Name < result[j].Name })
	return result
}

func remoteFsFileInfo(ih metainfo.Hash, fp string) (FsFileInfo, error) {
	rel, ok := normalizeRemoteRel(fp)
	if !ok {
		return FsFileInfo{}, errors.New("invalid path")
	}
	t, ok := Engine.Torc.Torrent(ih)
	if !ok || t == nil || t.Info() == nil {
		return FsFileInfo{}, errors.New("torrent is not loaded")
	}
	if f := findTorrentFile(t, rel); f != nil {
		return FsFileInfo{
			Name:  path.Base(rel),
			Path:  rel,
			Size:  f.Length(),
			IsDir: false,
		}, nil
	}
	prefix := ""
	if rel != "" {
		prefix = rel + "/"
	}
	info := FsFileInfo{
		Name:  path.Base(rel),
		Path:  rel,
		IsDir: true,
	}
	if rel == "" {
		info.Name = t.Name()
	}
	for _, f := range t.Files() {
		if f == nil {
			continue
		}
		if rel == "" || strings.HasPrefix(f.Path(), prefix) {
			info.Size += f.Length()
		}
	}
	if rel != "" && !torrentDirExists(t, rel) {
		return FsFileInfo{}, fmt.Errorf("path not found: %s", rel)
	}
	return info, nil
}

func remoteFsDirInfoMsg(ih metainfo.Hash, fp string) []byte {
	entries, err := remoteFsDirInfo(ih, fp)
	if err != nil {
		Warn.Println("GetFsDirInfo (S3) error:", err)
		entries = nil
	}
	ret, _ := json.Marshal(DataMsg{Infohash: ih.HexString(), Type: "fsdirinfo", Data: entries})
	return ret
}

func remoteFsFileInfoMsg(ih metainfo.Hash, fp string) []byte {
	entry, err := remoteFsFileInfo(ih, fp)
	if err != nil {
		Warn.Println("GetFsFileInfo (S3) error:", err)
		entry = FsFileInfo{}
	}
	ret, _ := json.Marshal(DataMsg{Infohash: ih.HexString(), Type: "fsfileinfo", Data: entry})
	return ret
}
