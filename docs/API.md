exatorrent comes with a beautiful, performant Web Client written in React + TypeScript with Material UI, but also comes with documented API so that custom clients (TUI, Android app, desktop app, etc.) can be created for it.

Here lies the documented API reference.

## Authentication

exatorrent has authentication and if the connection is not authenticated, it cannot make API request.

exatorrent has user system. user is structure as defined below.

```go
type User struct {
    Username string
    Password string
    Token string
    UserType int // 0 for User,1 for Admin,-1 for Disabled
    CreatedAt time.Time
}
```

Length of Username and Password fields of User must be more than 5. CreatedAt field stores the creation time of User. UserType field denotes whether the User is Admin / User / Disabled.
if UserType field is -1 , User is Disabled and cannot connect to server. if UserType field is 0 , then the User is Normal User and can connect to server and perform normal operations. if UserType field is 1 ,then the User is Admin User and can connect to server. Admin User can also perform Administration Operations in addition to normal Operations. Token field contains a unique random UUID token issued to User. Tokens expire server-side after 48 hours and are never returned in API responses.

exatorrent looks whether the `session_token` cookie is present in the request and validates its value as a session token. The cookie is `HttpOnly`, uses `SameSite=Strict`, is marked `Secure` when the request is HTTPS, and expires after 48 hours. If the cookie is missing or invalid, Basic Authentication is accepted and a fresh session cookie is issued.

Session tokens are not accepted in URL query strings. For external media players and downloads that cannot use the session cookie, WebSocket clients can request a short-lived, single-purpose download token with:

```json
{
  "command": "getdownloadtoken",
  "data1": "infohash",
  "data2": "relative/file/path"
}
```

The response has `type: "downloadtoken"` and a `data` token. That token is valid for 60 minutes and is scoped to the requesting user's infohash and path; it can be appended as `?token=<download-token>` only to file/stream endpoints. It is not a session token and cannot authenticate `/api/auth` or `/api/socket`.

`POST /api/logout` invalidates the current session, closes its WebSocket connection, and clears the cookie.

`GET /api/rss` returns a Nyaa RSS feed (`https://nyaa.si/?page=rss&u=<user>`). It requires authentication and returns JSON with `user`, `source`, `feedTitle`, `fetchedAt`, and `items`. The optional `user` query parameter selects the uploader to follow and defaults to `Judas`; usernames are limited to letters, numbers, underscores, hyphens, and dots. Each item includes `title`, `pageUrl`, `torrentUrl`, `magnetUrl`, `infoHash`, `category`, `size`, `publishedAt`, `seeders`, `leechers`, `downloads`, `trusted`, and `remake`. Links are restricted to `https://nyaa.si/`; `magnetUrl` is built from the feed's infohash and used with `addmagnet`, falling back to `torrentUrl` with `addtorrenturl`. The first request per uploader in each server run fetches the feed and saves it to `<exatorrent-directory>/cache/nyaa-rss-<user>.json`; later requests reuse that saved feed. If nyaa.si is unreachable, the last saved feed is returned with `stale: true`. Pass `?refresh=1` (the Web Client's Refresh button) to force a live fetch.

## Jackett search

Jackett integration is optional and disabled until an administrator configures a server URL and API key.

- `GET /api/jackett/config` returns `{ configured, url, hasApiKey }` for authenticated users. The API key is never returned.
- `POST /api/jackett/config` (admin only) saves `{ url, apiKey }` to `<exatorrent-directory>/config/jackett.json` with mode `0600`; send `{ "clear": true }` to remove it.
- `GET /api/jackett/search?q=<query>&limit=<1-100>&offset=<n>` queries Jackett's Torznab endpoint for all indexers and returns normalized results with `title`, `detailsUrl`, `downloadUrl`, `magnetUrl`, `infoHash`, `indexer`, `category`, `size`, `seeders`, `peers`, and `publishDate`. API keys are stripped from all URLs returned to the client.
- `GET /api/jackett/download?link=<url>` proxies a Jackett download link on the configured server so the Web Client can add results that do not provide a magnet link.


exatorrent's WebSocket API endpoint `/api/socket` is protected by Authentication and only Authenticated User(Normal User or Admin User) can connect to WebSocket API. Note that Disabled User cannot connect to WebSocket API. Also, Only ONE WebSocket connection is allowed per User(existing WebSocket connection of User gets disconnected on new WebSocket connection of User)

Endpoint `/api/auth` is also provided where you can `POST` json request

```json
{
  "data1": "yourusernamehere",
  "data2": "yourpasswordhere"
}
```

to authenticate and receive the `UserType` of the User. The session is delivered only through the `Set-Cookie` header. Response will be of the form ,

```json
{
  "usertype": "user"
}
```

## Nostr login (NIP-42 AUTH)

`GET /api/nostr/auth` returns a single-use challenge:

```json
{
  "challenge": "32-byte hex string"
}
```

The client signs a NIP-42 authentication event (`kind: 22242`) with the challenge and current origin as `relay` tags—using a NIP-07 extension or a locally entered `nsec` key kept only in `sessionStorage` for the current tab and cleared on sign-out—and posts the signed event JSON to `POST /api/nostr/auth`. The server verifies the event id, Schnorr signature, timestamp, relay tag, and single-use challenge before issuing the same session cookie as password login. The Nostr pubkey must match the username of an existing account (the hex-encoded pubkey); create such a user from the Users page.

`GET /api/nostr/profile` returns the authenticated Nostr account's latest NIP-01 `kind: 0` metadata event fetched from public relays, including `name`, `display_name`, `about`, `picture`, `banner`, `nip05`, `website`, `bot`, and `updated_at`. The server verifies the event signature and caches the result for 10 minutes; pass `?refresh=1` to bypass the cache.

`GET /api/nostr/torrents?q=<query>&limit=<1-100>` searches public relays for NIP-35 `kind: 2003` torrent events. Results are de-duplicated by infohash and include `title`, `description`, `infoHash`, a constructed `magnetUrl`, files, trackers, categories, tags, `pubkey`, and `createdAt`.

## Local Nostr relay

`/relay` is a local NIP-01 WebSocket relay. It supports `EVENT`, `REQ`, `CLOSE`, `OK`, `EOSE`, and `NOTICE`, verifies event signatures, stores events in `<exatorrent-directory>/data/nostr-relay.json`, and supports NIP-01 filters plus `search`. `GET /relay` returns NIP-11 relay information.

## Local Blossom server

`/blossom` is a local Blossom server implementing BUD-01 retrieval and BUD-02 uploads:

- `PUT /blossom/upload` uploads a blob and returns a Blossom descriptor.
- `GET`/`HEAD /blossom/<sha256>[.ext]` retrieve a blob and support range requests.
- `DELETE /blossom/<sha256>` deletes an owned blob.
- `GET /blossom/list/<pubkey>` lists blobs uploaded by that pubkey.
- `OPTIONS` requests advertise supported methods for Blossom feature discovery.

Upload, delete, and list requests require a BUD-11 `Authorization: Nostr <base64url-event>` token signed with a `kind: 24242` event.

## Timeline

The `/timeline` page reads and publishes `kind: 1` notes directly on the local `/relay` WebSocket, supports replies using NIP-10 `e` and `p` tags, and uploads image attachments to `/blossom/upload`. Notes support GitHub Flavored Markdown with a Write/Preview editor, formatting toolbar, and paste/drop uploads. Notes and replies containing `$IDR`, `$USD`, or another supported `$XXX` currency marker display live exchange rates from Frankfurter.

# WebSocket API

exatorrent has WebSocket API which provides API to control exatorrent . Note that there is seperate HTTP API Endpoint to retrieve / stream Torrent Files for which websocket will not be used and is documented later.

Only Authenticated User who is not `disabled` can connect to WebSocket API . Only ONE WebSocket connection is allowed per User(existing WebSocket connection of User gets disconnected on new WebSocket connection of User).

Communication in exatorrent  WebSocket  is done through JSON . exatorrent WebSocket Only accepts JSON requests of the form,

```json
{
  "command": "commandstring",
  "data1": "data1string",
  "data2": "data2string",
  "data3": "data3string",
  "aop": 0
}
```

if json request is not of the form mentioned above ,  json

```json
{
  "type": "resp",
  "state": "error",
  "msg":"invalid command"
}
```

will be sent back as response.


command field of json request represents command that needs to be done. `data1` , `data2`  and `data3` fields of json request represents data.  `aop` field specifies whether json request is admin request or not. if `aop` field is 1 and user is admin, then exatorrent considers it as admin command (note that if users who are not admins send this,they are not valuated). better omit `aop` field if request is not admin request.


## Stream Requests

Some Requests namely `getalltorrents` , `gettorrents` , `gettorrentinfo`  are stream requests . They continuously send data regularly with 5 seconds gap in between. This is useful , say for showing progress of Torrent . There can be only 1 Stream at a time , so if you request new stream , old stream stops . you can also stop stream by sending request `{"command":"stopstream"}` . This stops stream if any do exist.

## Reference
Please Read [wshandler](https://github.com/tigefa4u/exatorrent2/blob/main/internal/core/socket.go#L108) to get more details about API

## Add commands

Torrents can be added with `addmagnet` (`data1` is a magnet URI), `addinfohash` (`data1` is an infohash), `addtorrent` (`data1` is a base64-encoded `.torrent` file), or `addtorrenturl` (`data1` is an `http`/`https` URL pointing to a `.torrent` file, which the server fetches and validates). `addtorrenturl` fetches server-side with a 30-second timeout, a 5 MB body limit, bounded concurrency, and a guard that refuses loopback, private, link-local and other non-public addresses (also after redirects). All add commands accept `data2: "true"` to add the torrent without starting it.

## S3 commands

S3 storage adds admin commands `gets3config`, `sets3config`, and `tests3` (send `aop: 1`), plus `gets3status`, `extracts3`, `archives3`, and `gets3archive`. Add commands accept `data3: "true"` to select remote piece storage for a new torrent. `sets3config` and `tests3` take a base64-encoded S3 JSON config in `data1`. See [S3-compatible storage](./s3-compatible.md#apiwebsocket-summary) for request/response details, security, and limitations.
