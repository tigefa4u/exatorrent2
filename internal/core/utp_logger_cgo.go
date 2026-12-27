//go:build cgo

package core

import (
	"log/slog"
	"os"

	utp "github.com/anacrolix/go-libutp"
)

func setupUTPLogger() {
	utp.Logger = slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
}
