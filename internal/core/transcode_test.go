package core

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"testing"
)

func TestTranscodeFFmpegArgs(t *testing.T) {
	opts := transcodeOptions{
		FFmpegPath:  "ffmpeg",
		VAAPIDevice: "/dev/dri/renderD128",
		QP:          22,
	}
	got := transcodeFFmpegArgs("/in/movie.mp4", "/in/movie.x265.tmp.mkv", opts)
	want := []string{
		"-hide_banner", "-loglevel", "error", "-nostdin", "-y",
		"-vaapi_device", "/dev/dri/renderD128",
		"-i", "/in/movie.mp4",
		"-map", "0:v:0", "-map", "0:a?", "-map", "0:s?",
		"-map_metadata", "0", "-map_chapters", "0",
		"-vf", "scale=1920:1080:flags=lanczos,setsar=1,fps=30,format=nv12,hwupload",
		"-c:v", "hevc_vaapi", "-rc_mode", "CQP", "-qp", "22",
		"-c:a", "copy", "-c:s", "copy",
		"/in/movie.x265.tmp.mkv",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("args mismatch:\n got %q\nwant %q", got, want)
	}
}

func TestEngConfigTranscodeDefaultsAndValidation(t *testing.T) {
	ec := EngConfig{TrackerRefresh: 60, SRRefresh: 150}
	ec.Normalize()
	if ec.TranscodeFFmpegPath != "ffmpeg" || ec.TranscodeVAAPIDevice != "/dev/dri/renderD128" || ec.TranscodeQP != 22 {
		t.Fatalf("unexpected transcode defaults: %+v", ec)
	}
	if err := ec.Validate(); err != nil {
		t.Fatalf("default transcode config invalid: %v", err)
	}

	ec.TranscodeQP = 52
	if err := ec.Validate(); err == nil {
		t.Fatal("QP 52 validated")
	}
	ec.TranscodeQP = 22
	ec.TranscodeOnComplete = true
	ec.TranscodeFFmpegPath = "  "
	if err := ec.Validate(); err == nil {
		t.Fatal("empty ffmpeg path validated with transcode enabled")
	}
	ec.TranscodeFFmpegPath = "ffmpeg"
	ec.TranscodeVAAPIDevice = "  "
	if err := ec.Validate(); err == nil {
		t.Fatal("empty VAAPI device validated with transcode enabled")
	}
}

func writeFakeTranscodeTools(t *testing.T, dir, srcCodec, outCodec, srcDuration, outDuration string, outSize int) string {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("fake ffmpeg/ffprobe are POSIX shell scripts")
	}
	ffmpeg := filepath.Join(dir, "ffmpeg")
	ffprobe := filepath.Join(dir, "ffprobe")
	ffmpegScript := fmt.Sprintf(`#!/bin/sh
for last; do :; done
head -c %d /dev/zero > "$last"
`, outSize)
	ffprobeScript := fmt.Sprintf(`#!/bin/sh
for last; do :; done
case "$*" in
  *stream=codec_name*)
    case "$last" in
      *.x265.mkv|*.x265.tmp.mkv) echo %s ;;
      *) echo %s ;;
    esac ;;
  *format=duration*)
    case "$last" in
      *.x265.mkv|*.x265.tmp.mkv) echo %s ;;
      *) echo %s ;;
    esac ;;
esac
`, outCodec, srcCodec, outDuration, srcDuration)
	if err := os.WriteFile(ffmpeg, []byte(ffmpegScript), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(ffprobe, []byte(ffprobeScript), 0o755); err != nil {
		t.Fatal(err)
	}
	return ffmpeg
}

func setupTranscodeSource(t *testing.T, size int) (dir, src, dst string) {
	t.Helper()
	dir = t.TempDir()
	src = filepath.Join(dir, "movie.mp4")
	dst = filepath.Join(dir, "movie.x265.mkv")
	if err := os.WriteFile(src, make([]byte, size), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir, src, dst
}

func TestTranscodeFileSuccessAndPromotion(t *testing.T) {
	dir, src, dst := setupTranscodeSource(t, 100)
	ffmpeg := writeFakeTranscodeTools(t, dir, "h264", "hevc", "10.0", "10.0", 50)
	opts := transcodeOptions{FFmpegPath: ffmpeg, VAAPIDevice: "/dev/dri/renderD128", QP: 22}

	saved, err := transcodeFile(context.Background(), opts, src, dst)
	if err != nil {
		t.Fatalf("transcodeFile: %v", err)
	}
	if saved != 50 {
		t.Fatalf("saved = %d, want 50", saved)
	}
	info, err := os.Stat(dst)
	if err != nil || info.Size() != 50 {
		t.Fatalf("output stat = %v, %v", info, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "movie.x265.tmp.mkv")); !os.IsNotExist(err) {
		t.Fatalf("temporary output was not removed: %v", err)
	}
	if _, err := os.Stat(src); err != nil {
		t.Fatalf("source removed with DeleteSource=false: %v", err)
	}
	if _, err := transcodeFile(context.Background(), opts, src, dst); !errors.Is(err, os.ErrExist) {
		t.Fatalf("second transcode error = %v, want os.ErrExist", err)
	}
}

func TestTranscodeFileDeletesSourceWhenEnabled(t *testing.T) {
	dir, src, dst := setupTranscodeSource(t, 100)
	ffmpeg := writeFakeTranscodeTools(t, dir, "h264", "hevc", "10.0", "10.0", 50)
	opts := transcodeOptions{FFmpegPath: ffmpeg, VAAPIDevice: "/dev/dri/renderD128", QP: 22, DeleteSource: true}

	if _, err := transcodeFile(context.Background(), opts, src, dst); err != nil {
		t.Fatalf("transcodeFile: %v", err)
	}
	if _, err := os.Stat(src); !os.IsNotExist(err) {
		t.Fatalf("source still exists with DeleteSource=true: %v", err)
	}
	if _, err := os.Stat(dst); err != nil {
		t.Fatalf("output missing: %v", err)
	}
}

func TestTranscodeFileSkipsNonH264(t *testing.T) {
	dir, src, dst := setupTranscodeSource(t, 100)
	ffmpeg := writeFakeTranscodeTools(t, dir, "vp9", "hevc", "10.0", "10.0", 50)
	opts := transcodeOptions{FFmpegPath: ffmpeg, VAAPIDevice: "/dev/dri/renderD128", QP: 22}

	if _, err := transcodeFile(context.Background(), opts, src, dst); !errors.Is(err, errTranscodeNotH264) {
		t.Fatalf("error = %v, want errTranscodeNotH264", err)
	}
	if _, err := os.Stat(dst); !os.IsNotExist(err) {
		t.Fatalf("unexpected output for non-H.264 source: %v", err)
	}
}

func TestTranscodeFileRejectsLargerOutput(t *testing.T) {
	dir, src, dst := setupTranscodeSource(t, 100)
	ffmpeg := writeFakeTranscodeTools(t, dir, "h264", "hevc", "10.0", "10.0", 100)
	opts := transcodeOptions{FFmpegPath: ffmpeg, VAAPIDevice: "/dev/dri/renderD128", QP: 22}

	if _, err := transcodeFile(context.Background(), opts, src, dst); !errors.Is(err, errTranscodeNotSmaller) {
		t.Fatalf("error = %v, want errTranscodeNotSmaller", err)
	}
	if _, err := os.Stat(dst); !os.IsNotExist(err) {
		t.Fatalf("larger output was promoted: %v", err)
	}
	if _, err := os.Stat(src); err != nil {
		t.Fatalf("source removed after failed guard: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "movie.x265.tmp.mkv")); !os.IsNotExist(err) {
		t.Fatalf("temporary output left behind: %v", err)
	}
}

func TestTranscodeFileRejectsWrongCodecAndDuration(t *testing.T) {
	t.Run("wrong codec", func(t *testing.T) {
		dir, src, dst := setupTranscodeSource(t, 100)
		ffmpeg := writeFakeTranscodeTools(t, dir, "h264", "h264", "10.0", "10.0", 50)
		opts := transcodeOptions{FFmpegPath: ffmpeg, VAAPIDevice: "/dev/dri/renderD128", QP: 22}
		_, err := transcodeFile(context.Background(), opts, src, dst)
		if err == nil || errors.Is(err, errTranscodeNotH264) {
			t.Fatalf("error = %v, want output codec verification failure", err)
		}
		if _, statErr := os.Stat(dst); !os.IsNotExist(statErr) {
			t.Fatalf("invalid output was promoted: %v", statErr)
		}
	})
	t.Run("wrong duration", func(t *testing.T) {
		dir, src, dst := setupTranscodeSource(t, 100)
		ffmpeg := writeFakeTranscodeTools(t, dir, "h264", "hevc", "10.0", "1.0", 50)
		opts := transcodeOptions{FFmpegPath: ffmpeg, VAAPIDevice: "/dev/dri/renderD128", QP: 22}
		_, err := transcodeFile(context.Background(), opts, src, dst)
		if err == nil {
			t.Fatal("truncated output was accepted")
		}
		if _, statErr := os.Stat(dst); !os.IsNotExist(statErr) {
			t.Fatalf("truncated output was promoted: %v", statErr)
		}
	})
}
