package core

import (
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIsPublicIP(t *testing.T) {
	tests := []struct {
		ip   string
		want bool
	}{
		{"8.8.8.8", true},
		{"1.1.1.1", true},
		{"2606:4700:4700::1111", true},
		{"127.0.0.1", false},
		{"10.0.0.1", false},
		{"172.16.0.1", false},
		{"192.168.1.1", false},
		{"169.254.169.254", false},
		{"100.64.0.1", false},
		{"0.0.0.0", false},
		{"::1", false},
		{"fc00::1", false},
		{"fe80::1", false},
	}
	for _, tc := range tests {
		if got := isPublicIP(net.ParseIP(tc.ip)); got != tc.want {
			t.Errorf("isPublicIP(%s) = %v, want %v", tc.ip, got, tc.want)
		}
	}
	if isPublicIP(nil) {
		t.Error("isPublicIP(nil) = true, want false")
	}
}

func TestUserURLHTTPClientBlocksLoopback(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("ok"))
	}))
	defer srv.Close()

	if _, err := userURLHTTPClient.Get(srv.URL); err == nil {
		t.Fatal("guarded client fetched a loopback address")
	}
	// The trusted client used for configured URLs must remain able to reach it.
	resp, err := httpClient.Get(srv.URL)
	if err != nil {
		t.Fatalf("trusted client could not fetch loopback: %v", err)
	}
	_ = resp.Body.Close()
}

func TestTorrentURLFetchSlotsAreBounded(t *testing.T) {
	acquired := 0
	for i := 0; i < maxConcurrentTorrentURLFetches; i++ {
		if !acquireTorrentURLFetchSlot() {
			t.Fatalf("slot %d was rejected before the limit", i+1)
		}
		acquired++
	}
	defer func() {
		for i := 0; i < acquired; i++ {
			releaseTorrentURLFetchSlot()
		}
	}()
	if acquireTorrentURLFetchSlot() {
		releaseTorrentURLFetchSlot()
		t.Fatal("accepted a fetch beyond the concurrency limit")
	}
}

func TestSpecfromURLRejectsOversizedBody(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(strings.Repeat("x", 64)))
	}))
	defer srv.Close()

	_, err := specfromURL(httpClient, srv.URL, 32)
	if err == nil || !strings.Contains(err.Error(), "exceeds") {
		t.Fatalf("error = %v, want size limit error", err)
	}
}
