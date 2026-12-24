# Owner media backup runbook

Run from an interactive WSL terminal in this worktree. Production-touching commands
are for the **owner only**. Leave Data API disabled; all database references below
read the existing encrypted dump locally. No application env file is read.

## One-time setup

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-a
umask 077
install -d -m 700 "$HOME/.config/trip-record-backup" "$HOME/trip-record-backups"
# Only copy if this config does not already exist; never overwrite existing config.
test -e "$HOME/.config/trip-record-backup/backup.env" || \
  cp scripts/backup/backup.env.example "$HOME/.config/trip-record-backup/backup.env"
chmod 600 "$HOME/.config/trip-record-backup/backup.env"
${EDITOR:-nano} "$HOME/.config/trip-record-backup/backup.env"
bash scripts/backup/db-public-backup.sh gpg-selftest
```

Fill the placeholders privately. `BACKUP_ROOT` should be the absolute expanded path
of `~/trip-record-backups`. Use a read-only R2 token. Add the highly privileged
Supabase service role key only for the cover job, then remove it. DB password is
never saved here; DB host/user and CA path come from the owner's private settings.
Set optional `R2_PUBLIC_URL` only to the actual media origin; otherwise delete that
line. Save your encryption passphrase separately in a password manager. The offline
selftest expects `PASS | gpg roundtrip bytes=65536` and asks for no user secret.

## Each run: private inventory and capacity plan

```bash
export PATH="/usr/lib/postgresql/17/bin:$PATH"
CONFIG="$HOME/.config/trip-record-backup/backup.env"
RUN="$HOME/trip-record-backups/media/$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 700 "$RUN"
# Choose a cap only after reviewing aggregate capacity. Example: 8 GiB job cap.
BUDGET=8589934592
node scripts/backup/r2-inventory.mjs --config "$CONFIG" --target "$RUN"
node scripts/backup/capacity-plan.mjs --config "$CONFIG" --target "$RUN" \
  --manifest "$RUN/r2-inventory.json" --max-bytes "$BUDGET"
```

Expected output: counts, bytes, original/thumbnail/video/other totals, fixed prefix
shapes (trip_day/covers/flat/other_nested), then `capacity sufficient` with download,
encrypted and staging byte estimates. Individual keys never print. Inventory is
private `r2-inventory.json` (600). Reserve is 50 GiB on **D:** and the target disk.
Stop if `/mnt/d` is unavailable, config permissions fail, or the planner refuses.
Do not bypass reserve or reuse an old free-space measurement.

## Download, encrypt and verify R2

```bash
node scripts/backup/r2-download.mjs --config "$CONFIG" --target "$RUN/r2-objects" \
  --manifest "$RUN/r2-inventory.json" --concurrency 2 --max-bytes "$BUDGET"
bash scripts/backup/media-archive.sh encrypt --config "$CONFIG" \
  --input "$RUN/r2-objects" --manifest "$RUN/r2-inventory.json" \
  --target "$RUN/r2-encrypted" --max-bytes "$BUDGET"
bash scripts/backup/media-archive.sh verify --config "$CONFIG" "$RUN/r2-encrypted"
```

Encryption prompts twice on tty; verification prompts once. Expect aggregate
`downloaded/resumed/bytes_written/attempted_bytes`, `chunks/count/bytes`, checksum
and decrypt-list entry counts, then `PASS | media integrity verified`. This confirms
archive readability, not a remote media restore. SHA256SUMS is alongside the chunks;
object SHA256 receipts are included inside the encrypted chunks. Local inventory,
file lists and receipts contain private keys and remain in the private backup set.

Resume download by repeating the **same** command with the same inventory and target.
Verified files are rehashed and skipped; interrupted `.partial` files restart; there
are at most three application attempts and each consumes byte budget. No remote
objects are changed. If the source ETag changed, stop and create a fresh dated set.
If archive encryption failed, leave it alone and use a **new**, empty archive target,
e.g. `$RUN/r2-encrypted-retry-1`. Never overwrite completed chunks. An individual
object larger than the 2 GiB tar chunk bound refuses; stop for manual review.

## Supabase Storage covers

```bash
node scripts/backup/storage-backup.mjs --config "$CONFIG" --target "$RUN/covers"
node scripts/backup/capacity-plan.mjs --config "$CONFIG" --target "$RUN/covers" \
  --manifest "$RUN/covers/storage-inventory.json" --max-bytes "$BUDGET"
node scripts/backup/storage-backup.mjs --config "$CONFIG" --target "$RUN/covers" \
  --manifest "$RUN/covers/storage-inventory.json" --download \
  --concurrency 2 --max-bytes "$BUDGET"
bash scripts/backup/media-archive.sh encrypt --config "$CONFIG" \
  --input "$RUN/covers/storage-objects" --manifest "$RUN/covers/storage-inventory.json" \
  --target "$RUN/covers/encrypted" --max-bytes "$BUDGET"
bash scripts/backup/media-archive.sh verify --config "$CONFIG" "$RUN/covers/encrypted"
```

List recursively through Storage API only. The `--manifest` download command also
serves as resume; it does not overwrite or relist the inventory. Remove the service
role key from config **after** the downloads finish. Encryption and local reconcile
need no service role key. Do not enable Data API to resolve a Storage access failure.
No cloud integration in this runbook has been executed by the implementation worker.

## Reconcile against the already verified DB backup

Choose the existing **successful** directory privately; do not choose a failed/partial
one. Replace the placeholder in your terminal only. No DB connection is made.

```bash
DB_SET="$HOME/trip-record-backups/database/<successful-timestamp>"
bash scripts/backup/reconcile.sh --config "$CONFIG" --dump-dir "$DB_SET" \
  --kind r2 --manifest "$RUN/r2-inventory.json" --target "$RUN" \
  --report reconcile-r2.json
bash scripts/backup/reconcile.sh --config "$CONFIG" --dump-dir "$DB_SET" \
  --kind storage --manifest "$RUN/covers/storage-inventory.json" --target "$RUN/covers" \
  --report reconcile-storage.json
```

Each prompts for the **dump's** passphrase, which may differ from the media secret.
Checksum → decrypt → pg_restore data-only selected table → COPY parser stays in a
pipe; plaintext SQL never lands on disk. Expected output is counts only. Nonzero
missing/orphan/duplicate values require review, including snapshot timing and
external links; they do not justify deletion or generating missing content. Report
creation refuses to overwrite: omit `--report` to repeat a console-only check.

Stop on checksum/decrypt/parser errors, disk refusal or changed remote objects. Keep
all existing dumps, partial directories and current staging. Copy only verified
ciphertext, required private manifests and independent checksum records to an
owner-chosen offline destination; do not publish private manifests. Restore uploads
and media playback validation remain separate owner work.

## New public DB backup, only if needed

The existing owner backup is already executed and integrity verified. To reverify
without modifying it, or create a **new** set with a 1 GiB ciphertext budget:

```bash
bash scripts/backup/db-public-backup.sh verify --config "$CONFIG" "$DB_SET"
bash scripts/backup/db-public-backup.sh backup --config "$CONFIG" --max-bytes 1073741824
```

New backup prompts for encryption secret + confirmation, then `pg_dump -W` prompts
for the DB password. TLS must verify against the local configured CA. Expected
13 tables and six historical baseline counts: trips=6, trip_members=5, groups=3,
trip_itinerary=118, trip_expenses=100, trip_photos=543. Changed counts produce REVIEW
(exit 2), preserve artifacts and need owner review. Neither command proves restore.
