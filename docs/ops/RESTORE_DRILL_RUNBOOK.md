# Owner public-schema restore drill

This is a **local PG17 drill**, independent of Docker and Data API. Data API remains
disabled. Run as the normal WSL user; no production/cloud connection is made. The
existing encrypted dump is only read. Do not use or clean up failed backup directories.

## One-time prerequisite: PG17 server package

Verified locally on 2026-12-25: `psql`, `pg_dump`, `pg_restore` **17.12**, GnuPG
**2.4.4**, PGDG entry `/etc/apt/sources.list.d/pgdg.sources`; no Docker, `initdb`,
`postgres` or `pg_ctl`. Owner-confirmed production version is **17.6**. Client tools
alone cannot start a cluster. The worker has no sudo and installed no dependencies.

Owner commands (the PGDG source is already configured):

```bash
sudo apt-get install -y postgresql-17
sudo systemctl disable --now postgresql
# If WSL reports that systemd is unavailable, stop the service using:
sudo service postgresql stop
# Do not start a system database for this drill.
export PATH="/usr/lib/postgresql/17/bin:$PATH"
initdb --version
postgres --version
pg_ctl --version
```

The fallback `service ... stop` applies when `systemctl` is unavailable; do not leave
the package's default system service running. The drill starts its own cluster only.
Without server binaries, `restore-drill.sh` exits **2**, confirms the PGDG entry if
present, and prints the exact installation/stop commands before reading config/secrets.
Full Supabase Auth/Storage testing still needs separate infrastructure (e.g. Docker).

## Each run

Use the config setup from [MEDIA_BACKUP_RUNBOOK.md](MEDIA_BACKUP_RUNBOOK.md).
DB host/user and service role key are **not used** by the local drill. Replace the
successful timestamp privately. Keep all existing backup sets untouched.

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-a
CONFIG="$HOME/.config/trip-record-backup/backup.env"
DB_SET="$HOME/trip-record-backups/database/<successful-timestamp>"
bash scripts/backup/db-public-backup.sh verify --config "$CONFIG" "$DB_SET"
bash scripts/backup/restore-drill.sh --config "$CONFIG" --dump-dir "$DB_SET" \
  --max-bytes 1073741824
```

Both commands prompt on tty for the dump's secret, never the DB password. Default
high port is **55479**; optional `--port` must be 49152–65535. Cluster lives under
`~/trip-record-restore-drill/<timestamp-random>/data`. Socket is a private sibling
`socket/` directory; `listen_addresses=''` means **no TCP listener**. Only local
socket trust auth is used, host auth is reject, psql uses `-X -w`. No connection URL
or forwarded TCP port is accepted. Config target cannot redirect the restore.

A 50 GiB reserve on mounted `/mnt/d` and the local filesystem is mandatory, plus
the job byte budget. The server's total directory size/reserves are checked during
restore (one-second watchdog) and afterward; stop can lag a write by one sampling
interval. Give the job sufficient headroom. No claim of exact per-byte server quota
is made. A capacity failure stops the cluster and preserves private scratch/report.

## What is restored and checked

1. Verify encrypted dump SHA256 before decrypting. No SQL plaintext file is written.
2. `initdb` creates a new UTF-8 throwaway normal-user PG17 cluster. Roles
   anon/authenticated/service_role/supabase_admin/authenticator are **NOLOGIN**;
   a postgres NOLOGIN role is added if absent. Create auth/extensions/storage schemas,
   minimal `auth.users(id uuid primary key, email text)`, and `auth.uid()` returning NULL.
   Install pgcrypto and uuid-ossp in extensions **if available**. Other unavailable
   hosted extensions/dependencies cause review; they are not silently replaced.
3. Read only referenced `trip_members.user_id` UUIDs from the dump into in-memory
   dependency stubs in local `auth.users`, with email NULL. This lets real public
   FKs validate for the owner's **2 bound / 3 unbound** members. Stubs are **not**
   exported Auth accounts or invented login identities; no credentials, emails,
   identities or sessions are restored. No FK is dropped to force success.
4. Inspect schema SQL in a pipe; if the dump explicitly creates public, remove only
   initdb's empty default public schema first to avoid a duplicate-schema error.
   Stream decrypt into `pg_restore --dbname=drill`. Default uses **--no-owner --no-acl**.
   Repeat in a fresh cluster with **--preserve-owner-acl** to test owners/grants:

   ```bash
   bash scripts/backup/restore-drill.sh --config "$CONFIG" --dump-dir "$DB_SET" \
     --max-bytes 1073741824 --preserve-owner-acl
   ```

   Missing original owner roles or hosted privileges cause REVIEW; retain the
   sanitized object-OID report for review. Raw pg_restore errors/SQL/server logs are
   never saved, since DETAIL/STATEMENT can contain row values. Captured identifiers
   are numeric TOC/catalog/object OIDs, never data or arbitrary object names.
5. Count all **13** expected public tables. Six historical baseline counts must match:

   | Table | Rows |
   |---|---:|
   | trips | 6 |
   | trip_members | 5 |
   | groups | 3 |
   | trip_itinerary | 118 |
   | trip_expenses | 100 |
   | trip_photos | 543 |

   Verify each actual FK with a NULL-aware anti-join (including composite keys),
   report orphan counts and validation flags; count indexes (and invalid indexes),
   constraints, functions, user triggers, installed extensions, RLS enabled/forced
   flags, grants for known service roles, and auth/storage schema dependency counts.
   Check owned sequence positions against column maxima. Unowned sequences require
   manual review. Unexpected tables are counted without disclosing their names.
6. Write aggregate `restore-drill.json` and `restore-drill.md` (600) under
   `$BACKUP_ROOT/drills/<timestamp-random>/` (700), print the sanitized JSON summary.
   PASS requires successful pg_restore, exact table set and baseline, valid/clean FKs,
   valid indexes and checked sequence positions. Partial owners/ACLs are explicitly
   labeled; no ACL security equivalence is claimed by the default run.
7. On success stop the cluster and remove **only this run's generated drill scratch**;
   sanitized report stays. On failure stop the cluster and retain scratch. No backup
   dump, media, or earlier failed directory is modified, moved or deleted.

## Expected outcomes, stop conditions and keep/resume

Expect aggregate JSON with status `PASS`, table counts, `baseline_matches:true`,
`fk_clean:true`, `sequences_valid:true`, then public-restore PASS. A count difference
may reflect a newer dump and needs review; it never silently updates the historical
baseline. Any checksum, decryption, restore, query, FK, index, sequence or disk failure
is a stop/review. Do not disable constraints or relax SSL to obtain PASS. Reports
mark that public restoration with dependency stubs does not establish Auth recovery.

The drill always creates a fresh cluster. There is no resume into a partially restored
DB. Fix the prerequisite and rerun against the same immutable dump. For inspection:

```bash
bash scripts/backup/restore-drill.sh --config "$CONFIG" --dump-dir "$DB_SET" \
  --max-bytes 1073741824 --keep
# After inspection, privately choose this run's directory (never a backup directory):
DRILL_SET="$HOME/trip-record-restore-drill/<this-run>"
/usr/lib/postgresql/17/bin/pg_ctl -D "$DRILL_SET/data" -m fast -w stop
# After confirming it is the disposable drill directory, owner may remove it.
```

`--keep` retains a **successful** running local cluster for inspection; failures always
stop. Signals/errors trigger stop; an uncatchable kill or WSL crash may require manual
`pg_ctl ... stop` afterward. Never remove scratch while the cluster runs. Test-only
stubs must never be exported or inserted into production Auth.

## Test evidence and remaining limit

The worker tested GPG encrypt/decrypt roundtrip; synthetic media tar→GPG→checksum→
decrypt-list with tty secret delivery (capacity commands mocked for that smoke);
COPY parsing, key mapping/reconcile, permissions/capacity guards, download/resume/
retry/hash checks, report builders/error sanitization, and catalog SQL + FK anti-joins
against existing in-memory **PGlite** synthetic fixtures. No production data was used.

The **PG17 initdb→pg_restore drill is not tested end-to-end**: server binaries are
absent, Docker absent, sudo unavailable. A PGlite socket plus pg_dump client would
not execute/validate initdb, pg_ctl, unix-socket isolation or PG17 restore; no optional
socket dependency was installed. Install the server and run the owner commands above
to establish restore verification. R2/Storage APIs and fresh production DB backup are
also untested live. Do not upgrade any real backup status based on synthetic tests.
