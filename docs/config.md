`exatorrent` is fully configurable .  This page details configurations that are possible in `exatorrent`


## Options that are configurable during Runtime

There are options that can be configured during runtime and without restarting `exatorrent` . It can also be configured through Web Client (or API) . In the Web Client, Settings → Engine Settings exposes these fields as a structured form (cache, trackers, seed ratio, and completion hooks) instead of a raw JSON editor . See [EngConfig](https://github.com/tigefa4u/exatorrent2/blob/main/internal/core/vars.go#L352)  for more details about the engconfig.

When exatorrent gets started, it checks whether `engconfig.json` is present in the config directory (a subdirectory of the main exatorrent directory) and applies it if it is valid. If the file exists but is invalid JSON, startup fails fast with an error. When you change configuration during runtime, the JSON file is updated. You can generate a sample `engconfig` by passing `-engc` while starting the program.

## Options that are not configurable during runtime

Many of configuration of torrent engine `anacrolix/torrent` are only applied at start of engine and cannot be configurable during runtime. See [TorConfig](https://github.com/tigefa4u/exatorrent2/blob/main/internal/core/vars.go#L42) for more details.

Note that most of torcconfig maps to [ClientConfig](https://github.com/anacrolix/torrent/blob/master/config.go#L23)

You can generate sample torcconfig(so that you can modify it to set value you want it to have) by passing flag `-torc` while starting the program. Note that if you don't want to configure , set it's value as `null` .

## Actions on Torrent Completion

`exatorrent` can listen to completion of torrent and call Hook on Completion . Hook is just a HTTP POST Request containing  Infohash, Name, Completed Time of Completed Torrent sent to configured URL.
`listencompletion` of engconfig.json specifies whether the torrent must be listened for completion . 
`hookposturl` of engconfig.json specifies URL where the Hook HTTP request must be posted. 
`notifyoncomplete` of engconfig.json specifies whether the connected user( and owner of torrent) must be notified of completion via API/Web-Interface. 

## Automatic H.265 transcoding

`exatorrent` can transcode completed local torrents to smaller H.265 (HEVC) MKV files using FFmpeg with VAAPI. Enable it from Settings → Engine Settings or set these keys in `engconfig.json`:

| Key | Default | Meaning |
| --- | --- | --- |
| `transcodeoncomplete` | `false` | Watch local torrents started while enabled; transcode video files after completion |
| `transcodeffmpegpath` | `ffmpeg` | FFmpeg executable (`ffprobe` is resolved next to an explicit path, otherwise from `PATH`) |
| `transcodevaapidevice` | `/dev/dri/renderD128` | DRM render node passed to `-vaapi_device` |
| `transcodeqp` | `22` | Constant QP for `hevc_vaapi` (1–51, lower is higher quality) |
| `transcodedeletesource` | `false` | Delete the original video after the H.265 output passes verification |

Behavior:

- Only H.264 video files (`.mp4`, `.m4v`, `.mkv`, `.mov`, `.avi`, `.webm`) are transcoded; files already encoded in another codec are skipped.
- Output is written next to the source as `<name>.x265.mkv` using `hevc_vaapi`, `-rc_mode CQP`, `scale=1920:1080:flags=lanczos,setsar=1,fps=30,format=nv12,hwupload`, with audio and subtitle streams copied. Existing `.x265.mkv` outputs are skipped.
- Encoding is serialized (one FFmpeg job at a time). The temporary output is verified as HEVC, with matching duration, and strictly smaller than the source before it replaces the final path. Outputs that fail verification are deleted and the source is kept.
- Torrents already archived to remote S3 piece storage are skipped. The watcher runs independently of `listencompletion`; torrents enabled at runtime join after their next completion check.
- `transcodedeletesource=true` stops seeding deleted files and makes streaming those files fail; keep it `false` while seeding or sharing completed torrents.
- Requires a working FFmpeg build with `hevc_vaapi` and a VAAPI-capable render device.

## S3-compatible storage

S3-compatible storage is configured separately in `config/s3config.json` (mode `0600`) and can be edited from Settings → S3 Settings or through the `gets3config` / `sets3config` / `tests3` WebSocket commands. The running backend is loaded at startup; saving new S3 settings requires a restart. Secrets are write-only through the API. See [S3-compatible storage](./s3-compatible.md) for Mode B (remote pieces), Mode A (archive/offload), provider guards, and operational requirements.
