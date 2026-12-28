package core

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/metainfo"
)

const (
	defaultTranscodeFFmpegPath  = "ffmpeg"
	defaultTranscodeVAAPIDevice = "/dev/dri/renderD128"
	defaultTranscodeQP          = 22
	transcodeVideoFilter        = "scale=1920:1080:flags=lanczos,setsar=1,fps=30,format=nv12,hwupload"
)

var (
	errTranscodeNotH264           = errors.New("source video codec is not H.264")
	errTranscodeNotSmaller        = errors.New("H.265 output is not smaller than source")
	transcodeCtx, transcodeCancel = context.WithCancel(context.Background())
	transcodeSem                  = make(chan struct{}, 1)
	transcodeWatchMu              sync.Mutex
	transcodeWatches              = make(map[metainfo.Hash]struct{})
	transcodeVideoExtension       = map[string]struct{}{
		".mp4": {}, ".m4v": {}, ".mkv": {}, ".mov": {}, ".avi": {}, ".webm": {},
	}
)

type transcodeOptions struct {
	FFmpegPath   string
	VAAPIDevice  string
	QP           int
	DeleteSource bool
}

func currentTranscodeOptions() transcodeOptions {
	Configmu.Lock()
	defer Configmu.Unlock()
	opts := transcodeOptions{
		FFmpegPath:   Engine.Econfig.TranscodeFFmpegPath,
		VAAPIDevice:  Engine.Econfig.TranscodeVAAPIDevice,
		QP:           Engine.Econfig.TranscodeQP,
		DeleteSource: Engine.Econfig.TranscodeDeleteSource,
	}
	if opts.FFmpegPath == "" {
		opts.FFmpegPath = defaultTranscodeFFmpegPath
	}
	if opts.VAAPIDevice == "" {
		opts.VAAPIDevice = defaultTranscodeVAAPIDevice
	}
	if opts.QP == 0 {
		opts.QP = defaultTranscodeQP
	}
	return opts
}

func transcodeFFmpegArgs(input, output string, opts transcodeOptions) []string {
	return []string{
		"-hide_banner", "-loglevel", "error", "-nostdin", "-y",
		"-vaapi_device", opts.VAAPIDevice,
		"-i", input,
		"-map", "0:v:0", "-map", "0:a?", "-map", "0:s?",
		"-map_metadata", "0", "-map_chapters", "0",
		"-vf", transcodeVideoFilter,
		"-c:v", "hevc_vaapi", "-rc_mode", "CQP", "-qp", strconv.Itoa(opts.QP),
		"-c:a", "copy", "-c:s", "copy",
		output,
	}
}

func resolveFFprobe(ffmpegPath string) string {
	dir := filepath.Dir(ffmpegPath)
	if dir != "." && dir != "" {
		candidate := filepath.Join(dir, "ffprobe")
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate
		}
	}
	return "ffprobe"
}

func probeVideoCodec(ctx context.Context, ffprobe, path string) (string, error) {
	cmd := exec.CommandContext(ctx, ffprobe,
		"-v", "error",
		"-select_streams", "v:0",
		"-show_entries", "stream=codec_name",
		"-of", "default=noprint_wrappers=1:nokey=1",
		path,
	)
	out, err := cmd.Output()
	if err != nil {
		return "", err
	}
	codec := strings.ToLower(strings.TrimSpace(string(out)))
	if codec == "" {
		return "", errors.New("no video stream found")
	}
	return codec, nil
}

func probeDuration(ctx context.Context, ffprobe, path string) (float64, error) {
	cmd := exec.CommandContext(ctx, ffprobe,
		"-v", "error",
		"-show_entries", "format=duration",
		"-of", "default=noprint_wrappers=1:nokey=1",
		path,
	)
	out, err := cmd.Output()
	if err != nil {
		return 0, err
	}
	raw := strings.TrimSpace(string(out))
	if raw == "" || raw == "N/A" {
		return 0, nil
	}
	return strconv.ParseFloat(raw, 64)
}

func durationTolerance(sourceDuration float64) float64 {
	if sourceDuration <= 0 {
		return 1
	}
	return math.Max(1, math.Min(5, sourceDuration*0.01))
}

func runLoggedCommand(ctx context.Context, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if len(msg) > 500 {
			msg = msg[len(msg)-500:]
		}
		if msg == "" {
			return fmt.Errorf("%s failed: %w", filepath.Base(name), err)
		}
		return fmt.Errorf("%s failed: %w: %s", filepath.Base(name), err, msg)
	}
	return nil
}

// transcodeFile encodes src to dst as H.265 MKV using the configured VAAPI
// profile. The temporary output is verified for codec, duration, and size
// before it is promoted to dst. dst is never overwritten.
func transcodeFile(ctx context.Context, opts transcodeOptions, src, dst string) (int64, error) {
	select {
	case transcodeSem <- struct{}{}:
		defer func() { <-transcodeSem }()
	case <-ctx.Done():
		return 0, ctx.Err()
	}

	srcInfo, err := os.Stat(src)
	if err != nil {
		return 0, err
	}
	if srcInfo.IsDir() || srcInfo.Size() <= 0 {
		return 0, errors.New("source is not a non-empty file")
	}
	if _, err := os.Stat(dst); err == nil {
		return 0, os.ErrExist
	}

	ffprobe := resolveFFprobe(opts.FFmpegPath)
	codec, err := probeVideoCodec(ctx, ffprobe, src)
	if err != nil {
		return 0, fmt.Errorf("probe source: %w", err)
	}
	if codec != "h264" {
		return 0, errTranscodeNotH264
	}
	srcDuration, _ := probeDuration(ctx, ffprobe, src)

	tmp := strings.TrimSuffix(dst, filepath.Ext(dst)) + ".tmp.mkv"
	_ = os.Remove(tmp)

	if err := runLoggedCommand(ctx, opts.FFmpegPath, transcodeFFmpegArgs(src, tmp, opts)...); err != nil {
		_ = os.Remove(tmp)
		return 0, err
	}

	cleanup := func() { _ = os.Remove(tmp) }

	tmpInfo, err := os.Stat(tmp)
	if err != nil || tmpInfo.IsDir() || tmpInfo.Size() <= 0 {
		cleanup()
		if err != nil {
			return 0, fmt.Errorf("verify output: %w", err)
		}
		return 0, errors.New("verify output: empty file")
	}

	outCodec, err := probeVideoCodec(ctx, ffprobe, tmp)
	if err != nil {
		cleanup()
		return 0, fmt.Errorf("verify output codec: %w", err)
	}
	if outCodec != "hevc" {
		cleanup()
		return 0, fmt.Errorf("verify output codec: got %q, want hevc", outCodec)
	}

	if srcDuration > 0 {
		outDuration, err := probeDuration(ctx, ffprobe, tmp)
		if err != nil {
			cleanup()
			return 0, fmt.Errorf("verify output duration: %w", err)
		}
		if outDuration <= 0 || math.Abs(outDuration-srcDuration) > durationTolerance(srcDuration) {
			cleanup()
			return 0, fmt.Errorf("verify output duration: source %.2fs, output %.2fs", srcDuration, outDuration)
		}
	}

	if tmpInfo.Size() >= srcInfo.Size() {
		cleanup()
		return 0, errTranscodeNotSmaller
	}

	if err := os.Rename(tmp, dst); err != nil {
		cleanup()
		return 0, fmt.Errorf("promote output: %w", err)
	}

	if opts.DeleteSource {
		if err := os.Remove(src); err != nil {
			Warn.Println("transcode: unable to delete source", src, err)
		}
	}
	return srcInfo.Size() - tmpInfo.Size(), nil
}

func transcodeOwner(infohash metainfo.Hash, fallback string) string {
	if fallback != "" {
		return fallback
	}
	if Engine.TorDb == nil {
		return ""
	}
	rec, err := Engine.TorDb.GetTorrent(infohash)
	if err != nil || rec == nil {
		return ""
	}
	return rec.Owner
}

// watchAutoTranscode runs after a local torrent completes when automatic
// H.265 transcoding is enabled. It does not depend on the completion webhook
// settings.
func watchAutoTranscode(infohash metainfo.Hash, t *torrent.Torrent, user string) {
	if t == nil || !Engine.Econfig.GetTOC() || Engine.S3.IsRemote(infohash) {
		return
	}
	transcodeWatchMu.Lock()
	if _, ok := transcodeWatches[infohash]; ok {
		transcodeWatchMu.Unlock()
		return
	}
	transcodeWatches[infohash] = struct{}{}
	transcodeWatchMu.Unlock()

	go func() {
		defer func() {
			transcodeWatchMu.Lock()
			delete(transcodeWatches, infohash)
			transcodeWatchMu.Unlock()
			if r := recover(); r != nil {
				Warn.Println("transcode watcher panic:", r)
			}
		}()
		select {
		case <-t.Complete().On():
		case <-t.Closed():
			return
		}
		if !Engine.Econfig.GetTOC() || Engine.S3.IsRemote(infohash) {
			return
		}
		transcodeTorrent(infohash, t, user)
	}()
}

func transcodeTorrent(infohash metainfo.Hash, t *torrent.Torrent, user string) {
	if t == nil || t.Info() == nil {
		return
	}
	opts := currentTranscodeOptions()
	owner := transcodeOwner(infohash, user)
	ihs := infohash.HexString()
	root := filepath.Join(Dirconfig.TrntDir, ihs)

	for _, f := range t.Files() {
		if f == nil {
			continue
		}
		rel, ok := cleanTorrentRelPath(f.Path())
		if !ok || rel == "" {
			continue
		}
		if _, ok := transcodeVideoExtension[strings.ToLower(filepath.Ext(rel))]; !ok {
			continue
		}
		src, err := joinWithinRoot(root, rel)
		if err != nil {
			Warn.Println("transcode: invalid source path", f.Path(), err)
			continue
		}
		info, err := os.Stat(src)
		if err != nil || info.IsDir() || info.Size() == 0 {
			continue
		}
		dst := strings.TrimSuffix(src, filepath.Ext(src)) + ".x265.mkv"
		if _, err := os.Stat(dst); err == nil {
			Info.Println("transcode: output already exists, skipping", dst)
			continue
		}

		MainHub.SendMsgU(owner, "nfn", ihs, "info", "Transcoding "+rel+" to H.265")
		Info.Println("transcode: starting", rel, "for torrent", ihs)
		saved, err := transcodeFile(transcodeCtx, opts, src, dst)
		if errors.Is(err, errTranscodeNotH264) {
			Info.Println("transcode: skipping non-H.264 video", rel)
			continue
		}
		if errors.Is(err, os.ErrExist) {
			Info.Println("transcode: output already exists, skipping", dst)
			continue
		}
		if err != nil {
			Warn.Println("transcode: failed for", rel, ":", err)
			MainHub.SendMsgU(owner, "nfn", ihs, "error", "Transcoding failed for "+rel+": "+err.Error())
			continue
		}
		Info.Printf("transcode: %s -> %s (saved %d bytes)\n", rel, filepath.Base(dst), saved)
		MainHub.SendMsgU(owner, "nfn", ihs, "success", fmt.Sprintf("Transcoded %s to H.265 (saved %.1f MB)", rel, float64(saved)/(1024*1024)))
	}
}
