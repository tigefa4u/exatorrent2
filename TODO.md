# TODO — exatorrent2 code review

Prioritized, evidence-backed defects found in this tree. Each item lists location, why it matters, and the fix.
`[UNVERIFIED]` marks claims inferred from code that were not reproduced.
Status 2026-12-27: all 84 items resolved (`[x]`): the 68 code-review items, the 10 MUI theme/template migration items, the 3 localization items, and the 3 UI polish/Docker publishing items. Open-item file references were refreshed against the current tree; resolved items retain their original evidence notes unless a 2026 resolution note is present.

## MUI theme & templates (completed 2026-12-27)

Goal: adopt Material UI v9.6.0 theming with the official Sign-in and Dashboard template patterns while preserving exatorrent functionality, auth, and the Go API/WebSocket contract.

References:
- [Material UI llms.txt](https://mui.com/material-ui/llms.txt)
- [Sign-in template v9.6.0](https://github.com/mui/material-ui/tree/v9.6.0/docs/data/material/getting-started/templates/sign-in)
- [Dashboard template v9.6.0](https://github.com/mui/material-ui/tree/v9.6.0/docs/data/material/getting-started/templates/dashboard)
- [Shared theme v9.6.0](https://github.com/mui/material-ui/tree/v9.6.0/docs/data/material/getting-started/templates/shared-theme)

- [x] **Choose the MUI integration path before touching UI code (blocker)** — `internal/web/package.json`, `internal/web/esbuild.config.js`, `internal/web/src/*.svelte`
  The current web client is Svelte 5 + Tailwind CSS 4, while Material UI v9.6.0 and both supplied templates are React components. Recommended path: rewrite the web client in React 19 + TypeScript + MUI while preserving the Go HTTP/WebSocket API, cookie auth, routes, and embedded build. Alternative: keep Svelte and use the templates only as visual reference. Embedding isolated React/MUI islands inside Svelte is not the default.
  Acceptance: one path is chosen and recorded in this file or an ADR; if React is chosen, list affected entry/build files and a rollback strategy; if Svelte is kept, do not add MUI packages.
  Resolved (2026-12-27): migrated the embedded web client to React 19 + TypeScript + Material UI 9.6 while preserving the Go HTTP/WebSocket API, cookie auth, routes, and embedded build. The Svelte/Tailwind source and dependencies were removed; rollback is the previous commit (`68f9102`).

- [x] **Install MUI 9.6.0 and port the shared theme** — `internal/web/package.json`, `internal/web/src/theme/`, `internal/web/web.go`
  Add `react`, `react-dom`, `@mui/material@9.6.0`, `@mui/icons-material@9.6.0`, `@emotion/react`, and `@emotion/styled`; add MUI X packages only when used (`@mui/x-charts`, `@mui/x-date-pickers`, `@mui/x-data-grid`, `@mui/x-tree-view`, `dayjs`). Port `shared-theme` (`AppTheme`, `themePrimitives`, customizations, `ColorModeSelect`, `ColorModeIconDropdown`) using `createTheme` with `cssVariables`, `colorSchemes`, and persisted system/light/dark mode. Use free community X packages only; remove the template's `@mui/x-data-grid-pro` augmentation/import. Keep CSP strict (`script-src 'self'`): apply the stored mode before first paint with a same-origin external script or equivalent; verify Emotion `style-src` compatibility instead of adding `unsafe-eval`.
  Acceptance: `npm ci`, production build, and type-check pass; `npm ls` reports compatible peer dependencies; theme persists for system/light/dark, first paint has no wrong-theme flash, and the browser console has no CSP errors; bundle size before/after is recorded.
  Resolved: pinned `react@19.3.1`, `@mui/material@9.6.0`, `@mui/icons-material@9.6.0`, and Emotion; copied the official `shared-theme` into `internal/web/src/theme/`; `AppTheme` uses CSS variables/color schemes with `defaultMode="system"`. An external same-origin `theme-boot.js` applies the stored mode before React mounts under `script-src 'self'`. No MUI X/Pro packages were needed. Browser reload verified persistence; no CSP console errors. Stored bundle: 706 KB JS and 62 B CSS (HTTP gzip/ETag handled by `web.go`).

- [x] **Replace the app shell with the MUI dashboard shell and persistent sidebar navigation** — `internal/web/src/partials/Top.svelte`, `Index.svelte`, `slocation.ts`
  **Navigation note:** the current theme is awkward to navigate — `Top.svelte` only exposes a back button, logo, and disconnect action, so most destinations are reachable only through tiles on `/` and users must return home to switch sections. The MUI dashboard template already provides a persistent `SideMenu` on desktop, a `SideMenuMobile` drawer on mobile, and `MenuContent`/`SelectContent` for grouping destinations. Use that sidebar as the primary navigation for `/`, `/torrents`, `/settings`, `/stats` (admin), `/users` (admin), and `/about`, with icons, section groups, an active-route highlight, and admin-only entries. Preserve back, disconnect, notifications, and sign-in/file routes that must not render the shell. Replace mock brand/avatar/notifications/search/date picker controls with real exatorrent data/controls; omit search/date range if no backend exists rather than shipping dead UI. Preserve WebSocket lifecycle, reconnect, and single-stream behavior from `core.ts`.
  Acceptance: every primary route is reachable in one click from the sidebar on desktop and from the drawer on mobile; the active route is clearly highlighted; admin vs user entries are correct; keyboard focus and screen-reader labels work; back/disconnect/notifications still work; no mock “Riley Carter”/demo data; sign-in and file routes still render without the shell where required.
  Resolved: `AppShell` now provides a persistent desktop `SideMenu` and mobile drawer with all primary routes, active-route highlight plus `aria-current="page"`, admin-only Users/Stats entries, an admin-mode switch, color-mode control, notifications, account menu, and back navigation. Mock search/date/avatar controls were omitted. Browser smoke verified desktop navigation, mobile drawer, and active highlights.

- [x] **Rebuild `/signin` from the MUI Sign-in template** — `internal/web/src/partials/Signin.svelte`, `core.ts`, `internal/core/auth.go`
  Use the MUI `SignIn.tsx` layout (`Card`, `Stack`, `TextField`, `Button`, form errors/`Alert`, `ColorModeSelect`) with an exatorrent brand mark. Adapt email to a **username** field: label “Username”, `autoComplete="username"`, then call `POST /api/auth` with `{data1, data2}`. Keep the server contract (both values must be longer than 5 characters), the password visibility toggle, and submit on Enter. Show inline plus alert errors for invalid credentials (400/401), rate limiting (429), disabled/network errors; disable the button while pending. Omit the template's Forgot Password dialog because there is no reset backend. Continue using the `HttpOnly` cookie session (never store the password in localStorage) and redirect to the originally requested route after login.
  Acceptance: empty/short fields, wrong password, rapid-attempt 429, successful redirect, keyboard submit, focus order, mobile, and light/dark all work; no `alert()`; cookie login, logout, and route guards remain correct.
  Resolved: `/signin` uses the MUI card layout with a username field (`autoComplete="username"`), password visibility toggle, inline field validation, request-error `Alert`, pending state, and preserved-route redirect. The email/Forgot Password template flow was intentionally omitted because the backend uses usernames and has no reset endpoint. Unit tests cover validation, server error, and redirect; browser login and auth-failure redirect verified.

- [x] **Build the dashboard home from the MUI Dashboard using real data** — `internal/web/src/partials/Index.svelte`, `Stats.svelte`, `core.ts`, `internal/core/socket.go`
  Adapt `Dashboard.tsx` and the useful pieces of `MainGrid`/`StatCard`/`HighlightedCard`/charts/table. Keep the current primary flow on `/`: magnet/infohash input, `.torrent` upload (5 MB base64 limit), `dontstart` option, add action, and quick links. **Navigation requirement:** the dashboard sidebar from the previous item is the primary navigation; home quick-link tiles may remain as shortcuts, but they must not be the only way to reach `/torrents`, `/settings`, `/stats`, `/users`, or `/about`. Populate cards from real `gettorrents` + `gettorrentstats` + `diskusage` data, with admin-only `machstats`/`machinfo`/`torcstatus`. Do not copy `internals/data/gridData.tsx` or any mock time-series. The current API has no historical series: if charts need history, add a documented endpoint/stream and tests; otherwise show snapshot/usage indicators only. Remove mock Search/date pickers/country/session charts unless actually wired.
  Acceptance: magnet, infohash, and file adds work; cards show real values and update while streaming; loading/empty/error/non-admin states are handled; the sidebar/drawer navigation is present and consistent with the app shell; no demo data; responsive layout; no regression in add/dontstart.
  Resolved: dashboard uses real torrent/disk/admin data and provides magnet/infohash/.torrent adding (5 MB limit), start-after-adding switch, progress cards, recent torrents, and sidebar shortcuts. The backend `gettorrents` stream holds a snapshot list, so the dashboard now restarts its stream after an add; browser test confirmed a newly added legal WIRED CD torrent appeared (1 active, 100%). No mock charts or demo rows were copied.

- [x] **Migrate the torrent list and add controls to MUI** — `internal/web/src/partials/Torrents.svelte`, `TorrentCard.svelte`, `ProgStat.svelte`, `core.ts`
  Render the list/table with MUI `Card`/`List`/`Table` or community `DataGrid`, plus `LinearProgress`/`Chip`/`Button`/`Menu`. Preserve the `gettorrents` stream, `stopstream` on route/mode changes, and single subscription across reconnect. Preserve start/stop, remove/delete/abandon, add trackers, and lock toggle with their acknowledgement waiters; replace `confirm()` with MUI `Dialog` and errors with MUI `Snackbar`.
  Acceptance: all actions still work for normal users and admins; errors surface as toasts; progress/size math stays safe for zero/unknown values; responsive layout; no duplicate stream after navigation.
  Resolved: `Torrents`, `TorrentCard`, and `ProgStat` are React/MUI components using Cards, progress bars, chips, menus, and `ConfirmDialog`; the list stream restarts on admin-mode changes and stops on unmount. All command names, aop flags, and ack waiters were preserved; browser smoke verified torrent list/view/action presentation.

- [x] **Migrate torrent detail and file pages to MUI** — `internal/web/src/partials/Torrent.svelte`, `File.svelte`, `core.ts`
  Use MUI `Tabs`/`Card`/`List`/`Table`/`LinearProgress`/`Chip`/`Dialog`/`Snackbar` for metadata, trackers, files, peers/pieces, file actions, and stream/download links. Preserve download-token URLs, `encodePathSegments`, file start/stop/priority, delete-file confirmations plus acknowledgements, file-info socket reconnect, and admin user access management.
  Acceptance: existing torrent-detail/file endpoints work; media URLs contain encoded paths and preserve `?token=`; destructive file deletion waits for acknowledgement; reconnect re-requests info; no regression in file streaming.
  Resolved: torrent detail sections (file progress, browse files, stats, owners, misc, tar/zip, trackers, data-load controls) and the standalone File page are ported to MUI with the same commands, encoded URLs, token refresh, and confirm/ack flows. Browser test opened an MP3, confirmed audio duration, and verified the tokenized download returned HTTP 206 `audio/mpeg`.

- [x] **Migrate the remaining routes and notifications to MUI** — `internal/web/src/partials/Settings.svelte`, `Users.svelte`, `User.svelte`, `Useredit.svelte`, `Stats.svelte`, `Notifications.svelte`, `About.svelte`, `Disconnect.svelte`, `Toasts.svelte`
  Use MUI forms, `Dialog`, `Snackbar`, `Accordion`, and tables for settings, users, admin stats, notifications, about, and disconnect. Preserve password-change waiting and logout only after success, engine-config validation, tracker management, user role editing, the notification feed cap, and existing permission checks. Replace remaining `alert()`/`confirm()` usage with MUI dialogs/snackbars and the existing acknowledgement logic.
  Acceptance: route guards, admin vs user access, form validation/errors, and destructive confirmations all work; no `alert()`/`confirm()` remain; keyboard and screen-reader behavior are checked.
  Resolved: Settings, Users, Useredit, User, Stats, Notifications, and About are MUI pages with the original commands, wait predicates, and route guards. `Engine Settings` was checked and improved: JSON loads/refreshes, edits stay in React state, helper text is shown, spellcheck/autocorrect are off, and `maxRows={24}` limits a 30-line test to a scrollable 480 px area. No `alert()`/`confirm()` remain in the new source; dialogs and toasts are used instead.

- [x] **Update the build/test pipeline and verify the MUI integration** — `internal/web/package.json`, `esbuild.config.js`/`tsconfig.json`, `mise.toml`, `Dockerfile`, `web.go`, frontend tests
  Switch the entry point to React TSX (`src/index.tsx`), configure JSX/React/Emotion, and replace `svelte-check` with the appropriate TypeScript check. Under the React migration path, remove Svelte/Tailwind dependencies and tooling. Keep HTML/asset embedding, ETag/gzip, CSP/security headers, `npm ci`, `mise run build/test/check`, and the Docker build working. Add frontend tests for theme/mode and critical auth/WebSocket flows (Vitest/Testing Library or equivalent), plus a browser smoke test.
  Acceptance: `npm ci`, production build/type-check, `go test ./...`, `CGO_ENABLED=0 go build ./...`, mise tasks, and Docker build/smoke all pass; missing assets/API routes still return 404; CSP is clean; light/dark switching has no flash; bundle size and zero MUI Pro dependencies are documented.
  Resolved: `src/index.tsx` + esbuild React entry, tsconfig React, Vitest 15 tests (store, theme mode, core helpers/auth/WebSocket, Sign-in). Svelte/Tailwind deps/tooling removed; `mise run test` runs Go + web tests. `npm ci` was verified by the Docker build; Go tests/race/no-cgo/mise/Docker smoke pass; CSP `script-src 'self'`, ETag 304, and missing-asset/API 404 were verified. No MUI Pro dependencies; bundle size is recorded above.

- [x] **Update docs and close the MUI rollout** — `README.md`, `docs/build.md`, `docs/features.md`, `TODO.md`
  Document MUI 9.6.0, React, template provenance (v9.6.0 links), the new source/theme layout, free X package scope, and updated build instructions; refresh screenshots if needed and remove stale Svelte/Tailwind statements only when the migration is complete. Run the real flow from sign-in to dashboard, add a torrent, open torrent detail, and stream/download a file with a legal torrent or deterministic test fixture, then mark items complete with evidence.
  Acceptance: build/deploy docs match the implementation; no dead links; each checkbox has recorded acceptance evidence before it is marked `[x]`.
  Resolved: README, `docs/API.md`, `docs/build.md`, and `mise.toml` now document React/MUI, the new checks/tests, and the sidebar/theme feature. The verified flow used the legal WIRED CD torrent: sign-in → dashboard → add → torrent list/detail → file page → tokenized download. Screenshots were not regenerated.

### MUI rollout verification (2026-12-27)

- `npm --prefix internal/web run check`, `npm --prefix internal/web run build`, and `npm --prefix internal/web run test` — pass (15 tests at MUI rollout; 21 after localization; 24 after UI polish).
- `go test ./...`, `go test -race ./internal/core ./internal/db ./internal/web`, `CGO_ENABLED=0 go build ./...`, `CGO_ENABLED=0 go test ./...`, `mise run build`, `mise run test`, `mise run check`, and `mise tasks validate` — pass.
- Docker image `exatorrent:test2` rebuilt; container smoke: `/` 200, admin login 200, `theme-boot.js` 200, missing asset 404, CSP header preserved.
- Browser smoke: login, dashboard, desktop sidebar, mobile drawer, light/dark persistence after reload, add torrent and automatic dashboard refresh, torrent list/detail, file audio playback, tokenized download (HTTP 206), notifications, settings (including Engine Settings), users, stats, and about; no console errors or horizontal overflow.

## Localization (completed 2026-12-27)

- [x] **Add persistent English/Indonesian localization with MUI locale integration** — `internal/web/src/i18n/`, `internal/web/src/theme/AppTheme.tsx`, `internal/web/src/theme-boot.js`
  Provide a typed language store (`en`/`id`), an English-source/Indonesian dictionary, interpolation, locale-aware number/date formatting, `localStorage` persistence, `document.documentElement.lang`, and the MUI `idID`/`enUS` theme locales.
  Acceptance: the selected language survives reloads, updates `lang`, and switches MUI built-in locale text; all `t()` keys resolve.
  Resolved: `idTranslations` contains 367 entries with 308 used keys (script check: 0 missing and 0 duplicate at final verification), `formatNumber`/`formatDate` use `id-ID`/`en-US`, and `AppTheme` passes `idID`/`enUS` to `createTheme`. Language preference is stored as `exa-language`.

- [x] **Add a language icon beside the dark/light toggle and localize all pages** — `internal/web/src/components/LanguageIconDropdown.tsx`, `AppShell.tsx`, `pages/*.tsx`, `components/*.tsx`
  Add a translation icon/dropdown immediately next to the color-mode control in the desktop header, mobile app bar, and sign-in page. Localize navigation, forms, tooltips, aria labels, dialogs, toasts, loading/empty states, and common server notifications.
  Acceptance: the language icon is adjacent to the dark/light icon; switching re-renders the current page; protocol/ack strings remain untranslated for wait predicates.
  Resolved: `LanguageIconDropdown` uses `TranslateRoundedIcon` and offers English/Bahasa Indonesia. Browser checks confirmed it sits directly left of the color-mode button on sign-in and the dashboard header; sidebar, dashboard, settings (including the Engine Settings form), and other pages switch labels while ACK predicates still use their original English protocol strings.

- [x] **Add localization tests and documentation** — `internal/web/src/i18n/i18n.test.ts`, `components/LanguageIconDropdown.test.tsx`, `theme/theme.test.tsx`, `README.md`, `docs/features.md`, `docs/build.md`
  Cover translation/interpolation, server-message translation, locale formatting, persistence/document language, the language dropdown, and MUI locale switching; document the feature.
  Acceptance: `npm test`, `npm run check`, and `npm run build` pass; browser smoke confirms persistence and adjacent placement.
  Resolved: 24 Vitest tests pass (including 6 localization/MUI-locale tests and 3 EngineSettingsForm tests); browser verification confirmed default Indonesian from the browser locale, switching to English and back, reload persistence, `html lang`, and translated UI without console errors.

### Localization verification (2026-12-27)

- `npm --prefix internal/web run check`, `npm --prefix internal/web run build`, and `npm --prefix internal/web run test` — pass (24 tests).
- Translation-key scan — 308 used keys, 367 dictionary entries, 0 missing, 0 duplicate keys.
- Browser smoke — sign-in and app header show the language icon immediately left of the color-mode icon; English ↔ Indonesia updates labels and `document.title`/`html lang`; choice persists after reload; MUI theme locale test confirms `idID` pagination text and English fallback.
- Docker image `exatorrent:test2` (70.7 MB) rebuilt; container smoke returned 200 for root/login, `theme-boot.js` loaded, and the embedded bundle contains both Indonesian (`Dasbor`) and English (`Dashboard`) strings.

## UI polish & Docker publishing (completed 2026-12-27)

- [x] **Replace the Engine Settings JSON textarea with a structured form** — `internal/web/src/components/EngineSettingsForm.tsx`, `pages/Settings.tsx`, `partials/core.ts`, `i18n/translations.ts`
  Render every runtime `EngConfig` field as a proper control: switches for booleans, number fields for intervals/ratio, text fields for cache/webhook URLs, and a dynamic list for tracker URLs. Validate positive intervals, non-negative seed ratio, and HTTP(S) URLs, serialize to base64 JSON, send `updateconfig`, and wait for its acknowledgement.
  Acceptance: no `<textarea>` remains; all 13 fields are editable; invalid values show inline errors; successful update shows confirmation.
  Resolved: `EngineSettingsForm` uses MUI switches/TextFields/IconButtons, a typed `TorcSettings` interface matching backend JSON keys, and three Vitest tests (structure, validation, successful base64 submit). Browser verification found 0 textarea elements, 7 switches, localized labels, and no horizontal overflow.

- [x] **Polish the dashboard sidebar grouping and hierarchy** — `internal/web/src/components/AppShell.tsx`
  Group navigation into Navigasi, Admin, and Lainnya sections; place Users/Stats under Admin with a dedicated admin-mode card; turn the brand header into a clean button and wrap the account area in a subtle card; preserve active-route highlighting, notifications badge, and mobile drawer.
  Acceptance: sidebar is visibly grouped, fits without horizontal overflow, and every primary route remains one click away on desktop and mobile.
  Resolved: sidebar uses a 264 px drawer with overline section headings, active-route `aria-current`, an outlined admin-mode card, and a rounded account footer. Browser verification showed headings `Navigasi`, `Admin`, `Lainnya`, all routes, and no page overflow.

- [x] **Add GitHub Actions to build and push the Docker image to GHCR** — `.github/workflows/docker.yml`, `docs/docker.md`, `docs/config.md`
  Trigger on pushes to the default `tigefa4u` branch, `v*` tags, and `workflow_dispatch`; build multi-architecture `linux/amd64,linux/arm64`; publish to `ghcr.io/tigefa4u/exatorrent` with `latest` (tags/default branch), branch/tag name, and `sha-<short>` tags using `docker/metadata-action`; pin every action by commit SHA and keep GHCR package-write permission.
  Acceptance: workflow YAML passes a GitHub Actions linter; tags and multi-arch build are correct; local Docker build/smoke still passes and the workflow is ready to run on the next push.
  Resolved: workflow rewritten with `contents: read`/`packages: write`, concurrency cancellation, QEMU, Buildx, GHCR login, metadata action `v6.2.0` pinned to a commit SHA, and image labels. `actionlint` v1.7.12 passes. Remote run `52067417866` on `d10d445` succeeded in 19m31s; `latest`, `tigefa4u`, and `sha-d10d445` manifests all provide `linux/amd64` and `linux/arm64`.

### UI polish & Docker workflow verification (2026-12-27)

- `npm --prefix internal/web run check`, `npm --prefix internal/web run build`, and `npm --prefix internal/web run test` — pass (24 tests).
- Browser smoke — Engine Settings has 0 `<textarea>` elements, 7 switches, numeric/text fields, tracker URL list, and localized labels; sidebar headings are `Navigasi`, `Admin`, `Lainnya`; no console errors or horizontal overflow.
- `go run github.com/rhysd/actionlint/cmd/actionlint@latest .github/workflows/docker.yml` — pass; YAML parses successfully.
- Local Docker build and container smoke pass. Remote GitHub Actions Docker run `52067417866` succeeded, and `ghcr.io/tigefa4u/exatorrent` tags `latest`, `tigefa4u`, and `sha-d10d445` expose both `linux/amd64` and `linux/arm64`.

## P0 — security / crash

- [x] **Unauthenticated path traversal + archive exfiltration in `TorrentServe`** — `internal/core/serve.go:25,44-45`
  `parts[3]` is never validated; encoded dot segments survive modern `ServeMux` matching (`GET /api/torrent/%2e%2e/data?dl=tar` reaches the handler with `parts[3] == ".."`). `filepath.Join` collapses `..`, and `HasPrefix(file, Join(TrntDir, ".."))` accepts everything under `<exadir>`, so no auth is required:
  - `%2e%2e/data?dl=tar` → `<exadir>/data` (SQLite DBs: bcrypt hashes, plaintext session tokens);
  - `%2e%2e/config?dl=tar` → `psqlconfig.txt`/`engconfig.json`;
  - `%2e/?dl=tar` → entire `torrents/` directory, including locked torrents.
  Reproduced with `httptest` on Go 1.27.4 (the behaviour depends on the runtime `ServeMux`; older toolchains may redirect instead). Fix unconditionally.
  Fix: parse `parts[3]` with `MetafromHex` and reject on error; build `root := Join(TrntDir, ih.HexString())`; verify containment with `filepath.Rel(root, file)` rejecting `..`/`../*`; never feed raw URL segments to `filepath.Join`; only allow `dl` for a real torrent directory.

- [x] **Any authenticated user can associate with a torrent, then delete everyone’s data** — `internal/core/engine.go:58-64,327-363`, `internal/core/socket.go:474-512,835-866`
  `addmagnet`/`addinfohash`/`addtorrent` for an existing torrent just call `TUDb.Add(User, ih)`. Every mutating command then authorizes only via `HasUser`, so any user can attach to a shared torrent and call `deletetorrent` (`os.RemoveAll`, `RemoveAllMi` for all users, cache removal), `removetorrent`, or toggle its lock.
  Fix: track a creator/owner per torrent and restrict destructive operations to owner/admin; do not grant destructive rights from a bare `!new` association.

- [x] **Locked-torrent auth bypass via infohash case** — `internal/core/serve.go:25,37,72,84,90`, `internal/core/getspec.go:103`
  Lock/ownership checks use the raw URL segment (`parts[3]`), but `MetafromHex` (`internal/core/getspec.go:103`) accepts uppercase hex and canonicalizes it to lowercase.
  `GET /api/stream/<UPPERCASE_INFOHASH>/<path>` therefore sees `IsLocked("ABC...") == false` and streams a private torrent without authentication; `HasUser(u, parts[3])` also fails for legitimate users.
  Fix: parse `parts[3]` first, then use `ih.HexString()` for `IsLocked` and `HasUser` (same for `TorrentServe`, `StreamFile`). Add a regression test hitting the stream endpoint with uppercased hex.

- [x] **Lock-state check fails open on DB error** — `internal/db/sqlite3lockstatedb.go:54-65`, `internal/db/psqllockstatedb.go:41-45`, consumer `internal/core/serve.go:25,72`
  Both backends collapse "no row" and "query error" into `false`; `IsLocked` is the only auth gate for locked torrents, so a DB hiccup/outage (including pool exhaustion, see below) serves private torrents unauthenticated.
  Fix: fail closed on non-`ErrNoRows` errors (`return true`) or change the interface to `(bool, error)` and return 5xx.

- [x] **Data race on `Hub.Conns`** — `internal/core/connection.go:21-31,33-49,66-71`
  `Add` reads `h.Conns` before `h.Lock()`; `SendMsg`, `SendMsgU`, `RemoveUser` read the map with no lock at all while `Add`/`Remove` write it. Under normal multi-user traffic this is a fatal `concurrent map read and map write`.
  Fix: `RLock`/`RUnlock` around every map access (or guard all access with the existing mutex); do not call `conn.Close()` while holding the write lock.

- [x] **Data race on `Engine.onCloseMap`** — `internal/core/engine.go:233-237`, `internal/core/socket.go:349-366`
  Two independent goroutines write/delete entries in the same map with no synchronisation (`StartTorrent` completion listener and the `updateconfig` re-registration loop). Fatal concurrent-map-write, and `Configmu` does not protect it.
  Fix: dedicated mutex/`sync.Map` for `onCloseMap`, or register/unregister under one owner.

- [x] **Plaintext password persisted in localStorage; session token in URL** — `internal/web/src/partials/Signin.svelte:15-16,34-35`, `internal/web/src/partials/File.svelte:79-90`, `internal/web/src/partials/core.ts:203,228-229`
  `exapassword` is stored in plaintext on every login and reused for silent re-auth. Download/stream links embed `?token=<session>` so the session leaks into browser history, player history, and reverse-proxy logs (token is valid server-side indefinitely, see next item).
  Fix: drop password persistence (keep session only), and replace URL tokens with short-lived, single-purpose download tokens or a cookie-authenticated stream endpoint.

- [x] **Session tokens never expire server-side; cookie flags incomplete** — `internal/db/sqlite3userdb.go:158-183`, `internal/db/psqluserdb.go` (`ValidateToken`), `internal/core/auth.go:137-143,176-182`
  `ValidateToken` only looks the token up; the 48h `Expires` exists only in the browser. Any copied token (URL/log/compromised browser) stays valid until password change. Cookies are set without `HttpOnly` and `Secure`.
  Fix: store `createdat`/`expiresat` for tokens and reject expired ones; set `HttpOnly: true` and `Secure` when TLS is enabled.

## P1 — correctness / robustness

- [x] **Seed-ratio routine divides by zero; zero intervals disable checks silently** — `internal/core/routine.go:32,93`, `internal/core/vars.go:399-424`
  `float64(BytesWrittenData)/float64(BytesReadData)` is `+Inf` when nothing has been downloaded, so a configured `GlobalSeedRatio > 0` immediately stops every fresh torrent. `time.Tick(0)` returns a nil channel (not a panic), so `SRRefresh: 0` silently disables seed-ratio checks; `TrackerRefresh: 0` spins the tracker loop continuously (next item).
  Fix: guard `BytesReadData > 0`, and reject/clamp non-positive intervals on load and update (or use `time.NewTicker` with an explicit disabled branch).

- [x] **`TrackerRefresh = 0` busy-loops the tracker updater** — `internal/core/routine.go:20`, `internal/core/vars.go:399-407`
  `time.Sleep(0)` in `for {}` hammers every tracker URL continuously with no HTTP timeout.
  Fix: minimum interval + context/timeout (below).

- [x] **`SpecfromURL` always returns `nil` error** — `internal/core/getspec.go:19-24`
  The deferred function sets `reterr = nil` unconditionally, discarding both the HTTP error and `metainfo.Load` error. Online-cache merge paths cannot distinguish failure from empty result; the body also leaks on panic.
  Fix: remove the unconditional assignment, only set on panic, `defer resp.Body.Close()` right after `http.Get`, and add a timeout + `LimitReader` close handling.

- [x] **Admin `updatepw`/`changeusertype` report success after failure and rotate tokens anyway** — `internal/core/socket.go:259-268,301-306`
  On `UpdatePw`/`ChangeType` error the code sends an error but continues: it kicks the target user, rotates their token, then sends `success`.
  Fix: `return` after sending the error; validate password length and `Data2 ∈ {admin,user,disabled}` before calling the DB.

- [x] **Unvalidated live config update (zero-clobber + lock leak)** — `internal/core/socket.go:330-364`, `internal/core/engine.go:83`
  `updateconfig` unmarshals into a fresh `EngConfig`, so omitted keys become zero (`TrackerRefresh: 0` → busy loop, `SRRefresh: 0` → checks disabled, empty tracker list, disabled online cache) and the entire persisted config is overwritten. `Configmu` is locked without `defer`, so a panic leaks it permanently. `AddfromSpec` also reads `Engine.Econfig.TrackerListURLs` directly while this assignment runs.
  Fix: decode over a copy of the current config, validate bounds/URLs, use `defer Configmu.Unlock()`, write the file outside the lock, and route direct field reads through getters.

- [x] **`DATABASE_URL` configuration always exits on first run** — `internal/core/init.go:193-205`
  With no `config/psqlconfig.txt`, setting `DATABASE_URL` sets `psql = true`; the `os.IsNotExist(cfileerr) && psql` branch then writes the placeholder URL and `os.Exit(0)` without using the environment URL. The next start reads the placeholder and fails to connect, so the documented env-var path never works.
  Fix: only write a sample when the `-psql` flag asks for it; when `PsqlCon` came from the environment, continue startup (and optionally persist it with mode `0600`).

- [x] **Go 1.17 loop-variable capture in completion watchers** — `internal/core/socket.go:349-372`
  `go.mod` declares `go 1.17`, so `for _, eachtrnt := range trntlist { go func(){ ... eachtrnt.Complete ... }() }` captures the loop variable; every goroutine uses the last torrent, attributing completions/webhooks to the wrong infohash.
  Fix: `eachtrnt := eachtrnt` or pass it as a parameter (and guard the map, see P0).

- [x] **No auth throttling; default bind is all interfaces** — `internal/core/auth.go:102-185`, `internal/core/socket.go:42-46`, `internal/core/init.go:75`, `exatorrent.go:49`
  Every unauthenticated attempt costs a bcrypt compare; there is no per-IP/user rate limit or backoff. Failed socket auth now returns 401 (`internal/core/auth.go:117,128`), but attempts are still unbounded, and the default listener is `:5000` (all interfaces) with the default admin credentials.
  Fix: add rate limiting/backoff (`golang.org/x/time/rate` is already available), return 429 when throttled, and default to `127.0.0.1:5000`.

- [x] **Unbounded 48 MiB readahead per stream** — `internal/core/serve.go:122`
  `StreamFile` applies 48 MiB readahead per request and is not counted by `Streamers`; unauthenticated requests for unlocked torrents can open many parallel streams and exhaust memory/bandwidth.
  Fix: cap concurrent streams (global/per-torrent) and make readahead configurable/lower.

- [x] **Swapped `SendMsgU` arguments / wrong state** — `internal/core/engine.go:407,474,538,552`
  The “file not present” errors pass `"error"` as Type or as Infohash, producing malformed client notifications.
  Fix: `SendMsgU(User, "nfn", infohash.HexString(), "error", ...)`.

- [x] **HTTP clients without timeouts or status checks** — `internal/core/routine.go:39`, `internal/core/connection.go:160` (`http.Post`), `internal/core/getspec.go:29`
  A hung tracker endpoint stalls `UpdateTrackers` forever; the completion hook can hang a goroutine indefinitely. Tracker bodies are read with no size limit; non-2xx responses are parsed as tracker lists.
  Fix: shared `http.Client{Timeout: ...}`, `resp.StatusCode` check, `io.LimitReader`, and context cancellation on shutdown.

- [x] **No server timeouts / graceful shutdown** — `exatorrent.go:47-50`, `internal/core/init.go:282-308`
  `http.ListenAndServe` uses defaults (no `ReadHeaderTimeout` → Slowloris). The shutdown path closes `TorDb`, `TrackerDB`, `TUDb`, `PcDb` but not `FsDb`, `LsDb`, `UDb`; closes `PcDb` before `Torc.Close()` (client may still write piece completion); always exits with status 1; with `-unix`, `main` returns and skips cleanup entirely.
  Fix: use `http.Server` with timeouts + `Shutdown(ctx)`; close client/storage before DBs; close all DBs; exit 0 on clean signal; single owner of signal handling.

- [x] **Default admin credentials created silently; `EXAPASSWORD` not cleared** — `internal/core/init.go:242-265`
  A fresh instance accepts `adminuser`/`adminpassword` with only an info log; `.adminadded` marker is not atomic. `EXAPASSWORD` stays in the process environment.
  Fix: refuse to start with the default password unless explicitly allowed, unset `EXAPASSWORD` after use (as already done for `DATABASE_URL`).

- [x] **Secrets/config files world-readable** — `internal/core/init.go:138,201`, `internal/core/vars.go:461`
  `psqlconfig.txt` (DB URL incl. password) and `engconfig.json` are written `0644`; SQLite DBs (password hashes, tokens) use default modes.
  Fix: `0600` for secret files/DBs, `0700` for the data dir, or document `umask`.

- [x] **`AddfromSpec` dereferences a possibly nil torrent on add error** — `internal/core/engine.go:52-56` `[UNVERIFIED]`
  If `AddTorrentSpec` returns an error with `trnt == nil`, the error branch calls `trnt.InfoHash()` and panics.
  Fix: send the error without touching `trnt`; nil-check before use.

- [x] **Websocket DoS and ordering** — `internal/core/socket.go:38,104`
  Any authenticated user can send 30 MB frames and each frame spawns an unbounded goroutine that mutates global state concurrently.
  Fix: small message cap, bounded worker per connection, serialize state-changing commands per user.

- [x] **Archive download reports success before completion** — `internal/core/serve.go:129-133,176-180`
  `WriteHeader(200)` is sent before walking; `WalkDir` errors are discarded, so a truncated/corrupt tar/zip is delivered with 200 and no indication.
  Fix: build to a temp file (or stream with error abort), check the `WalkDir`/`Close` errors, and only then commit headers/content length where possible.

- [x] **`MachStats` global race** — `internal/core/statsapi.go:61-90`, `internal/core/socket.go:314-315`
  `LoadStats` mutates the global while it is marshalled; concurrent admin requests race on floats/ints.
  Fix: build a local `machStats` value, return it, no global writes.

- [x] **`adduser` validation uses `||`** — `internal/core/socket.go:129`
  Allows short username or password through to the DB (which rejects it), producing a misleading error.
  Fix: use `&&` and align with the DB's `> 5` rule.

- [x] **`SpecfromPath` nil dereference on stat errors** — `internal/core/getspec.go:55-61`
  Only `IsNotExist` is handled; permission/IO errors leave `fi == nil` and `fi.IsDir()` panics.
  Fix: check `err != nil` generally.

- [x] **Admin `abandontorrent` is a no-op when `data2` is empty** — `internal/core/socket.go:611-622`, `internal/core/engine.go:547-558`
  Resolved (2026 update): empty `data2` is rejected, the admin UI passes each owner in `data2`, and the admin connection now receives the success/error acknowledgement.

- [x] **Frontend socket lifecycle** — `internal/web/src/partials/core.ts:181-225,248`, `internal/web/src/partials/Top.svelte:12-17`, `internal/web/src/partials/File.svelte:9-12`
  `if (socket != null || socket != undefined)` is always true, so `Connect` closes the current socket on every call. After the first successful connect, `werrorfn` only alerts and never reconnects; the re-auth `fetch` chain has no `.catch`. Deep links (`/torrent/<hash>`, `/settings`, `/file/...`) bounce to `/` on load because `socket` is not yet open and the path is never restored.
  Fix: guard with `socket?.readyState`, connect without navigating, add bounded reconnect/backoff and promise error handling, and keep the requested route until auth fails.

- [x] **Sign out is client-only; account state persists** — `internal/web/src/partials/core.ts:469-481`, `internal/web/src/partials/User.svelte:8-15`
  `SignOut` clears storage/cookies but never calls the server or closes the socket, so the token and live subscriptions survive. `adminmode` set by the user page is never reset, so a later non-admin session sends `listalltorrents`/`getalltorrents` (`aop:1`) and gets error alerts.
  Fix: add a server logout that rotates the token, close the socket, reset `adminmode`/`isAdmin`/list stores, and gate admin branches on `$isAdmin`.

- [x] **File/stream URLs are built without encoding** — `internal/web/src/partials/File.svelte:58,60,79,83,90`, `internal/web/src/partials/Torrent.svelte:349,358`
  Torrent-controlled names are concatenated into `src`/`href`; `#` truncates the path, `?` starts a query, spaces/`%` break playback and download links.
  Fix: `encodeURIComponent` per path segment via one shared URL helper.

- [x] **Notifications grow unbounded and block on every response; unguarded `JSON.parse`** — `internal/web/src/partials/core.ts:262,268-280` (server nil frame: `internal/core/get.go:105-111`, `socket.go` send path)
  Every `resp`/`nfn` is prepended forever and any success/error calls `alert()` (UI-blocking). `GetTorrentInfoStat` can return `nil`, which the server sends as an empty frame; `JSON.parse('')` throws uncaught.
  Fix: cap the list, use toasts, wrap parse in try/catch, and always send a JSON envelope from the server.

- [x] **Destructive actions have no confirmation and navigate before ack** — `internal/web/src/partials/TorrentCard.svelte:78-115`, `internal/web/src/partials/Torrent.svelte:131-139,544-553`, `internal/web/src/partials/Settings.svelte:246-254`
  Remove/Delete (data loss)/Abandon/Delete-all-trackers are single-click; torrent-page actions navigate to `/` immediately, so failures look like success.
  Fix: `confirm()` for destructive actions and navigate/refresh only after the success response.

- [x] **Size/progress math can produce `NaN`/`Infinity`** — `internal/web/src/partials/core.ts:490-498`, `TorrentCard.svelte:30,64`, `ProgStat.svelte:10,15,22`, `Torrent.svelte:464`
  Resolved (2026 update): `safeNumber`, `safeRatio`, `progressPercent`, and `fileSize` guard undefined, non-finite, and zero denominators across TorrentCard, ProgStat, Torrent, Stats, and Settings.

- [x] **Re-adding a torrent ignores “Don’t start on add”** — `internal/web/src/partials/TorrentCard.svelte:146-151` vs `Index.svelte:15-30`
  `addinfohash` is sent without `data2`, so the server starts immediately even when the preference is on.
  Fix: send the `dontstart` flag consistently.

- [x] **Self-service password change leaves the old session valid** — `internal/core/socket.go:908-913`, `internal/web/src/partials/Settings.svelte:27-39`, `internal/web/src/partials/core.ts:243`
  The non-admin `updatepw` updates the hash but never rotates the token (the admin variant does); the client closes/logs out without waiting for a reply, so failures are invisible. Minimum-length rules disagree: sign-in requires `> 5`, password change accepts `5`, `Add` requires `> 5` — a 5-char password locks the user out of the web UI.
  Fix: rotate the token on change, await the response before logout, and define one server-enforced length rule (8+ recommended) used by UI and API.


- [x] **Postgres readers swallow query errors (return empty/partial data)** — `internal/db/psqluserdb.go:96-110`, `internal/db/psqltrackerdb.go:52-67`, `internal/db/psqltorrentuserdb.go:60-109`, `internal/db/psqlfilestatedb.go:36-55`
  `Query` errors are logged and ignored; `pgxpool` returns an `errRows` that iterates zero times, so callers get an empty list with no error. Examples: tracker count becomes 0 during an outage (new torrents get no trackers), `getusers` returns an empty list, `FsDb.Get` loses per-file state at restart, `HasStarted` reports inactive.
  Fix: return `(result, error)` (or at least a failure flag) from read methods, check `rows.Err()`, and handle at call sites.

- [x] **Missing `defer rows.Close()` in Postgres readers** — `internal/db/psqluserdb.go:96`, `psqlfilestatedb.go:38`, `psqltorrentdb.go:84`, `psqltorrentuserdb.go:61,90`, `psqltrackerdb.go:53`
  `pgxpool` releases the connection on scan error/exhaustion, so the only actual leak is returning between a successful `Scan` and the next `Next()` (`MetafromHex` failure paths in `psqltorrentdb.go:99-104`, `psqltorrentuserdb.go:75-79`): that pooled connection stays checked out.
  Fix: `defer rows.Close()` immediately after each successful query; check `rows.Err()`.

- [x] **Piece completion errors are discarded (Postgres)** — `internal/db/psqlpc.go:32-37`
  `Get` never assigns `err`; any DB failure returns `Ok=false`, which makes the torrent client re-hash every piece of every torrent and hides the outage. SQLite returns the error.
  Fix: return `pgx.ErrNoRows` as "unknown" and propagate other errors.

- [x] **Session tokens returned by `getusers`** — `internal/db/db.go:110-115`, `internal/core/socket.go:242-245`
  `User.Token` has no `json:"-"`, so the admin UI receives the live session token of every user.
  Fix: never serialize tokens; tag `json:"-"` or return a dedicated DTO.

- [x] **Dead/invalid DB methods** — `internal/db/sqlite3torrentdb.go:62-73,88-93` (`IsLocked`/`SetLocked` query a non-existent `locked` column), `internal/db/psqluserdb.go:56-61` (`GetID` selects a non-existent `userid`)
  Unused today, but any future call fails silently (`GetID` always `-1`) or errors at runtime. Delete them or add the columns via migration.

- [x] **SQLite read paths discard errors entirely** — `internal/db/sqlite3filestatedb.go:51-58`, `sqlite3torrentuserdb.go:93,112`, `sqlite3trackerdb.go:69,82`, `sqlite3userdb.go:112`
  `_ = sqlitex.Exec(...)` means a busy/IO error returns an empty result. Combined with the Postgres item above, callers cannot distinguish "no data" from "read failed".
  Fix: propagate the error from read methods.

- [x] **No query timeouts on Postgres** — all 55 `context.Background()` sites (`internal/db/psql*.go`)
  An unresponsive (not closed) PostgreSQL blocks each request goroutine inside `Exec`/`Query` while holding a pooled connection; once the pool is exhausted, `Acquire(Background)` blocks forever and DB-touching HTTP/websocket handlers hang.
  Fix: `context.WithTimeout` per operation (or `statement_timeout`/`connect_timeout` in the DSN).

- [x] **SQLite `Validate` holds the DB mutex across bcrypt** — `internal/db/sqlite3userdb.go:136-154`
  The ~50-100 ms cost-10 comparison runs under `db.mu`, serializing all user-DB operations. A login burst starves every other user operation.
  Fix: copy the hash under the lock, unlock, then compare.

- [x] **Seven PostgreSQL pools for one DSN** — `internal/db/psqlfilestatedb.go:16`, `psqllockstatedb.go:16`, `psqlpc.go:17`, `psqltorrentdb.go:17`, `psqltorrentuserdb.go:16`, `psqltrackerdb.go:15`, `psqluserdb.go:19` (wired in `internal/core/init.go:212-236`)
  Each pool defaults to `max(4, NumCPU)` connections; on a 16-core host the aggregate cap (112) exceeds PostgreSQL's default `max_connections` (100), which then triggers the fail-open auth bug above.
  Fix: one shared `*pgxpool.Pool`, or explicit `MaxConns` budgets per pool.

- [x] **CGO-less build is broken by untagged SQLite files** — `internal/db/sqlite3filestatedb.go:1`, `internal/db/sqlite3lockstatedb.go:1` (verified: `CGO_ENABLED=0 go build ./internal/db` fails)
  Their siblings are `//go:build cgo`; `internal/core/storage.go` has a `!cgo` variant, confirming a Postgres-only build is intended. The `nosqlite` tag is also only applied to `sqlite3pc.go`, so `-tags nosqlite` breaks `core/storage_cgo.go:35`.
  Fix: add `//go:build cgo` to both files and either drop `nosqlite` or apply/implement it consistently.

- [x] **Missing `infohash` indexes** — `internal/db/psqlfilestatedb.go:21`, `sqlite3filestatedb.go:24`, `psqltorrentuserdb.go:20`, `sqlite3torrentuserdb.go:28`
  Queries filter on `infohash`, but the only index starts with `(filepath|username, infohash)`, so startup recovery, `ListUsers`, and torrent deletes do full scans.
  Fix: add `create index if not exists ... on filestatedb(infohash)` / `torrentuserdb(infohash)` in both backends.

- [x] **`startedat` is written for never-started torrents and overwritten on conflict** — `internal/db/psqltorrentdb.go:51`, `sqlite3torrentdb.go:99`
  New torrents get `started=false, startedat=now()`; `on conflict ... do update set startedat` resets the start time on re-add. `Stop` leaves the stale timestamp.
  Fix: insert `NULL` for `startedat`, set it only in `Start`, and use `do nothing` on conflict.

- [x] **User deletion is not atomic with ownership cleanup** — `internal/core/socket.go:160-169`, `internal/db/psqluserdb.go:51-54`, `psqltorrentuserdb.go:40-43`
  The user is deleted first; if `RemoveAll` fails, `(username, infohash)` rows remain, so re-creating the username later inherits access to old torrents.
  Fix: delete ownership rows first (or a FK `on delete cascade` in Postgres) and abort on error.

- [x] **`DeleteN` removes a nondeterministic subset** — `internal/db/psqltrackerdb.go:38-40`, `sqlite3trackerdb.go:54-58`
  `delete ... where url in (select url ... limit $1)` has no `ORDER BY`, yet the handler reports "Deleted N trackers" (and the variable name suggests "keep N"). Which rows go is planner-dependent.
  Fix: define semantics and add `order by url` (or invert to `not in` for "keep N").

- [x] **`select *` with positional scans** — `internal/db/psqltorrentdb.go:73-74,84,93`, `psqluserdb.go:96,103`, `sqlite3torrentdb.go:134-138,169-177`, `sqlite3userdb.go:113,119`
  Current column order happens to match, but the phantom `locked`/`userid` bugs show drift is real; adding a column silently corrupts reads.
  Fix: list columns explicitly and scan by name.

- [x] **File page permanently closes the shared socket** — `internal/web/src/partials/core.ts:364-366`, `internal/web/src/partials/File.svelte:9-27`
  On receiving `fsfileinfo` the client closes the websocket; leaving the file page only resets `filepagediscon`, so the app stays on the “Disconnected” screen until the user reconnects manually. The `onDestroy` `stopstream` on the torrent page then no-ops because the socket is already closed.
  Fix: keep one socket alive across routes, or reconnect on `onDestroy` of the file page.

- [x] **Duplicate stream subscriptions on mount / admin toggle** — `internal/web/src/partials/Torrents.svelte:6-24`
  `onMount` sends `gettorrents`, and the reactive `checam($adminmode)` also sends it on initialisation (and `getalltorrents` on toggle without stopping the previous stream). The server’s `Streamers == 1` loop protocol then briefly runs competing loops.
  Fix: send the stream command in exactly one place; use an explicit `stopstream` before switching modes.

## P2 — build / ops / docs

- [x] **Container base images are dead** — `Dockerfile:1` (`ghcr.io/varbhat/void-container:musl`), `.github/workflows/build.yml:14` (`:glibc`)
  Verified today: `docker manifest inspect` returns `manifest unknown` for both tags, so `docker build` and the whole release job fail at image resolution. Build a maintained image (Debian/Ubuntu + gcc/node/go) pinned by digest, or host a replacement.

- [x] **Frontend cannot be rebuilt from this tree** — `internal/web/package.json:15`, `internal/web/package-lock.json:1539-1542`, `internal/web/web.go:9`
  Verified: `slocation@1.5.0` was unpublished (registry 404 / “Unpublished on 2025-06-27”), so `npm install` and `make web` fail. Also `//go:embed build/*` fails on a clean checkout (`pattern build/*: no matching files found`), and `make app` has no `web` prerequisite.
  Fix: vendor or replace `slocation` (small router), regenerate the lockfile, `app: web` dependency or commit a placeholder asset, and add `npm ci` + embed smoke checks in CI.

- [x] **Build-from-source fails on current toolchains** — `go.mod:3,8`, `Dockerfile:4`, `.github/workflows/build.yml:24`, `docs/build.md:6`
  Verified with the host toolchain: `go-libutp v1.2.0` does not compile (`cannot define new methods on non-local type *C.utp_context`, `typedef uint8 bool` under gcc/C23). Nothing pins the Go/gcc versions used by Docker/CI.
  Fix: pin a known-good toolchain (e.g. `golang:1.17-bullseye` with older gcc or `CGO_CFLAGS=-std=gnu17`) and document it, or upgrade `anacrolix/torrent`/`go-libutp`.

- [x] **No `.gitignore` / `.dockerignore`** — repo root
  `build/` and the default `exadir/` (SQLite DBs, tokens, torrent data, `psqlconfig.txt`) are not ignored, and `ADD . /exa` ships `.git`, host build output, and any local `exadir/` into image layers/cache.
  Fix: add `build/`, `exadir/` to `.gitignore`; add `.dockerignore` for `.git`, `build`, `exadir`, `internal/web/node_modules`, `internal/web/build`; use `COPY` selectively.

- [x] **CI owner guard and token exposure** — `.github/workflows/build.yml:10,15-16,42`, `.github/workflows/docker.yml:10`
  `if: ${{ github.owner }} == "tigefa4u"` uses a non-existent context field and mixes `${{ }}` with plain text; GitHub compiles that to a non-empty (truthy) format string, so the guard does not restrict publication as intended. The job also has no `permissions: contents: write` (release creation fails on read-only defaults) and exports `GITHUB_TOKEN` job-wide, exposing a write token to `npm install` scripts and the unverified crossmac download (`build.yml:31-35`).
  Fix: `if: ${{ github.repository_owner == 'tigefa4u' }}`, add minimal `permissions`, scope `GH_TOKEN` to the publish step, and pin/verify the crossmac toolchain (or build macOS on `macos-latest`).

- [x] **Release/docs namespace mismatch** — `.github/workflows/build.yml:10,55-113`, `.github/workflows/docker.yml:10,34-41`, `README.md:5,30-33,39-40,49,98`, `docs/docker.md:11-14,23,32`
  Resolved (2026 update): releases now use `github.ref_name`, are no longer marked prerelease, include checksums, and build the advertised binaries; multi-arch images are tagged `latest` and the release tag; README/docs links and the image namespace now use the fork's `tigefa4u/exatorrent2` and `ghcr.io/tigefa4u/exatorrent`.

- [x] **Makefile target defects** — `Makefile:21-61,66,71`
  `-ldflags '-extldflags "-static -s -w"'` sends `-s -w` to the C linker instead of the Go linker; `checksum` hashes its own previous `checksums_sha256.txt` on re-run; `run` passes every `exatorrent*` binary as arguments (the app rejects positional args and exits 1).
  Fix: `-ldflags '-s -w -extldflags "-static"'`, `sha256sum -b exatorrent-*`, and `cd build && ./exatorrent`.

- [x] **CI still runs only on tags and actions are not SHA-pinned** — `.github/workflows/build.yml:3-6`, `.github/workflows/docker.yml:3-6`
  Resolved (2026 update): `.github/workflows/ci.yml` now builds/tests/checks branches, pull requests, and workflow dispatch; all actions are pinned by commit SHA with version comments, and Go/npm caches remain enabled.

- [x] **Deployment docs contain broken/unsafe examples** — `docs/deploy.md:5,106`, `docs/docker.md:32-33`, `docs/config.md:8`, `docs/usage.md:67`, `README.md:13`
  OpenRC service runs as root despite the doc requiring a dedicated user; Docker publishes only TCP 42069 (uTP/DHT need UDP); invalid `engconfig.json` aborts startup although the doc implies it is skipped; `clentconfig.json` typo; “completely statically linked” is false for macOS targets.
  Fix: add `--chuid`, `-p 42069:42069/udp`, state the fail-fast config behavior, correct the filename, and qualify the static-binary claim.

- [x] **Docker image cannot create its data dir** — `Dockerfile:5,11,12`
  `/exa` is created and populated as root in the build stage; the container then runs as UID 1000 with `WORKDIR /exa` and default `-dir exadir`, so `os.MkdirAll("/exa/exadir")` fails and the process `Fatalln`s at startup.
  Fix: create `/exa/exadir` (or `/data`) with `--chown=1000:1000`, or default `-dir /data` backed by a declared volume.

- [x] **Docker/CI base images are still not digest-pinned** — `Dockerfile:1,12,14-16,32`, `.github/workflows/build.yml:16,21-22`
  Resolved (2026 update): Node, Go, distroless, and Void images are pinned by digest; the unpinned apt install block and runtime `xbps` upgrade are removed; `npm ci`, `go mod download`, `-mod=readonly`, and CI caches remain.

- [x] **SPA fallback, caching, compression, security headers** — `internal/web/web.go:16-30`
  `webFS.Open` returns `index.html` for every missing path (missing `.js`/`.css` becomes 200 HTML; unknown `/api/*` returns the app shell), the fallback error is discarded, and there are no `ETag`/`Last-Modified`/`Cache-Control` headers (`embed` files have zero mtime), no gzip/brotli, and no CSP/`nosniff`/`Referrer-Policy`.
  Fix: fall back only for navigation requests, 404 missing assets, add cache validators (immutable for stable names or hashed chunks), compression middleware, and baseline security headers.

- [x] **Tracker insert lacks conflict handling (SQLite)** — `internal/db/sqlite3trackerdb.go:42-46`
  `trackerdb.url` is a primary key but `Add` has no `ON CONFLICT DO NOTHING`; every refresh logs implicit constraint errors (ignored) while reporting “Loaded N trackers”.
  Fix: add `on conflict (url) do nothing` / use `insert or ignore`, and surface scanner/store errors.

- [x] **Zero-value infohashes added to torrent lists** — `internal/core/socket.go:187-198,220-231`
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
