FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS web

WORKDIR /src/internal/web

COPY internal/web/package.json internal/web/package-lock.json ./
RUN npm ci

COPY internal/web/ ./
RUN npm run build


FROM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS build

WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
COPY --from=web /src/internal/web/build ./internal/web/build

RUN mkdir -p /exa/exadir \
    && CGO_ENABLED=1 GOFLAGS=-mod=readonly \
       go build -trimpath -ldflags '-s -w -extldflags "-static"' \
       -o /exa/exatorrent .


FROM gcr.io/distroless/base-debian12:nonroot@sha256:7f0c72cd138b442ae0deeb69c08b1acf5525439ba251a49ad93c320a061567e5

COPY --from=build --chown=nonroot:nonroot /exa/exatorrent /exatorrent
COPY --from=build --chown=nonroot:nonroot /exa/exadir /exa/exadir

WORKDIR /exa
USER nonroot:nonroot
VOLUME ["/exa/exadir"]

EXPOSE 5000
EXPOSE 42069/tcp
EXPOSE 42069/udp

ENTRYPOINT ["/exatorrent", "-addr", ":5000"]
CMD ["-passw"]
