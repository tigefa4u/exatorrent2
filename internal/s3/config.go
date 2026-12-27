package s3

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
)

// DefaultConfigFile is the file name stored under the exatorrent config
// directory. It contains credentials and is written with mode 0600.
const DefaultConfigFile = "s3config.json"

type GuardMode string

const (
	GuardStableEtag GuardMode = "StableEtag"
	GuardVersion    GuardMode = "Version"
)

// Config controls the optional S3-compatible backend. Enabled turns on the
// S3 backend; Mode B (remote pieces) is selected per torrent through the add
// API, while Mode A (archive/offload) is an independent opt-in action.
type Config struct {
	Enabled   bool   `json:"enabled"`
	Endpoint  string `json:"endpoint"`
	Region    string `json:"region"`
	Bucket    string `json:"bucket"`
	Prefix    string `json:"prefix"`
	PathStyle bool   `json:"path_style"`

	// AccessKeyID and SecretAccessKey are optional. When empty, the AWS SDK
	// default credential chain (environment, shared files, web identity or
	// instance role) is used. SecretAccessKey is write-only through the API.
	AccessKeyID     string `json:"access_key_id,omitempty"`
	SecretAccessKey string `json:"secret_access_key,omitempty"`

	Guard          GuardMode `json:"guard"`
	AssemblyBytes  int64     `json:"assembly_bytes"`
	ReadCacheBytes int64     `json:"read_cache_bytes"`
	ReadWindow     int       `json:"read_window"`
	GetWorkers     int       `json:"get_workers"`
	PutWorkers     int       `json:"put_workers"`

	// Mode A archive/offload options.
	ArchiveAuto bool `json:"archive_auto"`
}

func DefaultConfig() Config {
	return Config{
		Region:         "us-east-1",
		Guard:          GuardStableEtag,
		AssemblyBytes:  256 << 20,
		ReadCacheBytes: 128 << 20,
		ReadWindow:     4,
		GetWorkers:     32,
		PutWorkers:     32,
	}
}

func (c Config) Clone() Config {
	return c
}

func (c Config) Public() Config {
	c.SecretAccessKey = ""
	return c
}

func (c *Config) Normalize() {
	defaults := DefaultConfig()
	c.Endpoint = strings.TrimRight(strings.TrimSpace(c.Endpoint), "/")
	c.Region = strings.TrimSpace(c.Region)
	if c.Region == "" {
		c.Region = defaults.Region
	}
	c.Bucket = strings.TrimSpace(c.Bucket)
	c.AccessKeyID = strings.TrimSpace(c.AccessKeyID)
	c.SecretAccessKey = strings.TrimSpace(c.SecretAccessKey)

	prefix := strings.ReplaceAll(strings.TrimSpace(c.Prefix), "\\", "/")
	prefix = path.Clean("/" + prefix)
	if prefix == "/" || prefix == "." {
		prefix = ""
	} else {
		prefix = strings.Trim(prefix, "/")
	}
	c.Prefix = prefix

	switch strings.ToLower(strings.TrimSpace(string(c.Guard))) {
	case "", "stableetag", "stable-etag", "etag":
		c.Guard = GuardStableEtag
	case "version", "versionid", "version-id":
		c.Guard = GuardVersion
	}

	if c.AssemblyBytes == 0 {
		c.AssemblyBytes = defaults.AssemblyBytes
	}
	if c.ReadWindow == 0 {
		c.ReadWindow = defaults.ReadWindow
	}
	if c.GetWorkers == 0 {
		c.GetWorkers = defaults.GetWorkers
	}
	if c.PutWorkers == 0 {
		c.PutWorkers = defaults.PutWorkers
	}
}

func (c Config) Validate() error {
	if !c.Enabled {
		return nil
	}
	if c.Bucket == "" {
		return errors.New("s3: bucket is required when S3 is enabled")
	}
	if c.Region == "" {
		return errors.New("s3: region is required")
	}
	if c.Endpoint != "" {
		u, err := url.Parse(c.Endpoint)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return fmt.Errorf("s3: invalid endpoint %q", c.Endpoint)
		}
	}
	if (c.AccessKeyID == "") != (c.SecretAccessKey == "") {
		return errors.New("s3: access_key_id and secret_access_key must be configured together")
	}
	if c.Guard != GuardStableEtag && c.Guard != GuardVersion {
		return fmt.Errorf("s3: invalid guard %q (use StableEtag or Version)", c.Guard)
	}
	if c.AssemblyBytes <= 0 {
		return errors.New("s3: assembly_bytes must be positive")
	}
	if c.ReadCacheBytes < 0 {
		return errors.New("s3: read_cache_bytes must not be negative")
	}
	if c.ReadWindow <= 0 || c.GetWorkers <= 0 || c.PutWorkers <= 0 {
		return errors.New("s3: read_window, get_workers and put_workers must be positive")
	}
	return nil
}

// ApplyEnv applies deployment overrides. Standard AWS credential variables
// are handled by the AWS SDK; EXAS3_* only overrides non-secret routing.
func (c Config) ApplyEnv() Config {
	if v, ok := os.LookupEnv("EXAS3_ENDPOINT"); ok {
		c.Endpoint = v
	}
	if v, ok := os.LookupEnv("EXAS3_REGION"); ok {
		c.Region = v
	}
	if v, ok := os.LookupEnv("EXAS3_BUCKET"); ok {
		c.Bucket = v
	}
	if v, ok := os.LookupEnv("EXAS3_PREFIX"); ok {
		c.Prefix = v
	}
	if v, ok := os.LookupEnv("EXAS3_PATH_STYLE"); ok {
		if b, err := strconv.ParseBool(v); err == nil {
			c.PathStyle = b
		}
	}
	return c
}

func LoadConfig(path string) (Config, error) {
	cfg := DefaultConfig()
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			cfg.Normalize()
			cfg = cfg.ApplyEnv()
			cfg.Normalize()
			return cfg, nil
		}
		return cfg, err
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		return cfg, fmt.Errorf("s3: parse %s: %w", path, err)
	}
	cfg.Normalize()
	cfg = cfg.ApplyEnv()
	cfg.Normalize()
	return cfg, nil
}

func (c Config) Save(path string) error {
	c.Normalize()
	if err := c.Validate(); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	data, err := json.MarshalIndent(c, "", "\t")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".s3config-*.json")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if err := tmp.Chmod(0600); err != nil {
		_ = tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, path)
}
