#!/usr/bin/env bash
source "$(dirname -- "$0")/lib.sh"
node "$backup_lib_dir/operator-options.mjs" db-public-backup "$@" || exit $?
command=${1:-backup}; shift || true
if [[ "$command" == gpg-selftest ]]; then
    [[ $# == 0 ]] || fail 'gpg-selftest takes no config or secret.'
    init_gpg; trap cleanup_gpg EXIT
    trip_secret=$(head -c 32 /dev/urandom | base64)
    head -c 65536 /dev/urandom >"$gpg_home/input"
    gpg_run --symmetric --cipher-algo AES256 --output "$gpg_home/test.gpg" "$gpg_home/input" 3<<<"$trip_secret" 2>/dev/null || fail 'GPG encrypt selftest failed.'
    gpg_run --decrypt "$gpg_home/test.gpg" 3<<<"$trip_secret" 2>/dev/null | cmp -s "$gpg_home/input" - || fail 'GPG decrypt selftest failed.'
    printf 'PASS | gpg roundtrip bytes=65536\n'; exit 0
fi
load_config "$@"; shift 2
need_tty
[[ $(pg_restore --version) == *' 17.'* ]] || fail 'PostgreSQL 17 client required.'
init_gpg; trap cleanup_gpg EXIT
verify_dump() {
    check_db_checksum "$1"
    local -a statuses
    set +e
    gpg_run --decrypt "$1/public.dump.gpg" 3<<<"$trip_secret" 2>/dev/null |
        pg_restore --exit-on-error --file=- 2>/dev/null |
        node "$backup_lib_dir/dump-inspect.mjs" summary
    statuses=("${PIPESTATUS[@]}")
    set -e
    [[ ${statuses[0]} == 0 && ${statuses[1]} == 0 ]] || fail 'Dump decryption failed (wrong passphrase or damaged file) or invalid dump; source preserved.' DECRYPTION_FAILED
    if [[ ${statuses[2]} == 2 ]]; then
        printf 'REVIEW | historical counts changed; artifacts preserved; restore NOT verified.\n' >&2
        return 2
    fi
    [[ ${statuses[2]} == 0 ]] || fail 'Dump structure verification failed.'
    printf 'PASS | integrity verified; restore NOT verified.\n'
}
if [[ "$command" == verify ]]; then
    [[ $# == 1 ]] || fail 'verify --config FILE DIR'
    check_db_checksum "$1"
    capacity_guard 1 "$1"
    read_secret; verify_dump "$1"; exit 0
fi
[[ "$command" == backup && $# == 2 && $1 == --max-bytes ]] || fail 'backup --config FILE --max-bytes BYTES'
budget=$2
[[ -n "$db_host" && -n "$db_user" && "$db_ca" == /* && -s "$db_ca" && "$db_port" =~ ^[0-9]{1,5}$ && "$db_name" =~ ^[a-zA-Z0-9_-]+$ ]] || fail 'DB config / local CA required.'
((db_port>=1 && db_port<=65535)) || fail 'DB port invalid.'
[[ $(pg_dump --version) == *' 17.'* ]] || fail 'PostgreSQL 17 pg_dump required.'
private_dir "$backup_root/database"
capacity_guard "$budget" "$backup_root/database"
read_secret; confirm_secret
out=$(mktemp -d "$backup_root/database/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
chmod 700 "$out"
export PGCONNECT_TIMEOUT=15 PGSSLMODE=verify-full PGSSLROOTCERT="$db_ca" PGAPPNAME=trip_record_public_backup
if ! pg_dump -W -h "$db_host" -p "$db_port" -U "$db_user" -d "$db_name" --format=custom --schema=public --strict-names --lock-wait-timeout=15s 2>/dev/null |
    (ulimit -f "$(((budget+1023)/1024))"; gpg_run --symmetric --s2k-count 65011712 --s2k-digest-algo SHA256 --cipher-algo AES256 --compress-algo none --output "$out/public.dump.gpg.partial" 3<<<"$trip_secret" 2>/dev/null); then
    fail 'Dump/encryption failed; partial directory retained.'
fi
[[ -s "$out/public.dump.gpg.partial" && $(stat -c %s "$out/public.dump.gpg.partial") -le "$budget" ]] || fail 'Ciphertext size exceeds budget.'
mv -- "$out/public.dump.gpg.partial" "$out/public.dump.gpg"
(cd -- "$out" && sha256sum public.dump.gpg >SHA256SUMS)
verify_dump "$out"
printf 'PASS | public-only backup completed.\n'
