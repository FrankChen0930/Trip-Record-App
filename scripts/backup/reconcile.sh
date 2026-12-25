#!/usr/bin/env bash
source "$(dirname -- "$0")/lib.sh"
# Reconciliation errors also remain aggregate JSON (TTY prompts are separate).
fail() {
    local status=28 code=INVALID_ARGUMENT hint='Check required options and documented flag values.'
    case "${2:-}" in
        TTY_REQUIRED) status=27; code=TTY_REQUIRED; hint='Run from an interactive terminal.';;
        DECRYPTION_FAILED) status=25; code=DECRYPT_FAILED; hint='Check the passphrase and encrypted input integrity.';;
    esac
    printf '{"state":"error","exit_code":%s,"code":"%s","hint":"%s"}\n' "$status" "$code" "$hint" >&2
    exit "$status"
}
# Offline only: no config/credential loading. Every check runs before a TTY secret.
args=("$@")
dry_run=false
kind=r2
dump_dir=
while [[ $# -gt 0 ]]; do
    case "$1" in
        --dry-run) dry_run=true; shift;;
        --dump-dir|--kind)
            [[ $# -ge 2 ]] || fail invalid
            case "$1" in --dump-dir) dump_dir=$2;; --kind) kind=$2;; esac
            shift 2;;
        *) [[ $# -ge 2 ]] || fail invalid; shift 2;;
    esac
done
# Suppress Node module-format warnings, so both output streams contain JSON only.
export NODE_NO_WARNINGS=1
if "$dry_run"; then
    exec node --experimental-strip-types "$backup_lib_dir/reconcile.mjs" "${args[@]}"
fi
node --experimental-strip-types "$backup_lib_dir/reconcile.mjs" "${args[@]}" --dry-run >/dev/null || exit $?
need_tty
case "$kind" in r2) table=trip_photos;; storage) table=trips;; esac
init_gpg; trap cleanup_gpg EXIT
# read_secret prompts on /dev/tty; its newline must also stay off the JSON stream.
read_secret >/dev/tty
gpg_run --decrypt "$dump_dir/public.dump.gpg" 3<<<"$trip_secret" 2>/dev/null |
    pg_restore --data-only --table="$table" --file=- 2>/dev/null |
    node --experimental-strip-types "$backup_lib_dir/reconcile.mjs" "${args[@]}" || {
        fail 'Decryption failed.' DECRYPTION_FAILED;
    }
