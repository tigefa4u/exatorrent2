//go:build cgo

package core

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"github.com/tigefa4u/exatorrent2/internal/db"
)

func setupAuthTestUser(t *testing.T) *db.Sqlite3UserDb {
	t.Helper()
	dir := t.TempDir()
	udb := &db.Sqlite3UserDb{}
	udb.Open(filepath.Join(dir, "user.db"))
	if err := udb.Add("aliceuser", "password123", 0); err != nil {
		udb.Close()
		t.Fatal(err)
	}
	old := Engine.UDb
	Engine.UDb = udb
	t.Cleanup(func() {
		udb.Close()
		Engine.UDb = old
	})
	return udb
}

func authRequest(t *testing.T, method, target string, body string) *http.Request {
	t.Helper()
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	return req
}

func TestAuthCheckSetsHttpOnlySessionCookie(t *testing.T) {
	setupAuthTestUser(t)
	rec := httptest.NewRecorder()
	req := authRequest(t, http.MethodPost, "http://example.com/api/auth", `{"data1":"aliceuser","data2":"password123"}`)
	AuthCheck(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("AuthCheck = %d, want 200", rec.Code)
	}
	res := rec.Result()
	defer res.Body.Close()
	var cookie *http.Cookie
	for _, c := range res.Cookies() {
		if c.Name == "session_token" {
			cookie = c
		}
	}
	if cookie == nil {
		t.Fatal("session_token cookie was not set")
	}
	if !cookie.HttpOnly || cookie.SameSite != http.SameSiteStrictMode || cookie.MaxAge <= 0 {
		t.Fatalf("cookie flags = HttpOnly:%v SameSite:%v MaxAge:%d", cookie.HttpOnly, cookie.SameSite, cookie.MaxAge)
	}
	if cookie.Secure {
		t.Fatal("HTTP request received Secure cookie")
	}
	var body map[string]any
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if _, exists := body["session"]; exists {
		t.Fatalf("auth response exposes session: %v", body)
	}
	if body["usertype"] != "user" {
		t.Fatalf("usertype = %v, want user", body["usertype"])
	}
}

func TestAuthCookieSecureOverTLS(t *testing.T) {
	setupAuthTestUser(t)
	rec := httptest.NewRecorder()
	req := authRequest(t, http.MethodPost, "https://example.com/api/auth", `{"data1":"aliceuser","data2":"password123"}`)
	req.TLS = &tls.ConnectionState{}
	AuthCheck(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("AuthCheck = %d, want 200", rec.Code)
	}
	found := false
	for _, c := range rec.Result().Cookies() {
		if c.Name == "session_token" {
			found = true
			if !c.Secure {
				t.Fatal("TLS request did not receive Secure cookie")
			}
		}
	}
	if !found {
		t.Fatal("session_token cookie was not set")
	}
}

func TestAuthRejectsExpiredAndQuerySessionTokens(t *testing.T) {
	udb := setupAuthTestUser(t)
	if err := udb.SetToken("aliceuser", "expired-session", time.Now().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	req := authRequest(t, http.MethodGet, "http://example.com/api/auth", "")
	req.AddCookie(&http.Cookie{Name: "session_token", Value: "expired-session"})
	AuthCheck(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expired cookie status = %d, want 401", rec.Code)
	}

	if err := udb.SetToken("aliceuser", "valid-session", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	rec = httptest.NewRecorder()
	req = authRequest(t, http.MethodGet, "http://example.com/api/auth?token=valid-session", "")
	AuthCheck(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("query session token status = %d, want 401", rec.Code)
	}
}

func TestLogoutClearsCookieAndInvalidatesToken(t *testing.T) {
	udb := setupAuthTestUser(t)
	const token = "logout-session"
	if err := udb.SetToken("aliceuser", token, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	req := authRequest(t, http.MethodPost, "http://example.com/api/logout", "")
	req.AddCookie(&http.Cookie{Name: "session_token", Value: token})
	Logout(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("Logout = %d, want 204", rec.Code)
	}
	found := false
	for _, c := range rec.Result().Cookies() {
		if c.Name == "session_token" {
			found = true
			if c.MaxAge >= 0 || !c.HttpOnly {
				t.Fatalf("logout cookie = MaxAge:%d HttpOnly:%v", c.MaxAge, c.HttpOnly)
			}
		}
	}
	if !found {
		t.Fatal("logout did not clear session cookie")
	}
	if _, _, err := udb.ValidateToken(token); err == nil {
		t.Fatal("session token still valid after logout")
	}
}

func TestAuthCheckRejectsBadJSONBody(t *testing.T) {
	rec := httptest.NewRecorder()
	req := authRequest(t, http.MethodPost, "http://example.com/api/auth", "{")
	AuthCheck(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad auth body status = %d, want 400", rec.Code)
	}
}

func TestAuthFailureDoesNotSendBasicChallenge(t *testing.T) {
	setupAuthTestUser(t)

	for _, tc := range []struct {
		name    string
		handler http.HandlerFunc
		target  string
	}{
		{"auth check", AuthCheck, "http://example.com/api/auth"},
		{"socket", SocketAPI, "http://example.com/api/socket"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			req := authRequest(t, http.MethodGet, tc.target, "")
			tc.handler(rec, req)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("status = %d, want 401", rec.Code)
			}
			if got := rec.Header().Get("WWW-Authenticate"); got != "" {
				t.Fatalf("WWW-Authenticate = %q, want empty", got)
			}
		})
	}
}

func TestAuthCheckAcceptsExplicitBasicAuth(t *testing.T) {
	setupAuthTestUser(t)
	rec := httptest.NewRecorder()
	req := authRequest(t, http.MethodGet, "http://example.com/api/auth", "")
	req.SetBasicAuth("aliceuser", "password123")
	AuthCheck(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("AuthCheck = %d, want 200", rec.Code)
	}
	if rec.Header().Get("WWW-Authenticate") != "" {
		t.Fatal("successful Basic auth still sent a challenge")
	}
}

func TestAuthCheckReadsValidCookie(t *testing.T) {
	udb := setupAuthTestUser(t)
	if err := udb.SetToken("aliceuser", "cookie-session", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	req := authRequest(t, http.MethodPost, "http://example.com/api/auth", "{}")
	req.AddCookie(&http.Cookie{Name: "session_token", Value: "cookie-session"})
	AuthCheck(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("valid cookie status = %d, want 200", rec.Code)
	}
	body, err := io.ReadAll(rec.Result().Body)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(body, []byte(`"usertype":"user"`)) {
		t.Fatalf("body = %s, want user usertype", body)
	}
}

func TestSocketAPIAcceptsCookieAndRejectsQuerySession(t *testing.T) {
	udb := setupAuthTestUser(t)
	const token = "ws-session-token"
	if err := udb.SetToken("aliceuser", token, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(SocketAPI))
	defer srv.Close()
	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/api/socket"

	header := http.Header{}
	header.Set("Cookie", "session_token="+token)
	conn, _, err := websocket.DefaultDialer.Dial(wsURL, header)
	if err != nil {
		t.Fatalf("cookie-authenticated WebSocket failed: %v", err)
	}
	_ = conn.Close()

	_, resp, err := websocket.DefaultDialer.Dial(wsURL+"?token="+token, nil)
	if err == nil {
		t.Fatal("query session token authenticated WebSocket")
	}
	if resp == nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("query session status = %v, want 401", resp)
	}
}

func TestAllowAuthAttemptRateLimit(t *testing.T) {
	key := "198.51.100.77:12345"
	for i := 0; i < 10; i++ {
		if !allowAuthAttempt(key) {
			t.Fatalf("attempt %d was rejected before burst limit", i+1)
		}
	}
	if allowAuthAttempt(key) {
		t.Fatal("attempt beyond burst limit was allowed")
	}
}
