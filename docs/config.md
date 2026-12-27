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

## S3-compatible storage

S3-compatible storage is configured separately in `config/s3config.json` (mode `0600`) and can be edited from Settings → S3 Settings or through the `gets3config` / `sets3config` / `tests3` WebSocket commands. The running backend is loaded at startup; saving new S3 settings requires a restart. Secrets are write-only through the API. See [S3-compatible storage](./s3-compatible.md) for Mode B (remote pieces), Mode A (archive/offload), provider guards, and operational requirements.
