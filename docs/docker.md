`exatorrent` can be run inside Podman / Docker Container

## Podman
[Podman](https://github.com/containers/podman) is drop-in replacement for Docker . Podman has several advantages over Docker . `exatorrent` can be run in `podman` . If you prefer `podman` , you can alias it to `docker`

```bash
alias docker=podman
```

## Podman / Docker Image
Podman / Docker Images of `exatorrent` are officially available for `amd64` and `arm64` architectures . They are built and published by [GitHub Actions](../.github/workflows/docker.yml) on `v*` tags, pushes to the default `tigefa4u` branch, and manual workflow dispatch . Images are hosted at [GitHub Container Registry](https://ghcr.io/tigefa4u/exatorrent) and are tagged with `latest` for releases/default-branch builds, the branch or tag name, and `sha-<short-commit>` for every build . Podman / Docker images of `exatorrent` can be pulled by

```bash
docker pull ghcr.io/tigefa4u/exatorrent:latest
```

This pulls latest version of `exatorrent` Podman / Docker Image

## Building Podman / Docker Container Image
Podman / Docker Image of `exatorrent` can also be built in your machine if you intend to build . Following commands will build `exatorrent` Podman / Docker Image .

```bash
git clone https://github.com/tigefa4u/exatorrent2
cd exatorrent2
docker build -t "exatorrent" .
```

## Usage
Podman / Docker Image of `exatorrent` can be run by following command

```bash
docker run -p 5000:5000 -p 42069:42069/tcp -p 42069:42069/udp -e EXAPASSWORD='change-this-password' -v /path/to/directory:/exa/exadir ghcr.io/tigefa4u/exatorrent:latest
# docker run -p 5000:5000 -p 42069:42069/tcp -p 42069:42069/udp -e EXAPASSWORD='change-this-password' -v /path/to/directory:/exa/exadir exatorrent
```
5000 port is default port where Web Client and API are served . `42069` is default port for Torrent Client where Torrent Transfers occur. Expose both TCP and UDP for `42069` . Also Refer [Usage](usage.md) .

On first run the container creates admin user `adminuser` using the password from `EXAPASSWORD` (the image runs with `-passw`). If you prefer to run without a preset password for an already-initialized data directory, you can omit the environment variable. Passing `-allowdefaultadmin` explicitly allows the insecure legacy password `adminpassword`.
