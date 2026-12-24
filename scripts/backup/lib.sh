#!/usr/bin/env bash
# Shared by operator-only scripts. Never source backup.env as shell code.
set +x
set +a
set -euo pipefail
umask 077
ulimit -c 0
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
export LC_ALL=C
unset trip_secret trip_confirm confirm PGPASSWORD PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS PGDATABASE PGUSER PGHOST PGPORT PGSSLMODE PGSSLROOTCERT PGSSLCERT PGSSLKEY PGSSLCRL PGSSLCRLDIR PGSSLNEGOTIATION PGCHANNELBINDING PGREQUIRESSL PGREQUIREAUTH PGHOSTADDR PGTARGETSESSIONATTRS PGLOADBALANCEHOSTS GNUPGHOME
export PGPASSFILE=/dev/null
backup_lib_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
export PATH="/usr/lib/postgresql/17/bin:$PATH"
fail() { printf 'STOP | %s\n' "$*" >&2; exit 1; }
need_tty() { [[ -t 0 && -t 1 ]] || fail 'Interactive tty required; no piped passphrases.'; }
private_dir() {
    mkdir -p -- "$1"
    [[ ! -L "$1" && -d "$1" && $(stat -c %u -- "$1") == "$UID" ]] || fail 'Unsafe directory.'
    [[ $((8#$(stat -c %a -- "$1") & 077)) == 0 ]] || fail 'Directory must be private (700).'
}
load_config() {
    [[ ${1:-} == --config && -n ${2:-} ]] || fail '--config outside-repo backup.env required.'
    config=$2
    local config_data
    config_data=$(mktemp)
    if ! node "$backup_lib_dir/config-cli.mjs" --config "$config" --shell 3>"$config_data"; then
        rm -f -- "$config_data"; fail 'Config refused.'
    fi
    mapfile -d '' -t settings <"$config_data"
    rm -f -- "$config_data"
    backup_root=${settings[0]}; db_host=${settings[1]}; db_user=${settings[2]}
    db_port=${settings[3]:-5432}; db_name=${settings[4]:-postgres}; db_ca=${settings[5]}
    unset settings
}
read_secret() {
    need_tty
    IFS= read -r -s -p 'Backup passphrase: ' trip_secret </dev/tty || fail 'No passphrase.'
    printf '\n'
    [[ -n "$trip_secret" ]] || fail 'Empty passphrase.'
}
confirm_secret() {
    local confirm
    IFS= read -r -s -p 'Confirm backup passphrase: ' confirm </dev/tty || fail 'No confirmation.'
    printf '\n'
    [[ "$trip_secret" == "$confirm" ]] || fail 'Passphrases differ.'
}
gpg_opts=(--no-options --batch --no-tty --no-symkey-cache --pinentry-mode loopback --passphrase-fd 3)
# Empty environment prevents inherited GPG configuration and command hooks.
gpg_run() { env -i PATH="$PATH" HOME="$gpg_home" LC_ALL=C gpg --homedir "$gpg_home" "${gpg_opts[@]}" "$@"; }
init_gpg() { gpg_home=$(mktemp -d); chmod 700 "$gpg_home"; }
cleanup_gpg() {
    unset trip_secret
    if [[ -n ${gpg_home:-} ]]; then
        gpgconf --homedir "$gpg_home" --kill gpg-agent >/dev/null 2>&1 || true
        rm -rf -- "$gpg_home"
    fi
}
capacity_guard() {
    local budget=$1 dest=$2 host_kb local_kb
    [[ "$budget" =~ ^[1-9][0-9]*$ && ${#budget} -le 15 ]] || fail 'Positive bounded byte budget required.'
    mountpoint -q /mnt/d || fail '/mnt/d is not mounted.'
    host_kb=$(df -Pk /mnt/d | awk 'END {print $4}')
    local_kb=$(df -Pk -- "$dest" | awk 'END {print $4}')
    [[ "$host_kb" =~ ^[0-9]+$ && "$local_kb" =~ ^[0-9]+$ ]] || fail 'Cannot measure capacity.'
    ((host_kb*1024-budget >= 50*1024*1024*1024 && local_kb*1024-budget >= 50*1024*1024*1024)) || fail 'Capacity below 50 GiB reserve plus job budget.'
}
check_db_checksum() { node "$backup_lib_dir/dump-inspect.mjs" checksum "$1"; }
