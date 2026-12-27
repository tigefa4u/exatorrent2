package s3

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestConfigNormalizeAndValidate(t *testing.T) {
	cfg := DefaultConfig()
	cfg.Enabled = true
	cfg.Bucket = "  my-bucket  "
	cfg.Prefix = " /exa//pieces/ "
	cfg.Guard = "version"
	cfg.Region = ""
	cfg.Normalize()
	if cfg.Bucket != "my-bucket" {
		t.Fatalf("bucket = %q", cfg.Bucket)
	}
	if cfg.Prefix != "exa/pieces" {
		t.Fatalf("prefix = %q", cfg.Prefix)
	}
	if cfg.Guard != GuardVersion {
		t.Fatalf("guard = %q", cfg.Guard)
	}
	if cfg.Region != "us-east-1" {
		t.Fatalf("region = %q", cfg.Region)
	}
	cfg.ReadCacheBytes = 0
	cfg.Normalize()
	if cfg.ReadCacheBytes != 0 {
		t.Fatalf("explicit read_cache_bytes=0 should disable the cache, got %d", cfg.ReadCacheBytes)
	}
	if err := cfg.Validate(); err != nil {
		t.Fatalf("valid config rejected: %v", err)
	}

	cfg.Enabled = false
	cfg.Bucket = ""
	cfg.Guard = GuardMode("bogus")
	if err := cfg.Validate(); err != nil {
		t.Fatalf("disabled config should not require enabled-only fields: %v", err)
	}
}

func TestConfigRejectsInvalidEnabledSettings(t *testing.T) {
	base := DefaultConfig()
	base.Enabled = true
	base.Bucket = "bucket"
	base.Normalize()

	cases := []struct {
		name   string
		mutate func(*Config)
	}{
		{"missing bucket", func(c *Config) { c.Bucket = "" }},
		{"partial credentials", func(c *Config) { c.AccessKeyID = "id" }},
		{"bad endpoint", func(c *Config) { c.Endpoint = "ftp://example" }},
		{"bad guard", func(c *Config) { c.Guard = GuardMode("magic") }},
		{"bad assembly", func(c *Config) { c.AssemblyBytes = -1 }},
		{"bad workers", func(c *Config) { c.PutWorkers = -1 }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cfg := base
			tc.mutate(&cfg)
			if err := cfg.Validate(); err == nil {
				t.Fatalf("expected validation error for %s", tc.name)
			}
		})
	}
}

func TestSaveLoadAndSecretRedaction(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, DefaultConfigFile)
	cfg := DefaultConfig()
	cfg.Enabled = true
	cfg.Endpoint = "http://127.0.0.1:9000"
	cfg.Bucket = "bucket"
	cfg.AccessKeyID = "access"
	cfg.SecretAccessKey = "super-secret"
	cfg.ArchiveAuto = true
	if err := cfg.Save(path); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if perm := info.Mode().Perm(); perm != 0600 {
		t.Fatalf("config mode = %o, want 0600", perm)
	}
	loaded, err := LoadConfig(path)
	if err != nil {
		t.Fatal(err)
	}
	if loaded.SecretAccessKey != "super-secret" || loaded.AccessKeyID != "access" {
		t.Fatalf("credentials not loaded: %+v", loaded)
	}
	if !loaded.ArchiveAuto {
		t.Fatal("archive_auto was not persisted")
	}
	public := loaded.Public()
	if public.SecretAccessKey != "" {
		t.Fatal("secret leaked in Public()")
	}
	if public.AccessKeyID != "access" {
		t.Fatal("access key should remain in public config")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), "super-secret") {
		t.Fatal("secret was not persisted to the private config file")
	}
}

func TestConfigEnvironmentOverrides(t *testing.T) {
	t.Setenv("EXAS3_ENDPOINT", "http://env-endpoint")
	t.Setenv("EXAS3_BUCKET", "env-bucket")
	t.Setenv("EXAS3_PREFIX", "/env-prefix/")
	t.Setenv("EXAS3_PATH_STYLE", "true")
	cfg, err := LoadConfig(filepath.Join(t.TempDir(), DefaultConfigFile))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Endpoint != "http://env-endpoint" || cfg.Bucket != "env-bucket" || cfg.Prefix != "env-prefix" || !cfg.PathStyle {
		t.Fatalf("env overrides not applied: %+v", cfg)
	}
}

func TestPieceAndArchiveKeyLayout(t *testing.T) {
	b := NewBackendWithAPI(Config{Prefix: "exa"}, nil)
	if got := b.PieceKey("ABCDEF", 7); got != "exa/pieces/abcdef/0000000007" {
		t.Fatalf("piece key = %q", got)
	}
	if got := b.PiecePrefix("ABCDEF"); got != "exa/pieces/abcdef/" {
		t.Fatalf("piece prefix = %q", got)
	}
	if got := b.ArchiveKey("ABCDEF", "folder/file.bin"); got != "exa/archives/abcdef/folder/file.bin" {
		t.Fatalf("archive key = %q", got)
	}
}
