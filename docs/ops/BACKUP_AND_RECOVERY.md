# Backup and recovery — Phase 0 tooling

**No real backup or production connection was performed in this phase.** These are
operator tools, not scheduled jobs. Running a live backup requires a separately
authorized operation. `--dry-run` is always offline: no credential reads, subprocesses,
network, passphrase creation or output files. No tool reads application `.env.local`.

| State | Meaning | Current result |
|---|---|---|
| Tool ready | Offline helpers, synthetic fixtures and dry-run paths verified | See Phase 0 verification report; live integrations remain untested |
| Backup executed | Remote/local source was read and artifacts written | NOT executed |
| Integrity verified | Full backup set hashes and requested inventory/count comparisons pass | Synthetic tests only; no real backup verified |
| Restore verified | Isolated local restore completed and row counts checked | NOT executed (Docker absent) |

Passing checksums does not prove a database restore, and a schema/config/login status
does not prove remote connectivity. Do not mark the latter states from dry-run output.

## Private storage and capacity

Default location: `/home/frank/trip-record-backups` (outside Git, **chmod 700**,
not cloud-synced). Use a new dated subdirectory per backup; do not overwrite snapshots.
The WSL VHDX resides on Windows **D:**. Last operator context: approximately **79 GB
free**; this is not a current measurement. Deleting Linux files does not automatically
shrink the host VHDX or immediately recover D: capacity.

Both the target filesystem and the Windows VHDX host drive must retain at least
`--min-free-gb 50` (50 GiB; all tool calculations use 1024³). `--max-bytes` is a required
positive per-operation cap for downloads/dumps/encryption/decryption/restore. Estimate
object bytes from inventories; add DB dumps, plaintext tar, extracted drill copy and
encrypted copies. Do not add nominal free space across the two drives: the stricter
limit wins. Reserve headroom for other Windows/WSL writes.

Preflight queries only local disk information. When `powershell.exe` is available it
matches `WSL_DISTRO_NAME` to the Lxss registry `BasePath`, then reads free bytes on
that drive. No network. If unavailable, it refuses unless the operator supplies a
fresh, explicit `--host-drive-free-gb` reading. This manual fallback cannot detect
concurrent writes by other processes; rerun preflight/update the value as needed.
Never blindly reuse the historical 79 GB value. Downloads recheck before **each
file**, reserving all concurrent in-flight sizes; manual free space also subtracts
bytes written during the run. Resume reuses verified whole files, not partial ranges.

```bash
# Offline examples only — safe to run without credentials
node scripts/backup/preflight.mjs --dry-run
node scripts/backup/r2-inventory.mjs --dry-run
node scripts/backup/r2-download.mjs --dry-run
node scripts/backup/db-dump.mjs --dry-run
node scripts/backup/storage-backup.mjs --dry-run
node scripts/backup/encrypt.mjs --dry-run
node scripts/backup/decrypt.mjs --dry-run
node scripts/backup/manifest.mjs --dry-run
node scripts/backup/verify.mjs --dry-run
node scripts/backup/restore-drill.mjs --dry-run
```

For a real capacity-only check (no credentials/network), create the private directory,
then run `preflight.mjs --target <private-dir> --max-bytes <cap> --estimated-bytes
<estimate> --host-drive-free-gb <fresh-reading>`. It stops if either projected free
space is below 50 GiB or the estimate exceeds the cap. Exact equality is permitted.
Disk operations may fail for other reasons even after preflight succeeds.

## Dedicated credentials (never application dotenv)

Only pass `--env-file ~/.config/trip-record-backup/backup.env`. File must be outside
this repo (realpath checked), named `backup.env`, regular, mode 600, at most 64 KiB.
Parent configuration directory should be mode 700. No inheritance from process env,
SDK credential chain, `.env.local`, shell expansion or dotenv fallback. Keep local
restore credentials in a **different** outside-repository directory's `backup.env`.

Supported names in that file (fill manually outside the repository; no values here):

| Names | Use |
|---|---|
| R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET | Explicit R2 account/token/bucket; prefer read-only List/Get token |
| SUPABASE_DB_URL | Dedicated PostgreSQL dump/restore connection URL, percent-encode reserved password characters |
| BACKUP_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Explicit Supabase Storage endpoint and private service key |

The parser accepts plain `NAME=value` or quoted values; duplicate/unknown names are
refused. It does not evaluate `$()`, `${...}`, backticks or backslash escapes.
Credentials and SDK/subprocess errors are never printed. Backup files themselves
contain sensitive data and must be encrypted before being copied elsewhere.
Use a dedicated direct DB connection where available; transaction pooler behavior,
pg_dump server version, certificates and permissions need live operator verification.

## Tools and artifacts

All commands are Node ESM, invoked with `node scripts/backup/<name>.mjs`. Common
flags: `--target`, `--env-file`, `--dry-run`, `--max-bytes`, `--min-free-gb`,
`--host-drive-free-gb`. Only credential-consuming tools require `--env-file`;
local checksum/encryption tools use explicit paths/passphrase only.

| Tool | Additional flags / behavior |
|---|---|
| preflight | `--estimated-bytes`; checks both disks and cap; prints only capacity estimates |
| r2-inventory | Read-only ListObjectsV2 pagination -> `r2-inventory.json` with key,size,etag,last_modified; count/bytes by image/thumb/video; multipart count |
| r2-download | `--manifest <r2-inventory.json>`, `--concurrency 2` (1–8). Target should be `<set>/r2-objects`. Confirms provider/bucket/totals; If-Match on downloads; `.part` + atomic rename; verifies exact size and MD5 only for 32-hex single-part ETags |
| db-dump | `--expect-host <exact-host>` required; optional `--include-auth-users` explicitly sensitive. pg_dump version detected; emits `schema-full.sql` (all schemas, privileges/policies), `baseline-sanitized.sql` (public schema, no owners, retains ACLs), `public-data.sql`; optional `auth-users-SENSITIVE.sql`. Stream byte cap; refuses existing artifacts |
| storage-backup | Recursively lists only `trip-covers` -> `storage-inventory.json`; `--download` downloads into `<target>/storage-objects` using service key and common capacity/verification checks |
| manifest | Creates `sha256-manifest.json` for the completed backup set (excluding itself); rejects symlinks, special files and `.part` artifacts |
| verify | Verifies exact file set + SHA-256; optional `--objects-manifest <inventory> --objects-root <dir>` checks all listed object count/size and available MD5; optional `--expected-rows <json> --actual-rows <json>` compares table/count maps |
| encrypt | `--input <backup-set-dir> --output <outside-input-dir>/set.gpg`, optional `--passphrase-file`; USTAR archive + gpg symmetric AES256. Reserve both temporary tar and encrypted size |
| decrypt | `--input <set.gpg> --output <private-path>/set.tar`, optional `--passphrase-file`; bounded plaintext stdout, no missing-passphrase generation, refuses existing output |
| restore-drill | `--input <set.gpg>`, optional `--scratch-parent <private-dir>`, `--passphrase-file`; decrypts to private scratch, safe USTAR extraction, verifies SHA-256; optional `--restore-db --app-env test --env-file <LOCAL-only backup.env>` attempts empty-local-public-schema restore and count comparison; `--restore-auth-users` explicitly permits the optional sensitive auth.users dump |

Downloads create local SHA-256 receipt sidecars. Multipart ETags **are not MD5**;
remote verification is size-only for multipart/non-MD5 ETags, and resume then requires
a matching local SHA-256 receipt. That receipt verifies local consistency, not a
cryptographic proof against the remote source. Run the whole-set SHA-256 manifest
and inventory comparison after downloads. Unsafe keys, traversal, reserved sidecar
suffixes, file/directory collisions and symlink paths are refused. Repeated listings
are not immutable snapshots; a changing source can require relisting/retrying.

`db-dump` uses PG* environment variables instead of putting passwords on process
arguments. PGPASSFILE=/dev/null and psql -X prevent inherited password/service/rc
fallbacks; URL connection override options are refused. Local and remote database
URLs are both allowed for **read-only dump**, explicitly labeled in db-metadata.json.
Remote URLs default to verify-full TLS. Use correct certificates; do not weaken
verification to work around a connection failure without an operator decision.

Each dump has its own pg_dump snapshot. `row-counts.json` uses sequential `psql`
counts when available; otherwise records BLOCKED. It is **not** a shared snapshot
with the dumps. For precise recovery/count comparisons, quiesce writers or add a
separately reviewed exported-snapshot workflow; this phase does not suspend production.
`updated_at`/triggers/policies/grants/roles and hosted platform compatibility need review
of the real dump. The inferred repository baseline is not a substitute for a backup.

The baseline-sanitized artifact is a **public-schema/no-owner** recovery input, not
a verified portable migration or a scrub of SQL comments/defaults/ACL role names.
Review it before ever versioning it. Full schema and public data can contain sensitive
values; optional auth.users contains account metadata/password hashes and is flagged
SENSITIVE. OAuth identity/session tables, auth.identities, Supabase platform roles,
R2 CORS, Vercel settings and Google credentials are not recovered by public-data restore.

## Encryption and key recovery

Live encryption creates a missing passphrase at
`~/.config/trip-record-backup/passphrase` using 32 random bytes encoded as base64,
mode 600; its directory is private. **Only its path is printed.** Store a separate
copy in a password manager and test access before trusting encrypted backups.
Never commit, log, cloud-sync or keep the sole passphrase copy alongside ciphertext.
If the key is lost, symmetric encryption cannot be recovered. Decrypt refuses to
generate a new key. Existing passphrase permissions must be private.

Plaintext source dumps remain until an operator verifies encrypted recovery and
chooses a retention policy. Temporary tar/partial cipher files are removed on handled
failure/success, but a crash can leave plaintext partials in private directories.
No secure-erasure claim is made for SSDs or WSL VHDX. Include the original SHA-256
manifest inside the encrypted archive. Copy ciphertext and its separately recorded
SHA-256 to an independent offline destination after verification; redundancy and
retention are operator tasks, not automatic remote writes in this toolset.

## Restore drill and limits

The extractor accepts only regular USTAR files/directories produced by encrypt,
with capacity limits and checked header checksums. It rejects traversal, links,
duplicate names, special entries and extension headers. Scratch is mode 700 under
an explicitly chosen parent (default /tmp); plaintext files are mode 600. Budget
for both decrypted archive and extracted copy. Scratch is retained for inspection;
remove it manually under an approved retention policy.

Database restore calls the same Test Database Guard with **localOnly=true**, requiring
an explicit development/test APP_ENV argument and local API + DB endpoints from the
dedicated LOCAL `backup.env`. Remote allowlists cannot bypass it. The service role key
supplies the guard's explicit API-key presence input; credentials still come only from
that file. It requires a reachable psql connection and an **empty public schema**;
it never drops/resets an existing schema. On a fresh local Supabase instance, do not
apply the repo inferred baseline before this drill. Bound members reference auth.users. For an empty local Supabase with those bindings,
include the optional sensitive dump during backup and explicitly pass
`--restore-auth-users` during the drill; it additionally requires EMPTY local auth.users.
The order is public schema, optional auth.users data, then public data. Without the
necessary Auth records (or on vanilla PostgreSQL without preprovisioned Supabase
schemas/roles), restore can fail; it never invents synthetic identities for real
backups or drops foreign keys to force success. This does not restore auth.identities
or complete login capability.

Restore uses one transaction with
`psql -X --set=ON_ERROR_STOP=1` for sanitized public schema + data; the full hosted
schema dump is retained but not blindly replayed into Supabase-managed schemas.

Without `--restore-db` or without local PostgreSQL, the tool reports **BLOCKED** and
exits 2 after integrity checks. A row-count match marks **public DB restore only**;
auth users/identities, Storage uploads, media HTTP playback, OAuth and complete service
recovery are not verified. Storage/R2 restores (uploads) are intentionally absent:
these tools only list/download remote sources. Never point a local endpoint at an SSH
forward to production; host guards cannot identify what a local port forwards to.
