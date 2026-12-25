#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
node "$ROOT/scripts/backup/operator-options.mjs" drill "$@" || exit $?
COMPOSE="$ROOT/docker/drill/compose.yaml"
failures=0
check() {
  if "$@" >/dev/null 2>&1; then printf 'PASS | %s\n' "$*";
  else printf 'FAIL | %s\n' "$*"; failures=$((failures+1)); fi
}
authenticate() {
  command -v sudo >/dev/null || { printf 'FAIL | sudo missing\n'; exit 1; }
  if ! sudo -n true 2>/dev/null; then
    printf 'Owner sudo authentication required (once; never run this script with sudo).\n'
    sudo -v || { printf 'FAIL | sudo authentication\n'; exit 1; }
  fi
}
preflight() {
  check command -v docker
  check command -v node
  check command -v gpg
  check command -v gpgconf
  check command -v df
  authenticate
  check sudo -n docker version
  check sudo -n docker compose version
  node "$ROOT/scripts/drill/runner.mjs" disk || failures=$((failures+1))
  if sudo -n docker image inspect postgres:17.6 >/dev/null 2>&1; then
    printf 'PASS | image postgres:17.6 present\n'
  else printf 'PASS | image absent; run will pull postgres:17.6 (~450 MiB); fallback only for missing tag\n'; fi
  printf 'PREFLIGHT | failures=%s\n' "$failures"
  (( failures == 0 ))
}
case "${1:-}" in
 preflight) preflight ;;
 synthetic|real)
   preflight
   exec node "$ROOT/scripts/drill/runner.mjs" "$@"
   ;;
 teardown)
   authenticate
   sudo -n docker compose --env-file /dev/null -f "$COMPOSE" -p trip-record-drill down -v --remove-orphans
   printf 'PASS | project teardown\n'
   ;;
 diagnose)
   authenticate
   exec node "$ROOT/scripts/drill/runner.mjs" diagnose
   ;;
 status)
   authenticate
   sudo -n docker compose --env-file /dev/null -f "$COMPOSE" -p trip-record-drill ps -a
   ;;
 *) printf 'Usage: bash scripts/drill/drill.sh {preflight|synthetic [--keep] [--schema-catalog]|real PATH [--keep] [--schema-catalog]|teardown|status|diagnose}\n'; exit 2 ;;
esac
