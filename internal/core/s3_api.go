package core

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"time"

	"github.com/tigefa4u/exatorrent2/internal/s3"
)

type S3ConfigView struct {
	s3.Config
	SecretAccessKeySet bool `json:"secret_access_key_set"`
	Ready              bool `json:"ready"`
	RemoteTorrents     int  `json:"remote_torrents"`
	RestartRequired    bool `json:"restart_required"`
}

type S3Status struct {
	Ready          bool `json:"ready"`
	RemoteTorrents int  `json:"remote_torrents"`
}

func s3ConfigPath() string {
	return filepath.Join(Dirconfig.ConfigDir, s3.DefaultConfigFile)
}

func GetS3ConfigView() (S3ConfigView, error) {
	saved, err := s3.LoadConfig(s3ConfigPath())
	if err != nil {
		return S3ConfigView{}, err
	}
	view := S3ConfigView{
		Config:             saved.Public(),
		SecretAccessKeySet: saved.SecretAccessKey != "",
		Ready:              Engine.S3.Ready(),
		RemoteTorrents:     Engine.S3.RemoteCount(),
		RestartRequired:    !reflect.DeepEqual(saved, Engine.S3.Config),
	}
	return view, nil
}

func S3StatusView() S3Status {
	return S3Status{
		Ready:          Engine.S3.Ready(),
		RemoteTorrents: Engine.S3.RemoteCount(),
	}
}

// decodeS3Config decodes a full or partial JSON config. Missing fields keep
// the saved value, and an empty secret with the same access key preserves the
// stored secret so the UI never has to round-trip credentials.
func decodeS3Config(data []byte) (s3.Config, error) {
	saved, err := s3.LoadConfig(s3ConfigPath())
	if err != nil {
		return s3.Config{}, err
	}
	cfg := saved
	if len(data) > 0 {
		if err := json.Unmarshal(data, &cfg); err != nil {
			return s3.Config{}, fmt.Errorf("invalid S3 config: %w", err)
		}
	}
	if cfg.SecretAccessKey == "" && cfg.AccessKeyID != "" && cfg.AccessKeyID == saved.AccessKeyID {
		cfg.SecretAccessKey = saved.SecretAccessKey
	}
	cfg.Normalize()
	if err := cfg.Validate(); err != nil {
		return s3.Config{}, err
	}
	return cfg, nil
}

// SaveS3Config persists a submitted config. Runtime backend changes take
// effect after restart so an in-use remote torrent never switches endpoint
// underneath its storage. Callers can detect this through RestartRequired.
func SaveS3Config(data []byte) (S3ConfigView, error) {
	cfg, err := decodeS3Config(data)
	if err != nil {
		return S3ConfigView{}, err
	}
	if err := cfg.Save(s3ConfigPath()); err != nil {
		return S3ConfigView{}, err
	}
	view, err := GetS3ConfigView()
	if err != nil {
		return S3ConfigView{}, err
	}
	if view.RestartRequired {
		Info.Println("S3 configuration updated; restart required to apply runtime changes")
	} else {
		Info.Println("S3 configuration updated")
	}
	return view, nil
}

func TestS3Config(ctx context.Context, data []byte) error {
	cfg, err := decodeS3Config(data)
	if err != nil {
		return err
	}
	// Testing should work even if the admin has not enabled S3 yet.
	cfg.Enabled = true
	backend, err := s3.NewBackend(ctx, cfg)
	if err != nil {
		return err
	}
	return backend.Test(ctx)
}

// SetS3ConfigForTests replaces the saved config without touching runtime
// state. It is intentionally unexported to keep admin behavior explicit.
func saveS3ConfigRaw(cfg s3.Config) error {
	if err := os.MkdirAll(Dirconfig.ConfigDir, 0700); err != nil {
		return err
	}
	return cfg.Save(s3ConfigPath())
}

func testS3ConfigWithTimeout(data []byte) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	return TestS3Config(ctx, data)
}
