# Backup and recovery — 2026-12-25

Production **Data API / PostgREST is disabled by the owner and must stay disabled**.
These backup tools never call `/rest/v1`. PostgreSQL dump access, Storage API and
R2 S3 access are separate. Only the owner runs commands that contact those services.
No task in this work-line read application `.env.local`, connected to production,
or changed an existing backup. The inferred repository migration remains inferred.

| Source | Tool ready | Executed | Integrity verified | Restore verified |
|---|---|---|---|---|
| DB, **public only** | Yes; shell guards/GPG and synthetic parsers tested; new live flow untested | **Owner: 2026-12-24** | **Owner: 2026-12-24** — SHA256, decrypt, pg_restore SQL stream, 13 tables, six counts | **No** — server package absent |
| R2 originals / thumbnails / videos | Synthetic download/resume/receipts and local archive smoke tested | No | No real media set | No |
| Supabase Storage covers | Shared helpers tested; live Storage integration untested | No | No real cover set | No |

These are four distinct states. The owner's already verified encrypted dump is under
`~/trip-record-backups/database/<timestamp>/`, containing `public.dump.gpg` and
`SHA256SUMS`. **Never modify, move or delete it. Leave the two earlier failed/partial
backup directories alone as well.** Their existence is not successful backup evidence.
No private directory names, row data, object keys, URLs or personal identifiers belong
in published reports. Public table/schema/role identifiers and aggregate counts are safe.

## Private configuration

Owner setup and exact per-run commands are in [MEDIA_BACKUP_RUNBOOK.md](MEDIA_BACKUP_RUNBOOK.md)
and [RESTORE_DRILL_RUNBOOK.md](RESTORE_DRILL_RUNBOOK.md). Copy
`scripts/backup/backup.env.example` to `~/.config/trip-record-backup/backup.env`.
Use mode **600**, owner=current user; config and backup directories mode **700**.
Specify `--config` explicitly. Config must be a small regular file named `backup.env`,
outside this repository after realpath resolution. Backup root must also be outside
this repository. Targets must be beneath that root; symlink object paths are refused.
The file is parsed as literal `NAME=value`, never sourced or evaluated. Use absolute
paths; no `$HOME` or `~` expansion. Unknown/duplicate names are refused.

| Config names | Purpose |
|---|---|
| DB_HOST, DB_USER, DB_PORT, DB_NAME | DB endpoint, no password in config; `pg_dump -W` prompts |
| DB_CA_PATH | Local trusted CA; `PGSSLMODE=verify-full` is mandatory |
| BACKUP_ROOT | Private root for new backup sets and sanitized drill reports |
| R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY | Dedicated **read-only** List/Get token |
| R2_PUBLIC_URL | Optional exact media origin for legacy URL-only row mapping; absent means no guessing |
| BACKUP_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Storage API only, bucket `trip-covers` |

The Storage service role key is **highly privileged**. Prefer adding it only for the
owner's cover-backup run, then removing it from this local config. Never put credentials
in argv, terminal logs, Git or chat. No passphrase file is used: shell scripts read a
secret from the interactive tty, pass it to GPG on **fd 3**, and unset it on exit.
The backup secret and its confirmation are never exported or passed in argv. Keep a
separate recoverable copy in a password manager. GPG uses an isolated temporary home,
`--no-options`, no cache and AES256. `umask 077`, `ulimit -c 0` apply in every shell tool.

## Tools

| Entry point | Behavior |
|---|---|
| `db-public-backup.sh backup` | `pg_dump 17 -W`, custom public-schema archive, TLS CA verification, bounded ciphertext `.partial` then rename, SHA256SUMS and local streaming verification |
| `db-public-backup.sh verify` | Reads an existing set without modifying it; checksum → GPG decrypt → `pg_restore --file=-` → aggregate table/COPY counts |
| `db-public-backup.sh gpg-selftest` | Offline random-file encrypt/decrypt roundtrip with a throwaway secret; no config or user secret |
| `r2-inventory.mjs` | ListObjectsV2 only, pagination guard; private inventory of key/size/etag/last_modified, aggregate kind and prefix-shape summary |
| `capacity-plan.mjs` | Budgets download + ciphertext + staging; refuses if cap or either disk reserve would be exceeded |
| `r2-download.mjs` | GetObject only, If-Match, bounded concurrency 1–8 (default 2), three application attempts, whole-file resume, `.partial` then rename, local SHA256 receipts |
| `storage-backup.mjs` | Storage API recursive listing and optional guarded download; `--manifest` resumes without relisting; no PostgREST |
| `media-archive.sh encrypt / verify` | Verified objects + SHA receipts into deterministic USTAR chunks (≤2 GiB tar each), streamed to GPG, SHA256SUMS, decrypt/list checks |
| `reconcile.sh` | Existing encrypted dump → data-only selected-table COPY stream → in-process parser → counts only; no plaintext SQL on disk |
| `restore-drill.sh` | Throwaway normal-user PG17 cluster, unix socket only, prerequisite stubs, public restore, aggregate JSON/Markdown reports and automatic stop |
| `manifest.mjs / verify.mjs` | Optional whole-set private SHA256 manifest and object comparison |

Old `db-dump.mjs`, `encrypt.mjs`, `decrypt.mjs`, `restore-drill.mjs` live entrypoints
now refuse and direct operators to the tty shell tools. Their former passphrase-file
and database-URL restore flows are retired. `--dry-run` on the existing Node entrypoints
remains offline (no config/network/output files). `--env-file` is not an alternative to
`--config`. Fixed disk reserve is 50 **GiB**; a smaller legacy flag cannot lower it.

## Capacity, resuming and integrity limits

Every bulk job checks the backup filesystem **and mounted `/mnt/d`**, preserving
50 GiB on both and budgeting planned work. No manual free-space override is accepted.
WSL's virtual free space does not establish Windows D: free space. Historical 79 GB
figures are not current measurements. VHDX space is not automatically reclaimed by
Linux deletion. Concurrent unrelated disk writes can still cause failure.

`--max-bytes` is a positive job budget, not an inventory count. The planner includes
download bytes, encrypted output with headers/receipts and conservative staging;
archive production actually streams tar and avoids a plaintext staging tar. Each
attempted file reserves its full byte size against the download run budget; retries
also consume it conservatively. Verified existing files consume no download budget.
A very small budget may stop a run; repeat the **same inventory and target** with a
sufficient budget. The initial footprint guard remains conservative on resumed sets.
The cluster drill monitors space/size while restoring and checks again afterward.

A 32-hex single-part ETag is checked as MD5. Multipart/other ETags are **not MD5**:
exact size + SHA256 receipt recorded after download establishes local consistency,
not independent remote cryptographic integrity. Corruption of same-size local files
invalidates resume. No partial-byte range continuation; interrupted files restart.
Inventories are not immutable cloud snapshots; a changing remote set may require a
new dated inventory. There is **no remote Delete/Put/Copy command path** in R2 backup
modules, protected by a source regression test. Storage listing uses POST read
operations; no upload/delete endpoint is used.

Encryption refuses an existing/nonempty archive target. After interruption, keep
that directory and use a fresh archive target; reuse verified downloaded objects.
It does not automatically delete plaintext objects, receipts or manifests. Manifests
with keys stay mode 600 in the private backup directory. Cipher hashes authenticate
local consistency only; retain an independent checksum copy and verified encrypted
copy offline. SSD/WSL deletion is not secure erasure. Do not delete source staging or
old backups as part of this procedure.

## Reconciliation rules and scope

App sources: `app/api/photos/presign/route.ts`, `features/photos/api.ts`,
`features/photos/lib/keys.ts`, `scripts/backfill-thumbs.mjs`, `features/trips/api.ts`.
R2 keys are `trips/<trip-id>/day<0..99>/<filename>.<extension>`. For `is_storage=true`,
`storage_path` is authoritative; URL-only legacy rows map only with an exact configured
R2 origin. Invalid storage paths are counted as unmapped/missing; external links are
counted separately, never downloaded. The thumbnail rule is **remove the final
extension and append `_thumb.webp`**, preserving the stem/case; videos `.mp4/.mov`
(case insensitive) do not require thumbnails. Imported stems may contain underscores.
No attempt is made to recreate missing media or thumbnails.

Photos extraction retains only id/url/storage_path/is_storage/created_at in memory.
Counts include rows, matched/missing row objects, distinct expected thumbnails,
missing/orphan thumbnails, orphan non-thumbnail objects, duplicate references (extra
references beyond the first), external URLs, storage rows and unmapped storage rows.
Orphan counts compare one dump snapshot to one inventory, so review timestamp skew.
**543 photo rows never implies 543 objects**: duplicates, external links, thumbnails
and orphan files all change cardinality.

Covers use `trips.cover_url`, exact Supabase origin and
`/storage/v1/object/public/trip-covers/covers/<filename>`. The app generates those
keys through `uploadCover`. Other/external cover URLs count separately. Reconciliation
reports never contain keys or URLs. Public-schema backup excludes Auth accounts,
identities/sessions, platform schemas and external service settings. A successful
public restore with auth UUID dependency stubs does not verify login, complete
Supabase service recovery, or uploading/playing back media.
