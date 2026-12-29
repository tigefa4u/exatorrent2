package core

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/metainfo"
)

// SpecfromURL Returns Torrent Spec from HTTP URL
func SpecfromURL(torrentURL string) (spec *torrent.TorrentSpec, reterr error) {
	return specfromURL(httpClient, torrentURL, 20<<20)
}

// specfromURL fetches a torrent file using the provided client and rejects
// responses larger than maxBytes. Errors are unwrapped from *url.Error so
// callers can log them without leaking query tokens or URL credentials.
func specfromURL(client *http.Client, torrentURL string, maxBytes int64) (spec *torrent.TorrentSpec, reterr error) {
	// TorrentSpecFromMetaInfo may panic if the info is malformed
	defer func() {
		if r := recover(); r != nil {
			reterr = fmt.Errorf("SpecfromURL: error loading spec from URL")
		}
	}()

	Info.Println("Adding Torrent from Torrent URL host", urlHostForLog(torrentURL))

	torrentURL = strings.TrimSpace(torrentURL)
	resp, err := client.Get(torrentURL)
	if err != nil {
		reterr = unwrapURLError(err)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		reterr = fmt.Errorf("SpecfromURL: unexpected HTTP status %s", resp.Status)
		return
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		reterr = err
		return
	}
	if int64(len(body)) > maxBytes {
		reterr = fmt.Errorf("SpecfromURL: torrent file exceeds %d bytes", maxBytes)
		return
	}
	info, reterr := metainfo.Load(bytes.NewReader(body))
	if reterr != nil {
		return
	}
	spec = torrent.TorrentSpecFromMetaInfo(info)
	return
}

func unwrapURLError(err error) error {
	var uerr *url.Error
	if errors.As(err, &uerr) {
		return uerr.Err
	}
	return err
}

func urlHostForLog(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return "<invalid>"
	}
	return u.Host
}

// SpecfromPath Returns Torrent Spec from File Path
func SpecfromPath(path string) (spec *torrent.TorrentSpec, reterr error) {
	// TorrentSpecFromMetaInfo may panic if the info is malformed
	defer func() {
		if r := recover(); r != nil {
			reterr = fmt.Errorf("SpecfromPath: error loading new torrent from file %s: %v+", path, r)
		}
	}()

	fi, err := os.Stat(path)

	if err != nil {
		if os.IsNotExist(err) {
			return nil, fmt.Errorf("file doesn't exist")
		}
		return nil, err
	}

	if fi.IsDir() {
		Err.Println("Directory Present instead of file")
		return nil, fmt.Errorf("directory present")
	}

	Info.Println("Getting Torrent Metainfo from File Path", path)

	info, reterr := metainfo.LoadFromFile(path)
	if reterr != nil {
		return
	}
	spec = torrent.TorrentSpecFromMetaInfo(info)
	return
}

// SpecfromBytes Returns Torrent Spec from Bytes
func SpecfromBytes(trnt []byte) (spec *torrent.TorrentSpec, reterr error) {
	// TorrentSpecFromMetaInfo may panic if the info is malformed
	defer func() {
		if r := recover(); r != nil {
			reterr = fmt.Errorf("SpecfromBytes: error loading new torrent from bytes")
		}
	}()
	Info.Println("Getting Torrent Metainfo from Torrent Bytes")
	info, reterr := metainfo.Load(bytes.NewReader(trnt))
	if reterr != nil {
		return nil, reterr
	}
	spec = torrent.TorrentSpecFromMetaInfo(info)
	return
}

// SpecfromB64String Returns Torrent Spec from Base64 Encoded Torrent File
func SpecfromB64String(trnt string) (spec *torrent.TorrentSpec, reterr error) {
	t, err := base64.StdEncoding.DecodeString(trnt)
	if err != nil {
		return nil, err
	}
	return SpecfromBytes(t)
}

// MetafromHex returns metainfo.Hash from given infohash string
func MetafromHex(infohash string) (h metainfo.Hash, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("error parsing string to InfoHash")
		}
	}()

	h = metainfo.NewHashFromHex(infohash)

	return h, nil
}

// RemTrackersSpec removes trackers from torrent.Spec
func RemTrackersSpec(spec *torrent.TorrentSpec) {
	if spec == nil {
		return
	}
	spec.Trackers = [][]string{}
}
