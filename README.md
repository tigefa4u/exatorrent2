<h1 align="center">exatorrent</h1> 
<p align="center">self-hostable torrent client</p>

<hr>
<p align="center"><a href="https://github.com/tigefa4u/exatorrent2/releases/latest">Releases</a> &bull; <a href="#features">Features</a> &bull; <a href="#installation"> Installation </a> &bull; <a href="docs/usage.md"> Usage</a> &bull; <a href="docs/docker.md">Docker</a> &bull; <a href="docs/build.md"> Build </a> &bull; <a href="LICENSE">License</a></p>
<hr>


## Introduction
* exatorrent is Elegant [BitTorrent](https://www.bittorrent.org/) Client written in [Go](https://go.dev/). 
* It is Simple, easy to use, yet feature rich.
* It can be run locally or be hosted in Remote Server with good resources. 
* It is a single binary with minimal external dependencies (Linux release targets are statically linked).
* It is lightweight and light on resources. 
* It comes with a Beautiful Responsive Web Client built with React, TypeScript, and Material UI.
* Thanks to documented [WebSocket](https://datatracker.ietf.org/doc/html/rfc6455) [API](docs/API.md) of exatorrent , custom client can be created.
* It supports Single User Mode and Multi User Mode.
* Torrented Files are stored in local disk can be downloaded and streamed via HTTP/Browser/Media Players.
* Optional S3-compatible storage: Spill-inspired remote piece storage or whole-file archive/offload (AWS S3, MinIO, R2, B2, Wasabi, Ceph RGW). See [S3-compatible storage](docs/s3-compatible.md).

<hr>

## Installation
* **Releases:** 
  
  * exatorrent built executables are provided for Linux([amd64](https://github.com/tigefa4u/exatorrent2/releases/latest/download/exatorrent-linux-amd64), [arm64](https://github.com/tigefa4u/exatorrent2/releases/latest/download/exatorrent-linux-arm64),[x86-32bit](https://github.com/tigefa4u/exatorrent2/releases/latest/download/exatorrent-linux-x86)), MacOS([Intel](https://github.com/tigefa4u/exatorrent2/releases/latest/download/exatorrent-darwin-amd64) and [Apple Silicon](https://github.com/tigefa4u/exatorrent2/releases/latest/download/exatorrent-darwin-arm64)) and Windows([amd64](https://github.com/tigefa4u/exatorrent2/releases/latest/download/exatorrent-win-amd64.exe)).
  * You can download binary for your OS from [Releases](https://github.com/tigefa4u/exatorrent2/releases/latest) . Mark it as executable and run it . Refer [Usage](docs/usage.md) .
  ```bash
  wget https://github.com/tigefa4u/exatorrent2/releases/latest/download/exatorrent-linux-amd64
  chmod u+x ./exatorrent-linux-amd64
  ./exatorrent-linux-amd64
  ```
 * **Docker:** exatorrent can also be run inside Docker ( or Podman ). See [Docker Docs](docs/docker.md) .
   ```bash
   docker pull ghcr.io/tigefa4u/exatorrent:latest
   docker run -p 5000:5000 -p 42069:42069/tcp -p 42069:42069/udp -e EXAPASSWORD='change-this-password' -v /path/to/directory:/exa/exadir ghcr.io/tigefa4u/exatorrent:latest
   ```
 * **Build:** exatorrent is open source and can be built from sources . See [Build Docs](docs/build.md) .
   ```bash
   mise install && mise run install && mise run build
   ```

* On first run, set `EXAPASSWORD` and pass `-passw` (the Docker image does this by default) to create the default admin user `adminuser`. Explicitly pass `-allowdefaultadmin` to allow the insecure legacy password `adminpassword`.
* You can change Password later but Username of Account can't be changed after creation. Refer [Usage](docs/usage.md#-admin) .
* [Github Actions](https://github.com/features/actions) is used to build and publish [Releases](https://github.com/tigefa4u/exatorrent2/releases/latest) and [Docker/Podman Images](https://ghcr.io/tigefa4u/exatorrent) of exatorrent .
 * If you want to deploy `exatorrent` on server , please also refer [Deploy Docs](docs/deploy.md) .

## Development
Local development uses [mise](https://mise.jdx.dev/) and the project tasks in
`mise.toml` (`go` and `node` versions are locked in `mise.lock`):

```bash
mise install
mise run install
mise run dev     # build web client + app, then run locally
```

Use `mise run build`, `mise run test`, and `mise run check` for builds and
checks, or `mise run web-watch` while iterating on the React/MUI client. See
[Build Docs](docs/build.md#local-development-with-mise) for the full task list
and mise override/lockfile workflow.

## Features
* Single Executable File with No Dependencies 
* Small in Size
* Cross Platform
* Download (or Build ) Single Executable Binary and run . That's it 
* Open and Stream Torrents in your Browser 
* Add Torrents by Magnet or by Infohash or Torrent File
* Browse nyaa.si uploader RSS feeds from the `/rss` page (defaults to `Judas`, editable per browser), add releases with one click, and keep feeds cached locally for offline resilience
* Optional Jackett search from the `/search` page (set the Jackett URL and API key as an administrator)
* Individual File Control (Start, Stop or Delete )
* Stop , Remove or Delete Torrent
* Persistent between Sessions
* Stop Torrent once SeedRatio is reached (Optional)
* Perform Actions on Torrent [Completion](docs/config.md#actions-on-torrent-completion) (Optional)
* Powered by [anacrolix/torrent](https://github.com/anacrolix/torrent)
* Download/Upload [Rate limiter](docs/usage.md#rate-limiter) (Optional)
* Material UI light/dark theme with a persistent desktop sidebar and mobile drawer navigation
* English and Indonesian UI with a language selector beside the light/dark mode toggle
* Apply [Blocklist](docs/usage.md#blocklist) (Optional)
* [Configurable](docs/config.md) via Config File but works fine with Zero Configuration
* Share Files by Unlocking Torrent or Lock Torrent (protect by Auth)  to prevent External Access 
* Retrieve or Stream Files via HTTP
* Multi-Users with Authentication
* Auto Add Trackers to Torrent from TrackerList URL
* Auto Fetch Torrent Metainfo from Online/Local Metainfo Cache
* Download Directory as Zip or as Tarball
* Optional [S3-compatible storage](docs/s3-compatible.md): remote piece storage (per torrent) and archive/offload
* Optional automatic H.265 transcoding of completed torrents with FFmpeg VAAPI, with verified size and duration checks ([config](docs/config.md#automatic-h265-transcoding))
* Stream directly on Browser or [VLC](https://www.videolan.org/vlc/) or [mpv](https://mpv.io/) or other Media Players
* [Documented API](docs/API.md)
* Uses Sqlite3 (embedded database with no setup and no configuration) by Default for [Database](docs/database.md) but PostgreSQL can be used instead too

<p align="center">
  <p align="center"><a href="docs/features.md">Read More →</a></p>
</p>

## Help
Communication about the project is primarily through the [Issues](https://github.com/tigefa4u/exatorrent2/issues).

## Contribute
You are welcome to contribute. You can contribute code,documentation,icon or anything that you think benefits the project. If you want to implement any significant feature, please discuss it first.

## Thanks
Special Thanks to [anacrolix/torrent](https://github.com/anacrolix/torrent), Programming Languages and Libraries used in `exatorrent` and Users for making this project happen.

## License
[GPL-v3](LICENSE)
