#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
exec 9>.maintenance-lock
flock -n 9
# Process existing database cleanup jobs; no scanning of arbitrary paths.
bash start.sh --profile maintenance run --rm --no-deps cleanup
