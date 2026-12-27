# S3-compatible storage

Status: **implemented**. Mode B (remote piece storage) is the primary mode and
is selected per torrent. Mode A (archive/offload) is an optional whole-file
upload for local torrents.

Reference: [Spill — Remote S3 storage](https://spill.rs/docs/remote-storage/).
Spill's one-object-per-verified-piece model, immutable guards, catalog, read
cache, and extraction flow inspired Mode B. This is an independent Go
implementation using `anacrolix/torrent` storage interfaces; Spill is
Apache-2.0.

## Modes

- **Mode B — remote pieces.** A torrent's verified pieces are stored as
  individual S3 objects. There is no local payload file for that torrent.
  Selected when adding a torrent with `data3: "true"` (or the Web UI switch).
- **Mode A — archive/offload.** A completed local torrent's whole files are
  uploaded to S3 as a backup. Local files are kept and seeding continues.
  Mode A is manual (`archives3`) or automatic when `archive_auto` is enabled.

S3 is not mounted as a filesystem. `s3fs`/`rclone mount` are not used or
recommended for live torrent storage.

## Configuration

The config file is `<exatorrent-dir>/config/s3config.json`, created with mode
`0600`. Admin settings are exposed through `gets3config`, `sets3config`, and
`tests3`. Writing new S3 configuration persists the file; **restart
exatorrent** to apply runtime changes. `tests3` validates the submitted (or
saved) settings immediately without changing the running backend.

`gets3config` never returns the stored secret. It reports
`secret_access_key_set`; `sets3config`/`tests3` preserve the saved secret when
the submitted secret is empty and the access key ID is unchanged.

```json
{
  "enabled": true,
  "endpoint": "https://s3.example.com",
  "region": "us-east-1",
  "bucket": "exatorrent",
  "prefix": "exa",
  "path_style": false,
  "access_key_id": "",
  "secret_access_key": "",
  "guard": "StableEtag",
  "assembly_bytes": 268435456,
  "read_cache_bytes": 134217728,
  "read_window": 4,
  "get_workers": 32,
  "put_workers": 32,
  "archive_auto": false
}
```

- `endpoint` and `path_style` support S3-compatible providers (MinIO, Ceph
  RGW, R2, B2, Wasabi, and others). Set `path_style: true` for providers that
  require it.
- `access_key_id` / `secret_access_key` are optional. When empty, the AWS SDK
  default credential chain (environment, shared files, web identity or
  instance role) is used. Standard AWS credential variables are handled by
  the SDK.
- `EXAS3_ENDPOINT`, `EXAS3_REGION`, `EXAS3_BUCKET`, `EXAS3_PREFIX`, and
  `EXAS3_PATH_STYLE` override non-secret routing fields at startup. They are
  not a separate secret store.
- `guard`:
  - `StableEtag` (default) requires a strong, stable ETag from a single-part
    PUT. It records the ETag and sends `If-Match` on every GET. Use it only
    when the prefix is not modified externally.
  - `Version` requires a versioned bucket. It records the returned version ID
    and reads with `VersionId`.
- `assembly_bytes` is the shared in-flight piece buffer budget. It reserves
  twice the logical piece size per allocated piece (as Spill does) and must
  be at least twice the largest piece of a remote torrent.
- `read_cache_bytes` is the process-wide read cache budget (0 disables
  caching). Reads use 512 KiB chunks.
- `read_window`, `get_workers`, and `put_workers` bound per-torrent reads and
  global GET/PUT concurrency.

Required bucket operations vary by feature: `GetObject`, `PutObject`,
`DeleteObject`, `HeadBucket` (connection test), and `ListObjectsV2` (delete
prefix cleanup). A versioned bucket needs `DeleteObject` with version IDs.
The backend sends `x-amz-checksum-sha256` for piece uploads; validate
compatibility with the provider. The bucket should remain private.

## Mode B: remote piece storage

### Object and catalog layout

```text
s3://<bucket>/<prefix>/pieces/<infohash>/<10-digit-piece-index>
```

For example: `exa/pieces/0123.../0000000003`.

Raw piece bytes are stored, not reconstructed files. A catalog is required:
raw objects without catalog records are never trusted. The catalog lives in
the existing SQLite or PostgreSQL database:

- `s3_torrents (infohash primary key)` — torrents using remote pieces.
- `s3_pieces (infohash, pindex, objectkey, objectsize, guardmode, etag,
  versionid, sha256, updatedat)` — verified piece guard records.

If the catalog is lost, the torrent is treated as incomplete; bucket objects
alone cannot reconstruct files or establish immutable guards. Back up the
database (and the bucket) together. `RemoveTorrent` leaves remote data and
catalog rows in place so the torrent can be re-added without downloading it
again. `DeleteTorrent` explicitly purges cataloged piece objects, removes the
catalog rows, and cleans the infohash prefix.

### Write path

1. The torrent client writes blocks into an in-memory piece buffer. The
   assembly budget blocks allocation until `2 * piece size` is available.
2. After piece hash verification, `MarkComplete` uploads the piece bytes with
   SHA-256, receives the guard (ETag or version ID), and writes the catalog
   record.
3. Only after the catalog write succeeds does the buffer count as complete;
   the buffer memory is released.
4. `MarkNotComplete` clears the catalog row and cache entries, releases the
   buffer, and removes the cataloged object best-effort. A retry re-uploads a
   fresh object.

Uploads are serialized through the global PUT semaphore. Piece uploads can be
retried by the torrent client through the normal storage lifecycle.

### Read path

- Completed pieces are fetched with a guarded range GET, verified against the
  stored ETag/version guard, and cached by 512 KiB chunk.
- The cache is LRU-bounded by `read_cache_bytes`; concurrent requests for the
  same chunk are coalesced (singleflight).
- A per-torrent `read_window` and global GET/PUT semaphores bound concurrency.
- Incomplete pieces are read from the assembly buffer only. A missing buffer
  or missing catalog record returns EOF (so the torrent engine hashes/requests
  the piece rather than reading untrusted data).
- `SelfHashing` is not used; `anacrolix/torrent` hashes piece bytes from the
  storage backend using the normal path.

Mode B was verified end-to-end with a local seeder and a remote leecher in
`internal/s3/integration_test.go`: piece hash completion, checksum PUT,
catalog guards, reopen/read, and file read-back all pass. v1 torrents are
covered by that test; v2/hybrid metadata uses the same piece-length path but
does not yet have a dedicated integration test.

### Add, serve, extract, delete

- Add commands (`addmagnet`, `addtorrent`, `addinfohash`) accept
  `data3: "true"` (also `s3`, `remote`, `pieces`, or `1`). The Web UI shows a
  remote switch when `gets3status` reports `ready: true`.
- Remote mode is a per-torrent persistent choice. Re-adding a remotely stored
  torrent uses the existing S3 mode; adding an already-local torrent as remote
  is rejected.
- `TorrentServe` (`/api/torrent/<infohash>/<path>`) serves a remote file with
  the torrent file reader and range support. Directory downloads stream tar
  or zip built from the torrent files. `StreamFile` works through the same
  piece storage.
- `getfsdirinfo` and `getfsfileinfo` synthesize the file browser from torrent
  metadata for remote torrents because there are no local payload files.
- `extracts3` reconstructs files under
  `<dir>/torrents/<infohash>/...`. It requires the torrent to be complete and
  loaded, rejects unsafe paths, verifies written sizes, and never overwrites
  existing files. Extraction deliberately keeps remote mode unchanged; it is
  a local copy/backup, not an automatic migration. A remote torrent that has
  been removed from the client has no loaded metadata to serve until re-added.
- Per-file deletion (`deletefilepath`) is not supported for remote pieces and
  returns an error: pieces can belong to multiple files. Delete the whole
  torrent to purge remote data.
- `torrent` payloads include an optional `remote: true` flag.

### Error policy

Transient failures (`429`, `5xx`, transport resets/timeouts) are retried with
exponential backoff plus the AWS SDK's own retry behavior. Authentication,
missing bucket/key, and guard mismatches are permanent and are returned
without further retries. A missing or mismatched guarded object makes the read
fail; the current torrent engine layer exposes that as a storage error. The
backend does not silently serve a different object. No presigned redirect mode
is implemented; reads stream through exatorrent, keeping authorization and
Range behavior unchanged.

## Mode A: archive/offload

Mode A uploads whole files from completed local torrents to:

```text
s3://<bucket>/<prefix>/archives/<infohash>/<relative-file-path>
```

- **Manual:** `archives3` (optional `data2: "force"` re-uploads existing
  records). The operation is owner/admin checked and reports success/error
  through the existing `resp`/`nfn` messages.
- **Automatic:** set `archive_auto: true`. When a local torrent is started and
  completes, a watcher queues the archive without depending on the
  `listencompletion` setting. Torrents already archived are skipped.
- **State:** `s3_archives` stores torrent-level state
  (`queued`, `uploading`, `uploaded`, `failed`), message, and timestamp.
  `s3_archive_files` records each uploaded file's object key, size, guard,
  ETag/version ID, and SHA-256.
- **Integrity:** whole-file uploads use the AWS SDK manager (multipart where
  needed). SHA-256 is computed while streaming and compared with the returned
  single-PUT checksum when available; the digest and guard are stored with the
  file record.
- **Local data is kept.** There is no automatic local deletion in this
  release; seeding is unaffected. Offload does not mean "delete local files"
  here.
- `DeleteTorrent` purges archive objects and archive catalog rows as well as
  local data. If archive files exist while S3 is disabled, deletion returns
  an error instead of pretending cleanup succeeded.
- Restoring an archive from S3 to local files is not implemented; Mode A is
  upload/backup only. Use Mode B extraction for remote pieces.

## API/WebSocket summary

Admin commands (send `aop: 1`):

| Command | Data | Result |
| --- | --- | --- |
| `gets3config` | — | `s3config` message with sanitized config and runtime status |
| `sets3config` | `data1` = base64 JSON | saves file; reports restart requirement |
| `tests3` | optional `data1` = base64 JSON | checks bucket with the submitted/saved config |

Other commands:

| Command | Data | Notes |
| --- | --- | --- |
| `gets3status` | — | `{ready, remote_torrents}`; any signed-in user |
| `extracts3` | `data1` = infohash | extract remote torrent to local files |
| `archives3` | `data1` = infohash, optional `data2` = `force` | Mode A upload |
| `gets3archive` | `data1` = infohash | `s3archive` status |
| `addmagnet` / `addtorrent` / `addinfohash` | existing fields plus optional `data3` | `data3` remote mode |

## Tests

```sh
go test ./internal/s3 ./internal/db ./internal/core
```

Integration tests are skipped unless a real S3-compatible endpoint is
configured:

```sh
export EXA_S3_TEST_ENDPOINT=http://127.0.0.1:19000
export EXA_S3_TEST_BUCKET=exa-test
export EXA_S3_TEST_ACCESS_KEY=...
export EXA_S3_TEST_SECRET_KEY=...
go test ./internal/s3 -run Test -v
```

They cover piece upload/read guards, catalog reopen, an actual
`anacrolix/torrent` client download into remote pieces, and Mode A archive
upload/read-back. The reference local server used during development was
`rclone serve s3 <dir> --addr 127.0.0.1:19000 --auth-key <key>,<secret>`.
MinIO/AWS/R2/B2/Wasabi/Ceph compatibility should be checked with the real
provider because checksum headers, path-style requirements, and versioning
behavior differ.

## Operational limitations

- S3 config changes require a restart; an in-use remote torrent is not moved
  between endpoints live.
- **Catalog backup is mandatory.** Losing `s3_pieces` loses completion/guard
  trust even though objects remain.
- Versioned-bucket purge deletes cataloged versions and adds delete markers for
  remaining prefix objects via `ListObjectsV2`; non-current versions may still
  remain and should be handled with a bucket lifecycle policy if required.
- Remote piece deletion is explicit (whole-torrent delete). Spill-like
  removal without deletion leaves objects in place by design.
- No presigned redirects; remote reads stream through the server.
- No automatic local cleanup for either mode.
- Mode B does not use `s3fs` or `rclone mount`.
