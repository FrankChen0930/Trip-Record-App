#!/usr/bin/env bash
source "$(dirname -- "$0")/lib.sh"
load_config "$@"; shift 2
need_tty
[[ $# -ge 2 && $1 == --dump-dir ]] || fail '--dump-dir required.'
dump_dir=$2; shift 2
check_db_checksum "$dump_dir"
kind=r2
args=("$@")
while [[ $# -gt 0 ]]; do
    [[ $# -ge 2 ]] || fail 'Missing argument.'
    [[ $1 != --kind ]] || kind=$2
    shift 2
done
case "$kind" in r2) table=trip_photos;; storage) table=trips;; *) fail 'Unknown kind.';; esac
capacity_guard 1 "$dump_dir"
command -v pg_restore >/dev/null 2>&1 || fail 'PostgreSQL client unavailable.' CONFIG_INVALID
init_gpg; trap cleanup_gpg EXIT
read_secret
gpg_run --decrypt "$dump_dir/public.dump.gpg" 3<<<"$trip_secret" 2>/dev/null |
    pg_restore --data-only --table="$table" --file=- 2>/dev/null |
    node --experimental-strip-types "$backup_lib_dir/reconcile.mjs" --config "$config" "${args[@]}" || fail 'Local reconciliation failed.'
