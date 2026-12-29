package core

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"golang.org/x/time/rate"
)

const sessionDuration = 48 * time.Hour

var (
	errAuthRateLimited = errors.New("too many authentication attempts")
	authAttempts       = struct {
		sync.Mutex
		byIP map[string]*authAttempt
	}{byIP: make(map[string]*authAttempt)}
)

type authAttempt struct {
	limiter  *rate.Limiter
	lastSeen time.Time
}

func allowAuthAttempt(remoteAddr string) bool {
	key := remoteAddr
	if host, _, err := net.SplitHostPort(remoteAddr); err == nil {
		key = host
	}
	now := time.Now()
	authAttempts.Lock()
	defer authAttempts.Unlock()
	for ip, attempt := range authAttempts.byIP {
		if now.Sub(attempt.lastSeen) > 10*time.Minute {
			delete(authAttempts.byIP, ip)
		}
	}
	attempt, ok := authAttempts.byIP[key]
	if !ok {
		attempt = &authAttempt{limiter: rate.NewLimiter(rate.Every(5*time.Second), 10)}
		authAttempts.byIP[key] = attempt
	}
	attempt.lastSeen = now
	return attempt.limiter.Allow()
}

func isHTTPSRequest(r *http.Request) bool {
	return r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

func setSessionCookie(w http.ResponseWriter, r *http.Request, token string, expires time.Time) {
	maxAge := int(time.Until(expires).Seconds())
	if maxAge < 0 {
		maxAge = 0
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "session_token",
		Path:     "/",
		Value:    token,
		Expires:  expires,
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   isHTTPSRequest(r),
		SameSite: http.SameSiteStrictMode,
	})
}

func clearSessionCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     "session_token",
		Path:     "/",
		Value:    "",
		Expires:  time.Unix(1, 0),
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   isHTTPSRequest(r),
		SameSite: http.SameSiteStrictMode,
	})
}

func issueSession(w http.ResponseWriter, r *http.Request, username string) (token string, err error) {
	token = uuid.New().String()
	expires := time.Now().Add(sessionDuration)
	if err = Engine.UDb.SetToken(username, token, expires); err != nil {
		return "", err
	}
	setSessionCookie(w, r, token, expires)
	return token, nil
}

func sessionFromCookie(r *http.Request) (username string, usertype int, token string, err error) {
	c, err := r.Cookie("session_token")
	if err != nil {
		return "", 0, "", err
	}
	username, usertype, err = Engine.UDb.ValidateToken(c.Value)
	if err != nil {
		return "", 0, "", err
	}
	return username, usertype, c.Value, nil
}

func AuthCheck(w http.ResponseWriter, r *http.Request) {
	var username string
	var usertype int
	var err error
	if r.Method == http.MethodPost {
		if u, ut, _, cerr := sessionFromCookie(r); cerr == nil {
			username, usertype = u, ut
		} else {
			username, usertype, _, err = rauthHelper(w, r)
			if err != nil {
				Warn.Printf("not authorized (%s)\n", r.RemoteAddr)
				if !errors.Is(err, errAuthRateLimited) {
					http.Error(w, "invalid credentials", http.StatusBadRequest)
				}
				return
			}
		}
	} else {
		username, usertype, _, err = authHelper(w, r)
		if err != nil {
			Warn.Printf("%s (%s)\n", err, r.RemoteAddr)
			return
		}
	}
	var cmsg []byte
	if usertype == 0 {
		cmsg, err = json.Marshal(&ConnectionMsg{Type: "user"})
	} else if usertype == 1 {
		cmsg, err = json.Marshal(&ConnectionMsg{Type: "admin"})
	} else if usertype == -1 {
		cmsg, err = json.Marshal(&ConnectionMsg{Type: "disabled"})
	}
	if err != nil {
		return
	}
	_, err = w.Write(cmsg)
	if err != nil {
		return
	}
	Info.Printf("User %s (%s) Authenticated", username, r.RemoteAddr)

}

func authHelper(w http.ResponseWriter, r *http.Request) (username string, usertype int, token string, err error) {
	if username, usertype, token, err = sessionFromCookie(r); err == nil {
		return username, usertype, token, nil
	}
	return bauthHelper(w, r)
}

func bauthHelper(w http.ResponseWriter, r *http.Request) (username string, usertype int, token string, err error) {
	defer func() {
		if r := recover(); r != nil { // uuid may panic
			username = ""
			usertype = -1
			token = ""
			err = fmt.Errorf("uuid error")
			return
		}
	}()
	var password string
	var ok bool
	if !allowAuthAttempt(r.RemoteAddr) {
		http.Error(w, "Too Many Requests", http.StatusTooManyRequests)
		return "", -1, "", errAuthRateLimited
	}
	// Do not send a WWW-Authenticate challenge here: the web client has its
	// own sign-in page and relies on the 401 status to redirect there. A Basic
	// challenge would make browsers show their native credential dialog for
	// ordinary API/socket requests that lack a session cookie. Explicit
	// Authorization: Basic clients still work because r.BasicAuth() is read
	// below without needing a challenge first.
	username, password, ok = r.BasicAuth()
	if !ok {
		http.Error(w, "Not authorized", http.StatusUnauthorized)
		return "", -1, "", fmt.Errorf("not authorized")
	}
	if len(username) <= 5 || len(password) <= 5 {
		http.Error(w, "Not authorized", http.StatusUnauthorized)
		return "", -1, "", fmt.Errorf("not authorized")
	}
	usertype, ok = Engine.UDb.Validate(username, password)
	if !ok {
		http.Error(w, "Not authorized", http.StatusUnauthorized)
		return "", -1, "", fmt.Errorf("not authorized")
	}
	token, err = issueSession(w, r, username)
	if err != nil {
		http.Error(w, "Not authorized", http.StatusUnauthorized)
		return "", -1, "", fmt.Errorf("not authorized")
	}
	return username, usertype, token, nil
}

func rauthHelper(w http.ResponseWriter, r *http.Request) (username string, usertype int, token string, err error) {
	defer func() {
		if r := recover(); r != nil { // uuid may panic
			username = ""
			usertype = -1
			token = ""
			err = fmt.Errorf("uuid error")
			return
		}
	}()
	var ok bool
	var cred ConReq
	if !allowAuthAttempt(r.RemoteAddr) {
		http.Error(w, "Too Many Requests", http.StatusTooManyRequests)
		return "", -1, "", errAuthRateLimited
	}
	reqreader := io.LimitReader(r.Body, 1048576) // 1MB limiter
	err = json.NewDecoder(reqreader).Decode(&cred)
	if err != nil {
		return "", -1, "", err
	}
	if len(cred.Data1) <= 5 || len(cred.Data2) <= 5 {
		return "", -1, "", fmt.Errorf("invalid credentials")
	}
	usertype, ok = Engine.UDb.Validate(cred.Data1, cred.Data2)
	if !ok {
		return "", -1, "", fmt.Errorf("invalid credentials")
	}
	token, err = issueSession(w, r, cred.Data1)
	if err != nil {
		return "", -1, "", fmt.Errorf("not authorized")
	}
	username = cred.Data1
	return username, usertype, token, nil
}

func Logout(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	if username, _, _, err := sessionFromCookie(r); err == nil {
		MainHub.RemoveUser(username)
		_ = Engine.UDb.SetToken(username, uuid.New().String(), time.Now().Add(-sessionDuration))
	}
	clearSessionCookie(w, r)
	w.WriteHeader(http.StatusNoContent)
}
