#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker build --target worker -t neural-noteworks-image:local backend
docker build -t neural-noteworks-video:local video-worker
img=$(docker image inspect -f '{{.Id}}' neural-noteworks-image:local)
vid=$(docker image inspect -f '{{.Id}}' neural-noteworks-video:local)
[[ $img =~ ^sha256:[a-f0-9]{64}$ && $vid =~ ^sha256:[a-f0-9]{64}$ ]]
if go version 2>/dev/null | grep -q "^go version go"; then compiler=(go); else compiler=(docker run --rm --user "$(id -u):$(id -g)" -e GOCACHE=/tmp/cache -e GO111MODULE=off -e CGO_ENABLED=0 -v "$PWD/broker:/src/broker" -w /src golang:1.25-alpine go); fi
GO111MODULE=off GOTOOLCHAIN=local CGO_ENABLED=0 "${compiler[@]}" build -trimpath -ldflags "-X main.workerImage=$img -X main.videoWorkerImage=$vid" -o broker/noteworks-media broker/main.go
echo 'PASS built both workers and pinned local images. No service changes.'
