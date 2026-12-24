#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
ulimit -c 0
exec node "$(dirname -- "$0")/media-flow.mjs" "$@"
