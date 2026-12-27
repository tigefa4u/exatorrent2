# Build Docs

`exatorrent` is written in [Go](https://go.dev/) and ships an embedded web client
written in [React](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), and
[Material UI](https://mui.com/material-ui/).
The web client is bundled with [esbuild](https://esbuild.github.io/) and embedded
into the final binary with Go's [embed](https://pkg.go.dev/embed).

SQLite (used by default for the database) and
[libutp](https://github.com/anacrolix/go-libutp) (used for uTP connections) are
compiled through cgo. You therefore need a C and C++ compiler. Both
dependencies bundle their own C sources, so no system SQLite headers are
required.

## Requirements

The project's toolchain is pinned with [mise](https://mise.jdx.dev/):

* [mise](https://mise.jdx.dev/getting-started.html) (recommended)
* [gcc](https://gcc.gnu.org/) or another C/C++ compiler (clang also works)
* [make](https://www.gnu.org/software/make/) (optional, used by the Makefile)

`mise.toml` currently selects Go `1.27.5` and Node.js `26.15.1`. `mise.lock`
records the exact archives and checksums for every supported platform. Node.js
is only needed to build the web client; the final binary does not need it at
runtime.

## Local development with mise

This follows the official mise workflow for
[using mise in an existing project](https://mise.jdx.dev/walkthrough.html#use-mise-in-an-existing-project).

Install the tools declared by the project, then install the Go modules and web
dependencies:

```bash
mise install
mise run install
```

Build the web client and application, or build and run the app locally:

```bash
mise run build   # web client + application
mise run dev     # build the web client, build the app, then run it
```

Useful mise tasks:

| Task | Command | Purpose |
| --- | --- | --- |
| `install` | `mise run install` | Download Go modules and install web dependencies with `npm ci` |
| `web` | `mise run web` | Build the embedded web client |
| `web-watch` | `mise run web-watch` | Rebuild the web client when sources change |
| `app` | `mise run app` | Build the Go application with the Makefile |
| `build` | `mise run build` | Build the web client, then the application |
| `dev` | `mise run dev` | Build the web client and application, then run it |
| `test` | `mise run test` | Run Go tests and web unit tests |
| `check` | `mise run check` | Run `go vet` and TypeScript type-checking |

Run `mise tasks ls` to list them and `mise run --dry-run dev` to preview a task.
Because the web client is embedded in the binary, rebuild and restart the app
to see frontend changes. `mise run web-watch` is useful when you are building the
app separately or serving the web client in another way.

Keep personal tool or environment overrides out of Git with `mise.local.toml`:

```bash
mise use --env local node@26
```

The local file is ignored by `.gitignore`. To refresh the committed tool
lockfile after changing `mise.toml`, run:

```bash
mise lock --bump
```

See the mise [lockfile docs](https://mise.jdx.dev/dev-tools/mise-lock.html) for
details on how the committed lockfile is used.

## Build without mise

The Makefile remains available for environments where mise is not installed:

```bash
make web
make app
```

The executable is written to `build/exatorrent`. To run the same steps manually:

```bash
cd internal/web
npm ci
npm run build
cd ../..
env CGO_ENABLED=1 go build -trimpath -buildmode=pie \
  -ldflags '-s -w' \
  -o build/exatorrent .
```

The web client must be built before the final binary if you want the full UI.
The repository keeps a placeholder at `internal/web/build/.gitkeep`, so Go
tests and compilation still work from a clean checkout before the web client
has been built; the UI is simply unavailable until `make web` or
`mise run web` runs.

The local `make app` target links against the host C library, which keeps
local builds reliable with cgo DNS lookups. The release targets (`make
app-linux-*`) and the Docker build remain statically linked for distribution.

## Notes

* See [Building Docker/Podman Images](./docker.md#building-podman--docker-container-image)
  for container builds.
* The web client uses React 19, Material UI 9.6, Emotion, and the official
  Material UI dashboard/sign-in template theme. `npm run build` bundles it with
  esbuild, `npm run check` runs `tsc --noEmit`, and `npm run test` runs the
  Vitest suite (store, theme color mode, auth flow, WebSocket protocol,
  sign-in validation, and localization).
* English/Indonesian UI strings live in `internal/web/src/i18n/`; the
  language selector also switches the Material UI locale between `idID` and the
  default English locale.
