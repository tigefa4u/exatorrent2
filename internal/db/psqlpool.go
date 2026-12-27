package db

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	psqlConnectTimeout = 5 * time.Second
	psqlMaxConns       = 4
)

func openPsqlPool(dburl string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(dburl)
	if err != nil {
		return nil, err
	}
	cfg.ConnConfig.ConnectTimeout = psqlConnectTimeout
	if cfg.ConnConfig.RuntimeParams == nil {
		cfg.ConnConfig.RuntimeParams = make(map[string]string)
	}
	cfg.ConnConfig.RuntimeParams["statement_timeout"] = "30000"
	cfg.MaxConns = psqlMaxConns
	ctx, cancel := context.WithTimeout(context.Background(), psqlConnectTimeout)
	defer cancel()
	return pgxpool.NewWithConfig(ctx, cfg)
}
