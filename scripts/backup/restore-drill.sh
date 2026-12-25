#!/usr/bin/env bash
source "$(dirname -- "$0")/lib.sh"
# Probe before config/tty so missing-server guidance is usable offline.
for tool in initdb postgres pg_ctl; do
    if [[ ! -x /usr/lib/postgresql/17/bin/$tool ]]; then
        if rg -l pgdg /etc/apt/sources.list.d >/dev/null 2>&1; then printf 'INFO | PGDG apt source confirmed.\n'; fi
        printf '%s\n' 'STOP | PostgreSQL 17 server binaries missing. Owner commands:' \
          'sudo apt-get install -y postgresql-17' \
          'sudo systemctl disable --now postgresql' \
          '# If WSL has no systemd: sudo service postgresql stop' >&2
        exit 2
    fi
done
node "$backup_lib_dir/operator-options.mjs" restore-drill "$@" || exit $?
load_config "$@"; shift 2
need_tty
keep=false preserve=false dump_dir= budget= port=55479
while [[ $# -gt 0 ]]; do
    case "$1" in
        --keep) keep=true; shift;;
        --preserve-owner-acl) preserve=true; shift;;
        --dump-dir) dump_dir=${2:?}; shift 2;;
        --max-bytes) budget=${2:?}; shift 2;;
        --port) port=${2:?}; shift 2;;
        *) fail 'Unknown drill option.';;
    esac
done
[[ -n "$dump_dir" && -n "$budget" && "$port" =~ ^[0-9]{5}$ ]] || fail '--dump-dir --max-bytes required; high port only.'
((port>=49152 && port<=65535)) || fail 'Port must be 49152..65535.'
[[ $UID != 0 ]] || fail 'Run as normal user.'
check_db_checksum "$dump_dir"
private_dir "$HOME/trip-record-restore-drill"
capacity_guard "$budget" "$HOME/trip-record-restore-drill"
work=$(mktemp -d "$HOME/trip-record-restore-drill/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
private_dir "$backup_root/drills"
report=$(mktemp -d "$backup_root/drills/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
chmod 700 "$work" "$report"
init_gpg
started=false success=false monitor=
cleanup() {
    cleanup_gpg
    if [[ -n "$monitor" ]]; then kill "$monitor" >/dev/null 2>&1 || true; wait "$monitor" 2>/dev/null || true; fi
    if [[ ! -e "$report/restore-drill.json" ]]; then
        node - "$report" <<'JS' 2>/dev/null || true
const fs=require('node:fs');const p=process.argv[2];
const r={status:'STOP',restore_verified:false,reason:'Drill stopped before aggregate validation completed'};
fs.writeFileSync(p+'/restore-drill.json',JSON.stringify(r)+'\n',{flag:'wx',mode:0o600});
fs.writeFileSync(p+'/restore-drill.md','# Public restore drill\n\nSTOP: aggregate validation did not complete.\n',{flag:'wx',mode:0o600});
JS
    fi
    if [[ "$started" == true && ( "$keep" != true || "$success" != true ) ]]; then
        pg_ctl -D "$work/data" -m immediate -w stop >/dev/null 2>&1 || true
    fi
    if [[ "$success" == true && "$keep" != true ]]; then rm -rf -- "$work"; fi
}
trap cleanup EXIT
read_secret
initdb -D "$work/data" --auth-local=trust --auth-host=reject --no-locale -E UTF8 >/dev/null 2>&1 || fail 'initdb failed.'
mkdir -m 700 "$work/socket"
# Discard server diagnostics; statements/DETAIL can contain sensitive row values.
started=true
pg_ctl -D "$work/data" -l /dev/null -o "-k $work/socket -p $port -c listen_addresses='' -c log_min_messages=fatal -c log_min_error_statement=panic" -w start >/dev/null 2>&1 || fail 'Local cluster start failed.'
# The server writes data files; monitor total bytes and both filesystem reserves.
(
    while sleep 1; do
        size=$(du -sb "$work" | awk '{print $1}')
        if ((size>budget)) || ! (capacity_guard 1 "$work") >/dev/null 2>&1; then
            : >"$work/budget-exceeded"
            pg_ctl -D "$work/data" -m immediate -w stop >/dev/null 2>&1 || true
            exit 0
        fi
    done
) &
monitor=$!
export PGHOST="$work/socket" PGPORT="$port" PGUSER
PGUSER=$(id -un)
export PGDATABASE=drill PGSSLMODE=disable
createdb -w drill >/dev/null 2>&1 || fail 'Cannot create local drill database.'
psql -X -w -v ON_ERROR_STOP=1 >/dev/null 2>&1 <<'SQL' || fail 'Compatibility prerequisites failed.'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE supabase_admin NOLOGIN;
CREATE ROLE authenticator NOLOGIN;
DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres') THEN CREATE ROLE postgres NOLOGIN; END IF; END $$;
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE SCHEMA storage;
CREATE TABLE auth.users(id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';
DO $$ DECLARE e text; BEGIN FOREACH e IN ARRAY ARRAY['pgcrypto','uuid-ossp'] LOOP
 IF EXISTS(SELECT FROM pg_available_extensions WHERE name=e) THEN EXECUTE format('CREATE EXTENSION IF NOT EXISTS %I WITH SCHEMA extensions',e); END IF;
END LOOP; END $$;
SQL
# Some public dumps create the schema; others rely on initdb's default public.
# Inspect schema SQL only in a pipe and remove the EMPTY default only when needed.
creates_public=$(gpg_run --decrypt "$dump_dir/public.dump.gpg" 3<<<"$trip_secret" 2>/dev/null |
    pg_restore --schema-only --file=- 2>/dev/null |
    node "$backup_lib_dir/dump-inspect.mjs" schema-mode) || fail 'Schema stream inspection failed.'
if [[ "$creates_public" == 1 ]]; then
    psql -X -w -v ON_ERROR_STOP=1 -c 'DROP SCHEMA public' >/dev/null 2>&1 || fail 'Empty schema preparation failed.'
fi
# Seed only referenced UUIDs from this dump, never synthetic users/emails/credentials.
gpg_run --decrypt "$dump_dir/public.dump.gpg" 3<<<"$trip_secret" 2>/dev/null |
    pg_restore --data-only -t trip_members --file=- 2>/dev/null |
    node "$backup_lib_dir/drill-report.mjs" auth-stubs |
    psql -X -w -v ON_ERROR_STOP=1 >/dev/null 2>&1 || fail 'Auth dependency stub extraction failed.'
restore_opts=()
[[ "$preserve" == true ]] || restore_opts=(--no-owner --no-acl)
# Stream diagnostics to sanitizer; never persist raw pg_restore errors or SQL.
mkfifo -m 600 "$work/errors.pipe"
node "$backup_lib_dir/drill-report.mjs" errors "$report" <"$work/errors.pipe" &
sanitizer=$!
set +e
gpg_run --decrypt "$dump_dir/public.dump.gpg" 3<<<"$trip_secret" 2>/dev/null |
    pg_restore "${restore_opts[@]}" --dbname=drill > /dev/null 2>"$work/errors.pipe"
statuses=("${PIPESTATUS[@]}")
wait "$sanitizer"
sanitizer_status=$?
set -e
[[ "$sanitizer_status" == 0 ]] || fail 'Error sanitizer failed.'
[[ ${statuses[0]} == 0 ]] || fail 'Decryption failed.'
# Disk usage check is a stop condition; reserve is rechecked after restore as well.
[[ ! -e "$work/budget-exceeded" ]] || fail 'Capacity watchdog stopped the cluster.'
[[ $(du -sb "$work" | awk '{print $1}') -le "$budget" ]] || fail 'Drill exceeded job budget.'
capacity_guard 1 "$work"
node "$backup_lib_dir/drill-report.mjs" report "$report" "${statuses[1]}" "$preserve" || fail 'Drill REVIEW; sanitized report retained; cluster stopped.'
success=true
kill "$monitor" >/dev/null 2>&1 || true
wait "$monitor" 2>/dev/null || true
monitor=
printf 'PASS | public restore verified with auth dependency stubs; complete Auth/Storage recovery NOT verified.\n'
if [[ "$keep" == true ]]; then
    printf 'INFO | kept cluster; stop with pg_ctl -D "$HOME/trip-record-restore-drill/<run>/data" -m fast -w stop\n'
fi
