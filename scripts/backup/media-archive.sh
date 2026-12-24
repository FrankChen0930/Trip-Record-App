#!/usr/bin/env bash
source "$(dirname -- "$0")/lib.sh"
command=${1:-}; shift || true
load_config "$@"; shift 2
need_tty
init_gpg; trap cleanup_gpg EXIT
if [[ "$command" == encrypt ]]; then
    # prepare validates config, input, manifests, local checksums and capacity first.
    args=("$@")
    target= input= budget=
    while [[ $# -gt 0 ]]; do
        [[ $# -ge 2 ]] || fail 'Missing argument.'
        case "$1" in
            --target) target=$2;; --input) input=$2;; --max-bytes) budget=$2;;
            --manifest|--chunk-bytes) ;; *) fail 'Unsupported archive option.';;
        esac
        shift 2
    done
    [[ -n "$target" && -n "$input" && -n "$budget" ]] || fail '--target --input --manifest --max-bytes required.'
    node "$backup_lib_dir/media-archive.mjs" --config "$config" "${args[@]}"
    read_secret; confirm_secret
    for list in "$target"/chunk-*.files; do
        [[ -e "$list" ]] || continue
        capacity_guard "$budget" "$target"
        dest=${list%.files}.tar.gpg
        [[ ! -e "$dest" && ! -e "$dest.partial" ]] || fail 'Existing archive refused; use a fresh archive directory.'
        if ! tar --format=ustar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode=600 --no-recursion -C "$input" --null --verbatim-files-from -T "$list" -cf - 2>/dev/null |
            (ulimit -f "$(((budget+1023)/1024))"; gpg_run --symmetric --cipher-algo AES256 --compress-algo none --s2k-count 65011712 --output "$dest.partial" 3<<<"$trip_secret" 2>/dev/null); then
            fail 'Archive failed; private staging preserved; retry into a fresh archive directory.'
        fi
        mv -- "$dest.partial" "$dest"
    done
    : >"$target/SHA256SUMS.partial"
    for cipher in "$target"/chunk-*.tar.gpg; do
        [[ -e "$cipher" ]] || continue
        (cd -- "$target" && sha256sum "$(basename -- "$cipher")") >>"$target/SHA256SUMS.partial"
    done
    mv -- "$target/SHA256SUMS.partial" "$target/SHA256SUMS"
elif [[ "$command" == verify ]]; then
    [[ $# == 1 ]] || fail 'verify --config FILE ARCHIVE_DIR'
    target=$1
    read_secret
else fail 'Use encrypt or verify.'
fi
node "$backup_lib_dir/media-archive.mjs" checksums "$target"
for cipher in "$target"/chunk-*.tar.gpg; do
    [[ -e "$cipher" ]] || continue
    gpg_run --decrypt "$cipher" 3<<<"$trip_secret" 2>/dev/null |
        tar -tf - 2>/dev/null |
        node -e 'let n=0;require("node:readline").createInterface({input:process.stdin}).on("line",()=>n++).on("close",()=>console.log(JSON.stringify({listed_entries:n})))' || fail 'Decrypt/list verification failed.'
done
printf 'PASS | media integrity verified; remote restore NOT verified.\n'
