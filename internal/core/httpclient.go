package core

import (
	"errors"
	"fmt"
	"net"
	"net/http"
	"syscall"
	"time"
)

var httpClient = &http.Client{Timeout: 30 * time.Second}

const userURLFetchTimeout = 30 * time.Second

// userURLHTTPClient is used for URLs supplied by authenticated users (for
// example addtorrenturl). It never uses environment proxies and refuses to
// connect to loopback, private, link-local or otherwise non-public addresses,
// including after redirects.
var userURLHTTPClient = newUserURLHTTPClient()

func newUserURLHTTPClient() *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	dialer := &net.Dialer{
		Timeout:   30 * time.Second,
		KeepAlive: 30 * time.Second,
		Control:   rejectNonPublicAddress,
	}
	transport.DialContext = dialer.DialContext
	return &http.Client{
		Timeout:   userURLFetchTimeout,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return errors.New("too many redirects")
			}
			if req.URL.Scheme != "http" && req.URL.Scheme != "https" {
				return fmt.Errorf("redirect to unsupported scheme %q", req.URL.Scheme)
			}
			return nil
		},
	}
}

func rejectNonPublicAddress(network, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	ip := net.ParseIP(host)
	if ip == nil || !isPublicIP(ip) {
		return fmt.Errorf("blocked non-public address %s", host)
	}
	return nil
}

func isPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if v4 := ip.To4(); v4 != nil {
		ip = v4
	}
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() ||
		ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() {
		return false
	}
	// 100.64.0.0/10 is shared address space (carrier-grade NAT).
	if v4 := ip.To4(); v4 != nil && v4[0] == 100 && v4[1] >= 64 && v4[1] <= 127 {
		return false
	}
	return true
}
