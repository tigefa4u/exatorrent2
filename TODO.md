# TODO — exatorrent2 code review

Prioritized, evidence-backed defects found in this tree. Each item lists location, why it matters, and the fix.
`[UNVERIFIED]` marks claims inferred from code that were not reproduced.

## P0 — security / crash

- [ ] **Unauthenticated path traversal + archive exfiltration in `TorrentServe`** — `internal/core/serve.go:25,44-45`
  `parts[3]` is never validated; encoded dot segments survive modern `ServeMux` matching (`GET /api/torrent/%2e%2e/data?dl=tar` reaches the handler with `parts[3] == ".."`). `filepath.Join` collapses `..`, and `HasPrefix(file, Join(TrntDir, ".."))` accepts everything under `<exadir>`, so no auth is required:
  - `%2e%2e/data?dl=tar` → `<exadir>/data` (SQLite DBs: bcrypt hashes, plaintext session tokens);
  - `%2e%2e/config?dl=tar` → `psqlconfig.txt`/`engconfig.json`;
  - `%2e/?dl=tar` → entire `torrents/` directory, including locked torrents.
  Reproduced with `httptest` on Go 1.27.4 (the behaviour depends on the runtime `ServeMux`; older toolchains may redirect instead). Fix unconditionally.
  Fix: parse `parts[3]` with `MetafromHex` and reject on error; build `root := Join(TrntDir, ih.HexString())`; verify containment with `filepath.Rel(root, file)` rejecting `..`/`../*`; never feed raw URL segments to `filepath.Join`; only allow `dl` for a real torrent directory.

- [ ] **Any authenticated user can associate with a torrent, then delete everyone’s data** — `internal/core/engine.go:58-64,355-394`, `internal/core/socket.go:528-541`
  `addmagnet`/`addinfohash`/`addtorrent` for an existing torrent just call `TUDb.Add(User, ih)`. Every mutating command then authorizes only via `HasUser`, so any user can attach to a shared torrent and call `deletetorrent` (`os.RemoveAll`, `RemoveAllMi` for all users, cache removal), `removetorrent`, or toggle its lock.
  Fix: track a creator/owner per torrent and restrict destructive operations to owner/admin; do not grant destructive rights from a bare `!new` association.

- [ ] **Locked-torrent auth bypass via infohash case** — `internal/core/serve.go:26,77`
  Lock/ownership checks use the raw URL segment (`parts[3]`), but `MetafromHex` (`internal/core/getspec.go:139`) accepts uppercase hex and canonicalizes it to lowercase.
  `GET /api/stream/<UPPERCASE_INFOHASH>/<path>` therefore sees `IsLocked("ABC...") == false` and streams a private torrent without authentication; `HasUser(u, parts[3])` also fails for legitimate users.
  Fix: parse `parts[3]` first, then use `ih.HexString()` for `IsLocked` and `HasUser` (same for `TorrentServe`, `StreamFile`). Add a regression test hitting the stream endpoint with uppercased hex.

- [ ] **Lock-state check fails open on DB error** — `internal/db/sqlite3lockstatedb.go:57-65`, `internal/db/psqllockstatedb.go:41-45`, consumer `internal/core/serve.go:25,72`
  Both backends collapse "no row" and "query error" into `false`; `IsLocked` is the only auth gate for locked torrents, so a DB hiccup/outage (including pool exhaustion, see below) serves private torrents unauthenticated.
  Fix: fail closed on non-`ErrNoRows` errors (`return true`) or change the interface to `(bool, error)` and return 5xx.

- [ ] **Data race on `Hub.Conns`** — `internal/core/connection.go:21-31,33-49,66-71`
  `Add` reads `h.Conns` before `h.Lock()`; `SendMsg`, `SendMsgU`, `RemoveUser` read the map with no lock at all while `Add`/`Remove` write it. Under normal multi-user traffic this is a fatal `concurrent map read and map write`.
  Fix: `RLock`/`RUnlock` around every map access (or guard all access with the existing mutex); do not call `conn.Close()` while holding the write lock.

- [ ] **Data race on `Engine.onCloseMap`** — `internal/core/engine.go:233-237`, `internal/core/socket.go:349-366`
  Two independent goroutines write/delete entries in the same map with no synchronisation (`StartTorrent` completion listener and the `updateconfig` re-registration loop). Fatal concurrent-map-write, and `Configmu` does not protect it.
  Fix: dedicated mutex/`sync.Map` for `onCloseMap`, or register/unregister under one owner.

- [ ] **Plaintext password persisted in localStorage; session token in URL** — `internal/web/src/partials/Signin.svelte:34-35`, `internal/web/src/partials/File.svelte:79-90`, `internal/web/src/partials/core.ts:204`
  `exapassword` is stored in plaintext on every login and reused for silent re-auth. Download/stream links embed `?token=<session>` so the session leaks into browser history, player history, and reverse-proxy logs (token is valid server-side indefinitely, see next item).
  Fix: drop password persistence (keep session only), and replace URL tokens with short-lived, single-purpose download tokens or a cookie-authenticated stream endpoint.

- [ ] **Session tokens never expire server-side; cookie flags incomplete** — `internal/db/sqlite3userdb.go:158-183`, `internal/db/psqluserdb.go` (`ValidateToken`), `internal/core/auth.go:137-143,176-182`
  `ValidateToken` only looks the token up; the 48h `Expires` exists only in the browser. Any copied token (URL/log/compromised browser) stays valid until password change. Cookies are set without `HttpOnly` and `Secure`.
  Fix: store `createdat`/`expiresat` for tokens and reject expired ones; set `HttpOnly: true` and `Secure` when TLS is enabled.

## P1 — correctness / robustness

- [ ] **Seed-ratio routine divides by zero; zero intervals disable checks silently** — `internal/core/routine.go:32,93`, `internal/core/vars.go:399-431`
  `float64(BytesWrittenData)/float64(BytesReadData)` is `+Inf` when nothing has been downloaded, so a configured `GlobalSeedRatio > 0` immediately stops every fresh torrent. `time.Tick(0)` returns a nil channel (not a panic), so `SRRefresh: 0` silently disables seed-ratio checks; `TrackerRefresh: 0` spins the tracker loop continuously (next item).
  Fix: guard `BytesReadData > 0`, and reject/clamp non-positive intervals on load and update (or use `time.NewTicker` with an explicit disabled branch).

- [ ] **`TrackerRefresh = 0` busy-loops the tracker updater** — `internal/core/routine.go:20`, `internal/core/vars.go:399-407`
  `time.Sleep(0)` in `for {}` hammers every tracker URL continuously with no HTTP timeout.
  Fix: minimum interval + context/timeout (below).

- [ ] **`SpecfromURL` always returns `nil` error** — `internal/core/getspec.go:19-24`
  The deferred function sets `reterr = nil` unconditionally, discarding both the HTTP error and `metainfo.Load` error. Online-cache merge paths cannot distinguish failure from empty result; the body also leaks on panic.
  Fix: remove the unconditional assignment, only set on panic, `defer resp.Body.Close()` right after `http.Get`, and add a timeout + `LimitReader` close handling.

- [ ] **Admin `updatepw`/`changeusertype` report success after failure and rotate tokens anyway** — `internal/core/socket.go:259-268,301-306`
  On `UpdatePw`/`ChangeType` error the code sends an error but continues: it kicks the target user, rotates their token, then sends `success`.
  Fix: `return` after sending the error; validate password length and `Data2 ∈ {admin,user,disabled}` before calling the DB.

- [ ] **Unvalidated live config update (zero-clobber + lock leak)** — `internal/core/socket.go:330-390`, `internal/core/engine.go:83`
  `updateconfig` unmarshals into a fresh `EngConfig`, so omitted keys become zero (`TrackerRefresh: 0` → busy loop, `SRRefresh: 0` → checks disabled, empty tracker list, disabled online cache) and the entire persisted config is overwritten. `Configmu` is locked without `defer`, so a panic leaks it permanently. `AddfromSpec` also reads `Engine.Econfig.TrackerListURLs` directly while this assignment runs.
  Fix: decode over a copy of the current config, validate bounds/URLs, use `defer Configmu.Unlock()`, write the file outside the lock, and route direct field reads through getters.

- [ ] **`DATABASE_URL` configuration always exits on first run** — `internal/core/init.go:175-207`
  With no `config/psqlconfig.txt`, setting `DATABASE_URL` sets `psql = true`; the `os.IsNotExist(cfileerr) && psql` branch then writes the placeholder URL and `os.Exit(0)` without using the environment URL. The next start reads the placeholder and fails to connect, so the documented env-var path never works.
  Fix: only write a sample when the `-psql` flag asks for it; when `PsqlCon` came from the environment, continue startup (and optionally persist it with mode `0600`).

- [ ] **Go 1.17 loop-variable capture in completion watchers** — `internal/core/socket.go:349-372`
  `go.mod` declares `go 1.17`, so `for _, eachtrnt := range trntlist { go func(){ ... eachtrnt.Complete ... }() }` captures the loop variable; every goroutine uses the last torrent, attributing completions/webhooks to the wrong infohash.
  Fix: `eachtrnt := eachtrnt` or pass it as a parameter (and guard the map, see P0).

- [ ] **No auth throttling; default bind is all interfaces** — `internal/core/auth.go:102-186`, `internal/core/socket.go:44-47`, `internal/core/init.go:82`, `exatorrent.go:49`
  Every unauthenticated attempt costs a bcrypt compare; there is no per-IP/user rate limit or backoff, and failed socket auth returns an empty 200. The default listener is `:5000` (all interfaces) with the default admin credentials.
  Fix: add rate limiting/backoff (`golang.org/x/time/rate` is already available), return 401/429, and default to `127.0.0.1:5000`.

- [ ] **Unbounded 48 MiB readahead per stream** — `internal/core/serve.go:122`
  `StreamFile` applies 48 MiB readahead per request and is not counted by `Streamers`; unauthenticated requests for unlocked torrents can open many parallel streams and exhaust memory/bandwidth.
  Fix: cap concurrent streams (global/per-torrent) and make readahead configurable/lower.

- [ ] **Swapped `SendMsgU` arguments / wrong state** — `internal/core/engine.go:435,502`
  The “file not present” errors pass `"error"` as Type or as Infohash, producing malformed client notifications.
  Fix: `SendMsgU(User, "nfn", infohash.HexString(), "error", ...)`.

- [ ] **HTTP clients without timeouts or status checks** — `internal/core/routine.go:39`, `internal/core/connection.go:160` (`http.Post`), `internal/core/getspec.go:29`
  A hung tracker endpoint stalls `UpdateTrackers` forever; the completion hook can hang a goroutine indefinitely. Tracker bodies are read with no size limit; non-2xx responses are parsed as tracker lists.
  Fix: shared `http.Client{Timeout: ...}`, `resp.StatusCode` check, `io.LimitReader`, and context cancellation on shutdown.

- [ ] **No server timeouts / graceful shutdown** — `exatorrent.go:47-50`, `internal/core/init.go:295-322`
  `http.ListenAndServe` uses defaults (no `ReadHeaderTimeout` → Slowloris). The shutdown path closes `TorDb`, `TrackerDB`, `TUDb`, `PcDb` but not `FsDb`, `LsDb`, `UDb`; closes `PcDb` before `Torc.Close()` (client may still write piece completion); always exits with status 1; with `-unix`, `main` returns and skips cleanup entirely.
  Fix: use `http.Server` with timeouts + `Shutdown(ctx)`; close client/storage before DBs; close all DBs; exit 0 on clean signal; single owner of signal handling.

- [ ] **Default admin credentials created silently; `EXAPASSWORD` not cleared** — `internal/core/init.go:255-274`
  A fresh instance accepts `adminuser`/`adminpassword` with only an info log; `.adminadded` marker is not atomic. `EXAPASSWORD` stays in the process environment.
  Fix: refuse to start with the default password unless explicitly allowed, unset `EXAPASSWORD` after use (as already done for `DATABASE_URL`).

- [ ] **Secrets/config files world-readable** — `internal/core/init.go:141,204`, `internal/core/vars.go:461`
  `psqlconfig.txt` (DB URL incl. password) and `engconfig.json` are written `0644`; SQLite DBs (password hashes, tokens) use default modes.
  Fix: `0600` for secret files/DBs, `0700` for the data dir, or document `umask`.

- [ ] **`AddfromSpec` dereferences a possibly nil torrent on add error** — `internal/core/engine.go:52-56` `[UNVERIFIED]`
  If `AddTorrentSpec` returns an error with `trnt == nil`, the error branch calls `trnt.InfoHash()` and panics.
  Fix: send the error without touching `trnt`; nil-check before use.

- [ ] **Websocket DoS and ordering** — `internal/core/socket.go:38,104`
  Any authenticated user can send 30 MB frames and each frame spawns an unbounded goroutine that mutates global state concurrently.
  Fix: small message cap, bounded worker per connection, serialize state-changing commands per user.

- [ ] **Archive download reports success before completion** — `internal/core/serve.go:129-133,176-180`
  `WriteHeader(200)` is sent before walking; `WalkDir` errors are discarded, so a truncated/corrupt tar/zip is delivered with 200 and no indication.
  Fix: build to a temp file (or stream with error abort), check the `WalkDir`/`Close` errors, and only then commit headers/content length where possible.

- [ ] **`MachStats` global race** — `internal/core/statsapi.go:62-88`, `internal/core/socket.go:314-316`
  `LoadStats` mutates the global while it is marshalled; concurrent admin requests race on floats/ints.
  Fix: build a local `machStats` value, return it, no global writes.

- [ ] **`adduser` validation uses `||`** — `internal/core/socket.go:129`
  Allows short username or password through to the DB (which rejects it), producing a misleading error.
  Fix: use `&&` and align with the DB's `> 5` rule.

- [ ] **`SpecfromPath` nil dereference on stat errors** — `internal/core/getspec.go:61-69`
  Only `IsNotExist` is handled; permission/IO errors leave `fi == nil` and `fi.IsDir()` panics.
  Fix: check `err != nil` generally.

- [ ] **Admin `abandontorrent` is a no-op** — `internal/core/socket.go:599-608`, `internal/core/engine.go:575-587`
  With `Aop == 1` it calls `AbandonTorrent("", ih)`, which removes the empty username from `torrentuserdb`. Still reports success.
  Fix: admin abandon should either be rejected or operate on the torrent owner list explicitly.

- [ ] **Frontend socket lifecycle** — `internal/web/src/partials/core.ts:181-225,236`, `internal/web/src/partials/Top.svelte:9-16`, `internal/web/src/partials/File.svelte:9-12`
  `if (socket != null || socket != undefined)` is always true, so `Connect` closes the current socket on every call. After the first successful connect, `werrorfn` only alerts and never reconnects; the re-auth `fetch` chain has no `.catch`. Deep links (`/torrent/<hash>`, `/settings`, `/file/...`) bounce to `/` on load because `socket` is not yet open and the path is never restored.
  Fix: guard with `socket?.readyState`, connect without navigating, add bounded reconnect/backoff and promise error handling, and keep the requested route until auth fails.

- [ ] **Sign out is client-only; account state persists** — `internal/web/src/partials/core.ts:469-481`, `internal/web/src/partials/User.svelte:8-14`
  `SignOut` clears storage/cookies but never calls the server or closes the socket, so the token and live subscriptions survive. `adminmode` set by the user page is never reset, so a later non-admin session sends `listalltorrents`/`getalltorrents` (`aop:1`) and gets error alerts.
  Fix: add a server logout that rotates the token, close the socket, reset `adminmode`/`isAdmin`/list stores, and gate admin branches on `$isAdmin`.

- [ ] **File/stream URLs are built without encoding** — `internal/web/src/partials/File.svelte:58,60,79,83,90`, `internal/web/src/partials/Torrent.svelte:341,350`
  Torrent-controlled names are concatenated into `src`/`href`; `#` truncates the path, `?` starts a query, spaces/`%` break playback and download links.
  Fix: `encodeURIComponent` per path segment via one shared URL helper.

- [ ] **Notifications grow unbounded and block on every response; unguarded `JSON.parse`** — `internal/web/src/partials/core.ts:262,266-284` (server nil frame: `internal/core/get.go:105-111`, `socket.go` send path)
  Every `resp`/`nfn` is prepended forever and any success/error calls `alert()` (UI-blocking). `GetTorrentInfoStat` can return `nil`, which the server sends as an empty frame; `JSON.parse('')` throws uncaught.
  Fix: cap the list, use toasts, wrap parse in try/catch, and always send a JSON envelope from the server.

- [ ] **Destructive actions have no confirmation and navigate before ack** — `internal/web/src/partials/TorrentCard.svelte:76-109`, `internal/web/src/partials/Torrent.svelte:121-132,534-546`, `internal/web/src/partials/Settings.svelte:247-254`
  Remove/Delete (data loss)/Abandon/Delete-all-trackers are single-click; torrent-page actions navigate to `/` immediately, so failures look like success.
  Fix: `confirm()` for destructive actions and navigate/refresh only after the success response.

- [ ] **Size/progress math produces `NaN`/misleading units** — `internal/web/src/partials/core.ts:490-498`, `TorrentCard.svelte:30,61,66`, `ProgStat.svelte:10,15,22`, `Torrent.svelte:456`
  Values below 1 KiB render as `"512KB"`; zero-length files and `BytesReadData == 0` render `NaN %`/`Infinity` in progress and seed ratio.
  Fix: add a bytes unit and guard denominators/`Number.isFinite`.

- [ ] **Re-adding a torrent ignores “Don’t start on add”** — `internal/web/src/partials/TorrentCard.svelte:146-151` vs `Index.svelte:15-30`
  `addinfohash` is sent without `data2`, so the server starts immediately even when the preference is on.
  Fix: send the `dontstart` flag consistently.

- [ ] **Self-service password change leaves the old session valid** — `internal/core/socket.go:936-941`, `internal/web/src/partials/Settings.svelte:27-39`, `internal/web/src/partials/core.ts:243`
  The non-admin `updatepw` updates the hash but never rotates the token (the admin variant does); the client closes/logs out without waiting for a reply, so failures are invisible. Minimum-length rules disagree: sign-in requires `> 5`, password change accepts `5`, `Add` requires `> 5` — a 5-char password locks the user out of the web UI.
  Fix: rotate the token on change, await the response before logout, and define one server-enforced length rule (8+ recommended) used by UI and API.


- [ ] **Postgres readers swallow query errors (return empty/partial data)** — `internal/db/psqluserdb.go:96-109`, `internal/db/psqltrackerdb.go:52-58`, `internal/db/psqltorrentuserdb.go:60-82,87-109`, `internal/db/psqlfilestatedb.go:36-54`
  `Query` errors are logged and ignored; `pgxpool` returns an `errRows` that iterates zero times, so callers get an empty list with no error. Examples: tracker count becomes 0 during an outage (new torrents get no trackers), `getusers` returns an empty list, `FsDb.Get` loses per-file state at restart, `HasStarted` reports inactive.
  Fix: return `(result, error)` (or at least a failure flag) from read methods, check `rows.Err()`, and handle at call sites.

- [ ] **Missing `defer rows.Close()` in Postgres readers** — `internal/db/psqluserdb.go:96`, `psqlfilestatedb.go:38`, `psqltorrentdb.go:84`, `psqltorrentuserdb.go:61,90`, `psqltrackerdb.go:53`
  `pgxpool` releases the connection on scan error/exhaustion, so the only actual leak is returning between a successful `Scan` and the next `Next()` (`MetafromHex` failure paths in `psqltorrentdb.go:99-104`, `psqltorrentuserdb.go:75-79`): that pooled connection stays checked out.
  Fix: `defer rows.Close()` immediately after each successful query; check `rows.Err()`.

- [ ] **Piece completion errors are discarded (Postgres)** — `internal/db/psqlpc.go:31-36`
  `Get` never assigns `err`; any DB failure returns `Ok=false`, which makes the torrent client re-hash every piece of every torrent and hides the outage. SQLite returns the error.
  Fix: return `pgx.ErrNoRows` as "unknown" and propagate other errors.

- [ ] **Session tokens returned by `getusers`** — `internal/db/db.go:110-115`, `internal/core/socket.go:243-245`
  `User.Token` has no `json:"-"`, so the admin UI receives the live session token of every user.
  Fix: never serialize tokens; tag `json:"-"` or return a dedicated DTO.

- [ ] **Dead/invalid DB methods** — `internal/db/sqlite3torrentdb.go:62-73,88-93` (`IsLocked`/`SetLocked` query a non-existent `locked` column), `internal/db/psqluserdb.go:56-61` (`GetID` selects a non-existent `userid`)
  Unused today, but any future call fails silently (`GetID` always `-1`) or errors at runtime. Delete them or add the columns via migration.

- [ ] **SQLite read paths discard errors entirely** — `internal/db/sqlite3filestatedb.go:51-58`, `sqlite3torrentuserdb.go:93,112`, `sqlite3trackerdb.go:69,82`, `sqlite3userdb.go:112`
  `_ = sqlitex.Exec(...)` means a busy/IO error returns an empty result. Combined with the Postgres item above, callers cannot distinguish "no data" from "read failed".
  Fix: propagate the error from read methods.

- [ ] **No query timeouts on Postgres** — all 54 `context.Background()` sites (`internal/db/psql*.go`)
  An unresponsive (not closed) PostgreSQL blocks each request goroutine inside `Exec`/`Query` while holding a pooled connection; once the pool is exhausted, `Acquire(Background)` blocks forever and DB-touching HTTP/websocket handlers hang.
  Fix: `context.WithTimeout` per operation (or `statement_timeout`/`connect_timeout` in the DSN).

- [ ] **SQLite `Validate` holds the DB mutex across bcrypt** — `internal/db/sqlite3userdb.go:131-155`
  The ~50-100 ms cost-10 comparison runs under `db.mu`, serializing all user-DB operations. A login burst starves every other user operation.
  Fix: copy the hash under the lock, unlock, then compare.

- [ ] **Seven PostgreSQL pools for one DSN** — `internal/db/psqlfilestatedb.go:16`, `psqllockstatedb.go:16`, `psqlpc.go:16`, `psqltorrentdb.go:17`, `psqltorrentuserdb.go:16`, `psqltrackerdb.go:15`, `psqluserdb.go:19` (wired in `internal/core/init.go:226-245`)
  Each pool defaults to `max(4, NumCPU)` connections; on a 16-core host the aggregate cap (112) exceeds PostgreSQL's default `max_connections` (100), which then triggers the fail-open auth bug above.
  Fix: one shared `*pgxpool.Pool`, or explicit `MaxConns` budgets per pool.

- [ ] **CGO-less build is broken by untagged SQLite files** — `internal/db/sqlite3filestatedb.go:1`, `internal/db/sqlite3lockstatedb.go:1` (verified: `CGO_ENABLED=0 go build ./internal/db` fails)
  Their siblings are `//go:build cgo`; `internal/core/storage.go` has a `!cgo` variant, confirming a Postgres-only build is intended. The `nosqlite` tag is also only applied to `sqlite3pc.go`, so `-tags nosqlite` breaks `core/storage_cgo.go:35`.
  Fix: add `//go:build cgo` to both files and either drop `nosqlite` or apply/implement it consistently.

- [ ] **Missing `infohash` indexes** — `internal/db/psqlfilestatedb.go:21`, `sqlite3filestatedb.go:24`, `psqltorrentuserdb.go:20`, `sqlite3torrentuserdb.go:28`
  Queries filter on `infohash`, but the only index starts with `(filepath|username, infohash)`, so startup recovery, `ListUsers`, and torrent deletes do full scans.
  Fix: add `create index if not exists ... on filestatedb(infohash)` / `torrentuserdb(infohash)` in both backends.

- [ ] **`startedat` is written for never-started torrents and overwritten on conflict** — `internal/db/psqltorrentdb.go:50-53`, `sqlite3torrentdb.go:95-101`
  New torrents get `started=false, startedat=now()`; `on conflict ... do update set startedat` resets the start time on re-add. `Stop` leaves the stale timestamp.
  Fix: insert `NULL` for `startedat`, set it only in `Start`, and use `do nothing` on conflict.

- [ ] **User deletion is not atomic with ownership cleanup** — `internal/core/socket.go:160-168`, `internal/db/psqluserdb.go:51-54`, `psqltorrentuserdb.go:40-43`
  The user is deleted first; if `RemoveAll` fails, `(username, infohash)` rows remain, so re-creating the username later inherits access to old torrents.
  Fix: delete ownership rows first (or a FK `on delete cascade` in Postgres) and abort on error.

- [ ] **`DeleteN` removes a nondeterministic subset** — `internal/db/psqltrackerdb.go:38-40`, `sqlite3trackerdb.go:54-58`
  `delete ... where url in (select url ... limit $1)` has no `ORDER BY`, yet the handler reports "Deleted N trackers" (and the variable name suggests "keep N"). Which rows go is planner-dependent.
  Fix: define semantics and add `order by url` (or invert to `not in` for "keep N").

- [ ] **`select *` with positional scans** — `internal/db/psqltorrentdb.go:73-74,84,93`, `psqluserdb.go:96,103`, `sqlite3torrentdb.go:134-138,169-177`, `sqlite3userdb.go:113,119`
  Current column order happens to match, but the phantom `locked`/`userid` bugs show drift is real; adding a column silently corrupts reads.
  Fix: list columns explicitly and scan by name.

- [ ] **File page permanently closes the shared socket** — `internal/web/src/partials/core.ts:364-366`, `internal/web/src/partials/File.svelte:9-27`
  On receiving `fsfileinfo` the client closes the websocket; leaving the file page only resets `filepagediscon`, so the app stays on the “Disconnected” screen until the user reconnects manually. The `onDestroy` `stopstream` on the torrent page then no-ops because the socket is already closed.
  Fix: keep one socket alive across routes, or reconnect on `onDestroy` of the file page.

- [ ] **Duplicate stream subscriptions on mount / admin toggle** — `internal/web/src/partials/Torrents.svelte:6-24`
  `onMount` sends `gettorrents`, and the reactive `checam($adminmode)` also sends it on initialisation (and `getalltorrents` on toggle without stopping the previous stream). The server’s `Streamers == 1` loop protocol then briefly runs competing loops.
  Fix: send the stream command in exactly one place; use an explicit `stopstream` before switching modes.

## P2 — build / ops / docs

- [ ] **Container base images are dead** — `Dockerfile:1` (`ghcr.io/varbhat/void-container:musl`), `.github/workflows/build.yml:14` (`:glibc`)
  Verified today: `docker manifest inspect` returns `manifest unknown` for both tags, so `docker build` and the whole release job fail at image resolution. Build a maintained image (Debian/Ubuntu + gcc/node/go) pinned by digest, or host a replacement.

- [ ] **Frontend cannot be rebuilt from this tree** — `internal/web/package.json:15`, `internal/web/package-lock.json:1539-1542`, `internal/web/web.go:9`
  Verified: `slocation@1.5.0` was unpublished (registry 404 / “Unpublished on 2025-06-27”), so `npm install` and `make web` fail. Also `//go:embed build/*` fails on a clean checkout (`pattern build/*: no matching files found`), and `make app` has no `web` prerequisite.
  Fix: vendor or replace `slocation` (small router), regenerate the lockfile, `app: web` dependency or commit a placeholder asset, and add `npm ci` + embed smoke checks in CI.

- [ ] **Build-from-source fails on current toolchains** — `go.mod:3,8`, `Dockerfile:4`, `.github/workflows/build.yml:24`, `docs/build.md:6`
  Verified with the host toolchain: `go-libutp v1.2.0` does not compile (`cannot define new methods on non-local type *C.utp_context`, `typedef uint8 bool` under gcc/C23). Nothing pins the Go/gcc versions used by Docker/CI.
  Fix: pin a known-good toolchain (e.g. `golang:1.17-bullseye` with older gcc or `CGO_CFLAGS=-std=gnu17`) and document it, or upgrade `anacrolix/torrent`/`go-libutp`.

- [ ] **No `.gitignore` / `.dockerignore`** — repo root
  `build/` and the default `exadir/` (SQLite DBs, tokens, torrent data, `psqlconfig.txt`) are not ignored, and `ADD . /exa` ships `.git`, host build output, and any local `exadir/` into image layers/cache.
  Fix: add `build/`, `exadir/` to `.gitignore`; add `.dockerignore` for `.git`, `build`, `exadir`, `internal/web/node_modules`, `internal/web/build`; use `COPY` selectively.

- [ ] **CI owner guard and token exposure** — `.github/workflows/build.yml:10,15-16,42`, `.github/workflows/docker.yml:10`
  `if: ${{ github.owner }} == "tigefa4u"` uses a non-existent context field and mixes `${{ }}` with plain text; GitHub compiles that to a non-empty (truthy) format string, so the guard does not restrict publication as intended. The job also has no `permissions: contents: write` (release creation fails on read-only defaults) and exports `GITHUB_TOKEN` job-wide, exposing a write token to `npm install` scripts and the unverified crossmac download (`build.yml:31-35`).
  Fix: `if: ${{ github.repository_owner == 'tigefa4u' }}`, add minimal `permissions`, scope `GH_TOKEN` to the publish step, and pin/verify the crossmac toolchain (or build macOS on `macos-latest`).

- [ ] **Release metadata/link mismatches** — `.github/workflows/build.yml:42`, `.github/workflows/docker.yml:34-44`, `README.md:30`, `docs/docker.md:11-14`
  `gh release create -p` marks every release as prerelease (verified: `-p, --prerelease`), so `/releases/latest` never points at CI releases; `$(git tag -l | tail -n1)` picks alphabetically. The workflow pushes `ghcr.io/tigefa4u/...` while docs pull `ghcr.io/varbhat/...`, and the README links `exatorrent-linux-x86`, `exatorrent-win-amd64.exe`, `checksums_sha256.txt`, all of which return 404.
  Fix: drop `-p`, use `${{ github.ref_name }}`, publish/document one image namespace, publish the advertised assets (or remove the links), and add cache-busting version tags.

- [ ] **Makefile target defects** — `Makefile:21-61,66,71`
  `-ldflags '-extldflags "-static -s -w"'` sends `-s -w` to the C linker instead of the Go linker; `checksum` hashes its own previous `checksums_sha256.txt` on re-run; `run` passes every `exatorrent*` binary as arguments (the app rejects positional args and exits 1).
  Fix: `-ldflags '-s -w -extldflags "-static"'`, `sha256sum -b exatorrent-*`, and `cd build && ./exatorrent`.

- [ ] **CI runs only on tags and uses EOL actions** — `.github/workflows/build.yml:3-6,26`, `docker.yml:3-6,18-27`
  Nothing builds branches/PRs, so the dead images/unbuildable tree are only discovered at release time; `checkout@v2`, `setup-qemu@v1`, `setup-buildx@v1`, `login@v1` are obsolete and mutable.
  Fix: add a non-publishing PR build, bump to `checkout@v4`/current Docker actions and pin by SHA, add Go/npm caches.

- [ ] **Deployment docs contain broken/unsafe examples** — `docs/deploy.md:5,106`, `docs/docker.md:32-33`, `docs/config.md:8`, `docs/usage.md:67`, `README.md:13`
  OpenRC service runs as root despite the doc requiring a dedicated user; Docker publishes only TCP 42069 (uTP/DHT need UDP); invalid `engconfig.json` aborts startup although the doc implies it is skipped; `clentconfig.json` typo; “completely statically linked” is false for macOS targets.
  Fix: add `--chuid`, `-p 42069:42069/udp`, state the fail-fast config behavior, correct the filename, and qualify the static-binary claim.

- [ ] **Docker image cannot create its data dir** — `Dockerfile:5,11,12`
  `/exa` is created and populated as root in the build stage; the container then runs as UID 1000 with `WORKDIR /exa` and default `-dir exadir`, so `os.MkdirAll("/exa/exadir")` fails and the process `Fatalln`s at startup.
  Fix: create `/exa/exadir` (or `/data`) with `--chown=1000:1000`, or default `-dir /data` backed by a declared volume.

- [ ] **Docker build is not deterministic** — `Dockerfile:2-10`, `Makefile:16`, `.github/workflows/build.yml:28`
  Unpinned build/runtime bases (`xbps-install -Syu`, `gcr.io/distroless/base`), `go mod tidy` inside the image (mutates `go.mod`/`go.sum`, needs network), `npm install` instead of `npm ci` (can rewrite the lockfile), and no dependency caches in CI.
  Fix: pin images by digest, `go mod download` + `-mod=readonly`, `npm ci`, and add Go/npm caching.

- [ ] **SPA fallback, caching, compression, security headers** — `internal/web/web.go:16-30`
  `webFS.Open` returns `index.html` for every missing path (missing `.js`/`.css` becomes 200 HTML; unknown `/api/*` returns the app shell), the fallback error is discarded, and there are no `ETag`/`Last-Modified`/`Cache-Control` headers (`embed` files have zero mtime), no gzip/brotli, and no CSP/`nosniff`/`Referrer-Policy`.
  Fix: fall back only for navigation requests, 404 missing assets, add cache validators (immutable for stable names or hashed chunks), compression middleware, and baseline security headers.

- [ ] **Tracker insert lacks conflict handling (SQLite)** — `internal/db/sqlite3trackerdb.go:46-50`
  `trackerdb.url` is a primary key but `Add` has no `ON CONFLICT DO NOTHING`; every refresh logs implicit constraint errors (ignored) while reporting “Loaded N trackers”.
  Fix: add `on conflict (url) do nothing` / use `insert or ignore`, and surface scanner/store errors.

- [ ] **Zero-value infohashes added to torrent lists** — `internal/core/socket.go:186-200,209-224`
  On `MetafromHex` failure the code still appends `tm` (zero hash) to the list.
  Fix: `continue` after logging.

## Suggested verification for the P0 fixes

```sh
# unauthenticated traversal (expect 400/404 after fix, never an archive)
curl --path-as-is -s -o /tmp/leak.tar -w '%{http_code}\n' "http://127.0.0.1:5000/api/torrent/%2e%2e/data?dl=tar"
tar tf /tmp/leak.tar 2>/dev/null | head   # must be empty after fix

# locked torrent L, lowercase hash: uppercase variant must not stream anonymously
curl -s -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:5000/api/stream/$L/README"
curl -s -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:5000/api/stream/$(echo $L | tr a-f A-F)/README"
# expected after fix: 404/401 for both without a session
```
