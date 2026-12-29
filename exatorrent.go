package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/tigefa4u/exatorrent2/internal/core"
	"github.com/tigefa4u/exatorrent2/internal/web"
)

func main() {
	core.Initialize()

	mux := http.NewServeMux()
	mux.HandleFunc("/api/socket", core.SocketAPI)
	mux.HandleFunc("/api/auth", core.AuthCheck)
	mux.HandleFunc("/api/nostr/auth", core.NostrAuth)
	mux.HandleFunc("/api/nostr/profile", core.NostrProfileAPI)
	mux.HandleFunc("/api/nostr/torrents", core.NostrTorrentsAPI)
	mux.HandleFunc("/api/rates", core.CurrencyRatesAPI)
	mux.HandleFunc("/api/rates/idr", core.CurrencyRatesAPI)
	mux.HandleFunc("/api/logout", core.Logout)
	mux.HandleFunc("/relay", core.NostrRelay)
	mux.HandleFunc("/blossom/", core.Blossom)
	mux.HandleFunc("/blossom", core.Blossom)
	mux.HandleFunc("/api/stream/", core.StreamFile)
	mux.HandleFunc("/api/torrent/", core.TorrentServe)
	mux.HandleFunc("/api/rss", core.NyaaRSS)
	mux.HandleFunc("/api/jackett/config", core.JackettConfig)
	mux.HandleFunc("/api/jackett/search", core.JackettSearch)
	mux.HandleFunc("/api/jackett/download", core.JackettDownload)
	mux.Handle("/", web.FrontEndHandler)

	srv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       2 * time.Minute,
	}

	var (
		ln  net.Listener
		err error
	)
	if core.Flagconfig.UnixSocket != "" {
		core.Info.Println("Starting server at Path (Unix Socket)", core.Flagconfig.UnixSocket)
		ln, err = net.Listen("unix", core.Flagconfig.UnixSocket)
	} else {
		core.Info.Println("Starting server on", core.Flagconfig.ListenAddress)
		ln, err = net.Listen("tcp", core.Flagconfig.ListenAddress)
	}
	if err != nil {
		core.Err.Println("Failed listening:", err)
		core.Shutdown()
		os.Exit(1)
	}

	useTLS := core.Flagconfig.TLSCertPath != "" && core.Flagconfig.TLSKeyPath != ""
	if useTLS {
		core.Info.Println("Serving the HTTPS with TLS Cert ", core.Flagconfig.TLSCertPath, " and TLS Key", core.Flagconfig.TLSKeyPath)
	}
	errCh := make(chan error, 1)
	go func() {
		if useTLS {
			errCh <- srv.ServeTLS(ln, core.Flagconfig.TLSCertPath, core.Flagconfig.TLSKeyPath)
		} else {
			errCh <- srv.Serve(ln)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGHUP, syscall.SIGINT, syscall.SIGTERM, syscall.SIGQUIT)
	defer signal.Stop(sigCh)

	select {
	case sig := <-sigCh:
		core.Warn.Println("Caught Signal:", sig)
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(ctx); err != nil {
			core.Warn.Println("HTTP server shutdown error:", err)
			_ = srv.Close()
		}
		core.Shutdown()
	case err := <-errCh:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			core.Err.Println("HTTP server error:", err)
			core.Shutdown()
			os.Exit(1)
		}
		core.Shutdown()
	}
}
