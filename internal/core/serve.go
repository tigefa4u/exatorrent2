package core

import (
	"archive/tar"
	"archive/zip"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/metainfo"
)

const (
	streamReadahead      = 4 << 20
	maxConcurrentStreams = 8
)

var streamSemaphore = make(chan struct{}, maxConcurrentStreams)

func parseTorrentRequest(r *http.Request) (metainfo.Hash, []string, bool) {
	parts := strings.Split(r.URL.Path, "/")
	if len(parts) <= 4 {
		return metainfo.Hash{}, nil, false
	}
	ih, err := MetafromHex(parts[3])
	if err != nil {
		return metainfo.Hash{}, nil, false
	}
	return ih, parts, true
}

func cleanTorrentRelPath(p string) (string, bool) {
	p = strings.TrimPrefix(p, "/")
	if p == "" {
		return "", true
	}
	for _, seg := range strings.Split(p, "/") {
		if seg == "" || seg == "." || seg == ".." {
			return "", false
		}
	}
	return path.Clean(p), true
}

func cleanTorrentRelParts(parts []string) (string, bool) {
	return cleanTorrentRelPath(strings.Join(parts, "/"))
}

func joinWithinRoot(root, rel string) (string, error) {
	if rel == "" {
		return root, nil
	}
	file := filepath.Join(root, filepath.FromSlash(rel))
	relCheck, err := filepath.Rel(root, file)
	if err != nil || relCheck == ".." || strings.HasPrefix(relCheck, ".."+string(os.PathSeparator)) || filepath.IsAbs(relCheck) {
		return "", fmt.Errorf("path escapes torrent directory")
	}
	return file, nil
}

func authorizeTorrentAccess(w http.ResponseWriter, r *http.Request, ih metainfo.Hash, rel string) bool {
	ihHex := ih.HexString()
	if token := r.URL.Query().Get("token"); token != "" && downloadTokens.Validate(token, ih, rel) {
		return true
	}
	if u, ut, _, err := sessionFromCookie(r); err == nil {
		if ut == 1 {
			return true
		}
		if ut == 0 && Engine.TUDb.HasUser(u, ihHex) {
			return true
		}
	}
	if u, p, ok := r.BasicAuth(); ok {
		if ut, valid := Engine.UDb.Validate(u, p); valid {
			if ut == 1 {
				return true
			}
			if ut == 0 && Engine.TUDb.HasUser(u, ihHex) {
				return true
			}
		}
	}
	http.Error(w, "404 Not Found", http.StatusNotFound)
	return false
}

func TorrentServe(w http.ResponseWriter, r *http.Request) {
	ih, parts, ok := parseTorrentRequest(r)
	if !ok {
		http.Error(w, "404 Not Found", http.StatusNotFound)
		return
	}
	ihHex := ih.HexString()
	rel, ok := cleanTorrentRelParts(parts[4:])
	if !ok {
		http.Error(w, "404 Not Found", http.StatusNotFound)
		return
	}

	locked, err := Engine.LsDb.IsLocked(ihHex)
	if err != nil {
		Err.Println("Error checking torrent lock state:", err)
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	if locked && !authorizeTorrentAccess(w, r, ih, rel) {
		return
	}

	if Engine.S3.IsRemote(ih) {
		serveRemoteTorrent(w, r, ih, rel)
		return
	}

	root := filepath.Join(Dirconfig.TrntDir, ihHex)
	file, err := joinWithinRoot(root, rel)
	if err != nil {
		http.Error(w, "404 Not Found", http.StatusNotFound)
		return
	}

	if val := r.URL.Query().Get("dl"); val != "" {
		info, serr := os.Stat(file)
		if serr != nil {
			http.Error(w, "404 Not Found", http.StatusNotFound)
			return
		}
		if info.IsDir() {
			if val == "tar" {
				TarDir(file, w, path.Base(r.URL.Path))
				return
			} else if val == "zip" {
				ZipDir(file, w, path.Base(r.URL.Path))
				return
			}
		}
	}

	r2 := r.Clone(r.Context())
	u := *r.URL
	u.Path = "/" + rel
	u.RawPath = ""
	r2.URL = &u
	http.FileServer(http.Dir(root)).ServeHTTP(w, r2)
}

func StreamFile(w http.ResponseWriter, r *http.Request) {
	ih, parts, ok := parseTorrentRequest(r)
	if !ok {
		http.Error(w, "404 Not Found", http.StatusNotFound)
		return
	}
	rel, ok := cleanTorrentRelParts(parts[4:])
	if !ok || rel == "" {
		http.Error(w, "404 Not Found", http.StatusNotFound)
		return
	}
	ihHex := ih.HexString()

	locked, err := Engine.LsDb.IsLocked(ihHex)
	if err != nil {
		Err.Println("Error checking torrent lock state:", err)
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	if locked && !authorizeTorrentAccess(w, r, ih, rel) {
		return
	}

	select {
	case streamSemaphore <- struct{}{}:
		defer func() { <-streamSemaphore }()
	default:
		http.Error(w, "Too Many Concurrent Streams", http.StatusServiceUnavailable)
		return
	}

	t, ok := Engine.Torc.Torrent(ih)
	if !ok {
		Warn.Println("Error fetching torrent of infohash ", ih, " from the client")
		http.Error(w, "404 Not Found", http.StatusNotFound)
		return
	}

	if t.Info() == nil {
		Warn.Println("Metainfo not yet loaded")
		http.Error(w, "Metainfo not yet loaded", http.StatusNotFound)
		return
	}

	// Get File from Given Torrent
	reqpath := rel
	var f *torrent.File
	for _, file := range t.Files() {
		if file.Path() == reqpath {
			f = file
			break
		}
	}
	if f == nil {
		http.Error(w, "404 Not Found", http.StatusNotFound)
		return
	}
	filereader := f.NewReader()
	defer filereader.Close()
	filereader.SetReadahead(streamReadahead)
	http.ServeContent(w, r, reqpath, time.Time{}, filereader)
}

func TarDir(dirpath string, w http.ResponseWriter, name string) {
	tmp, err := os.CreateTemp("", "exatorrent-*.tar")
	if err != nil {
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	tw := tar.NewWriter(tmp)

	walkErr := filepath.WalkDir(dirpath, func(p string, de fs.DirEntry, err error) error {
		if err != nil {
			return err
		}

		info, ierr := de.Info()
		if ierr != nil {
			return ierr
		}

		if !info.Mode().IsRegular() {
			return nil
		}

		rel, err := filepath.Rel(dirpath, p)
		if err != nil {
			return err
		}
		f, err := os.Open(p)
		if err != nil {
			return err
		}
		defer f.Close()

		h, err := tar.FileInfoHeader(info, "")
		if err != nil {
			return err
		}
		h.Name = rel
		if err := tw.WriteHeader(h); err != nil {
			return err
		}
		n, err := io.Copy(tw, f)
		if info.Size() != n {
			return fmt.Errorf("mismatch of size with %s", rel)
		}
		return err
	})
	closeErr := tw.Close()
	if walkErr != nil || closeErr != nil {
		Warn.Println("TarDir error:", walkErr, closeErr)
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	info, err := tmp.Stat()
	if err != nil {
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	if _, err := tmp.Seek(0, io.SeekStart); err != nil {
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/x-tar")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name + ".tar"}))
	w.Header().Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	w.WriteHeader(http.StatusOK)
	if _, err := io.Copy(w, tmp); err != nil {
		Warn.Println("TarDir write error:", err)
	}
}

func ZipDir(dirpath string, w http.ResponseWriter, name string) {
	tmp, err := os.CreateTemp("", "exatorrent-*.zip")
	if err != nil {
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	zw := zip.NewWriter(tmp)

	walkErr := filepath.WalkDir(dirpath, func(p string, de fs.DirEntry, err error) error {
		if err != nil {
			return err
		}

		info, ierr := de.Info()
		if ierr != nil {
			return ierr
		}

		if !info.Mode().IsRegular() {
			return nil
		}

		rel, err := filepath.Rel(dirpath, p)
		if err != nil {
			return err
		}
		f, err := os.Open(p)
		if err != nil {
			return err
		}
		defer f.Close()

		h, err := zip.FileInfoHeader(info)
		if err != nil {
			return err
		}

		h.Name = rel
		//h.Method = zip.Deflate

		zf, err := zw.CreateHeader(h)
		if err != nil {
			return err
		}

		n, err := io.Copy(zf, f)
		if info.Size() != n {
			return fmt.Errorf("mismatch of size with %s", rel)
		}

		return err

	})
	closeErr := zw.Close()
	if walkErr != nil || closeErr != nil {
		Warn.Println("ZipDir error:", walkErr, closeErr)
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	info, err := tmp.Stat()
	if err != nil {
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	if _, err := tmp.Seek(0, io.SeekStart); err != nil {
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name + ".zip"}))
	w.Header().Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	w.WriteHeader(http.StatusOK)
	if _, err := io.Copy(w, tmp); err != nil {
		Warn.Println("ZipDir write error:", err)
	}
}
