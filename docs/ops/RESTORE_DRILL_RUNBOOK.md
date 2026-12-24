# Docker public-schema restore drill

Run this drill as the normal WSL owner from this worktree. Docker commands use
`sudo`; do not run the entire script with sudo. No Docker group membership,
global daemon changes, additional packages, or node_modules installation is needed.
The worker cannot execute Docker or sudo. **Tooling is ready for owner execution;
Docker synthetic and real restore results are not yet established.**

Owner environment confirmed 2026-12-25: WSL2 Ubuntu 24.04.4 with systemd,
native Docker Engine CE 29.10.2 and Compose 5.8.1, 6 CPUs / 11 GiB RAM.
Docker Desktop is not involved. Production PostgreSQL is 17.6.

## Owner commands, in order

Existing tools needed: bash, Node, GnuPG, df, Docker with Compose and sudo. Use
an existing successful encrypted backup set, leaving its files unchanged.
Compose uses an explicit generated image-only vars file (0600); status/teardown
use `/dev/null`. No application `.env` or backup configuration/credentials file is
read by this drill. Explicit vars also survive sudo environment filtering.

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-a
bash scripts/drill/drill.sh preflight
bash scripts/drill/drill.sh synthetic
```

Paste the sanitized aggregate JSON and final PASS/FAIL summary to the coordinator.
A synthetic PASS proves this fixture's pipeline on the owner's Docker installation;
it does not verify production recovery. If synthetic fails, review it before real.
Then substitute the successful backup timestamp privately:

```bash
bash scripts/drill/drill.sh real \
  "$HOME/trip-record-backups/database/<successful-timestamp>/public.dump.gpg"
```

The adjacent `SHA256SUMS` must contain the encrypted file's SHA256. Verification
happens before the TTY passphrase prompt. The passphrase has echo disabled and
travels through private pipes / GPG fd 3; it is never an argument or environment
variable. Leading/trailing spaces are preserved. No plaintext dump or SQL file is written to host disk; decoded rows are never
printed to the console. Decryption may
repeat for archive inspection, dependency stubs, and each restore mode.

Paste only the sanitized aggregate JSON and final summary to the coordinator.
Reports are JSON + Markdown, files mode 0600, in a new mode-0700 directory under
`~/trip-record-backups/restore-drill/<timestamp-random>/`. A local report path is
printed for the owner; there are no row values, raw SQL or raw restore errors in
these reports. Keep real dump files and passphrases private.

```bash
bash scripts/drill/drill.sh teardown
bash scripts/drill/drill.sh status
sudo docker ps -a --filter label=com.docker.compose.project=trip-record-drill
```

The last command should show no containers after teardown. Cleanup is exclusively
Compose project `trip-record-drill`: `down -v --remove-orphans`. No global cleanup
is performed. An existing project causes a new run to refuse startup; inspect it
and execute the explicit teardown command before retrying.

## Container boundary and disk budget

`docker/drill/compose.yaml` uses official `postgres:17.6`, matching production's
minor release. Its registry existence could not be checked offline by the worker.
The owner run first uses a local image or attempts to pull that exact tag. Only
an explicit registry manifest-not-found response permits fallback to `postgres:17`;
network/authentication/daemon failures stop instead. The selected tag appears in
the report (colon normalized to a dot). A fallback uses that tag's current PG17
minor and is not evidence of an exact 17.6 reproduction. Neither tag has a digest.

There are no published ports or host bind mounts, no Docker socket mount, and no
privileged mode. The project network is internal; PostgreSQL also has
`listen_addresses=''`, so even peer containers cannot reach TCP PostgreSQL.
All queries use `sudo docker exec` and the container Unix socket. With this scope,
`POSTGRES_HOST_AUTH_METHOD=trust` avoids any persisted database password or env
file. This is disposable local trust, not a production authentication recipe.

The root filesystem is read-only. PGDATA is a **4 GiB maximum tmpfs**, with
separate 16 MiB Unix socket and 64 MiB `/tmp` tmpfs mounts. There is no persistent
data volume. Memory is limited to 2 GiB with memswap_limit also 2 GiB (container swap disabled),
CPUs to 2 and PIDs to 512; the 4 GiB tmpfs
is a ceiling, not a reservation. PostgreSQL processes and memory-backed data share
the memory budget and can OOM before reaching 4 GiB. Both target databases coexist
so faithful ACLs remain inspectable; a source DB also exists in synthetic mode.
A larger backup may exceed this deliberately conservative envelope and must FAIL,
not silently increase resource limits. Stopping/removing the container loses data.
`restart: "no"` prevents an automatic restart after daemon/WSL restart.

Capabilities are dropped except CHOWN, SETUID, SETGID, FOWNER and DAC_OVERRIDE.
These allow the official root entrypoint to prepare tmpfs ownership/permissions
and switch to postgres. `no-new-privileges` is enabled. Static tests verify the
configured restrictions; **the owner synthetic run must establish that these caps
are sufficient on Engine 29.10.2.** No runtime capability test has been performed
by the worker. A startup failure is evidence to investigate, not permission to
add broad capabilities. Docker json-file logs are capped at 10 MiB × 2 files;
statement logging and error-statement logging are disabled to avoid row/SQL leakage.
Do not paste raw PostgreSQL/pg_restore logs into coordinator discussions.

Windows D: has approximately 77 GiB free. The shared total budget is about 27 GiB
for images, volumes, backups/media, DB and temporary files, leaving at least 50 GiB.
Capacity is measured **only by `df -Pk /mnt/d`**, never the WSL root filesystem.
Preflight requires 50 GiB reserve + 4 GiB data allowance + 450 MiB image estimate
(54.44 GiB free). It refuses a missing `/mnt/d` mount. Image layers remain cached
after teardown; tmpfs data does not. Existing media/backups already consume the
shared budget. A two-second watchdog checks the 50 GiB reserve during restore and
stops project work on failure; polling cannot prevent unrelated concurrent writes
or guarantee zero overshoot. Container memory/tmpfs limits bound drill data usage.

## Restore and verification behavior

The synthetic path loads the repository's **inferred, non-production** baseline
`supabase/migrations/20261224000000_baseline_inferred.sql` and `supabase/seed.sql`
into a SOURCE DB. Expected row counts and schema signatures come from queries on
that source, never hardcoded seed counts. It streams container `pg_dump -Fc -n
public` into host GPG with a throwaway random secret, retaining only an encrypted
scratch file. It then runs the same archive inspection, dependency-stub, dual
restore and verification pipeline as real mode. Private scratch is deleted afterward.

Before each restore, NOLOGIN roles anon, authenticated, service_role, authenticator,
supabase_admin, supabase_auth_admin and dashboard_user are ensured. Schemas auth,
extensions, storage, graphql_public and realtime and minimal `auth.users` are
created. `auth.uid()` / `auth.role()` return NULL and `auth.jwt()` returns `{}`.
These are **dependency stubs**, not Auth semantics, identities or sessions.
Only referenced trip_members.user_id UUIDs are piped into auth.users(id); no email,
password or real Auth account is reconstructed. FKs remain enabled. pgcrypto and
uuid-ossp are installed in extensions only when actually available; missing ones
are counted, never fabricated. Report identifiers normalize uuid-ossp to uuid_ossp.

Two separate fresh target databases are restored:

1. **faithful**: no owner/ACL suppression, no exit-on-error. Every pg_restore error
   is counted and grouped by a fixed error class and object type/schema/name.
2. **compatibility**: `--no-owner --no-acl`, otherwise the same pipeline. This
   diagnoses owner/ACL portability; it cannot establish permissions restoration.

Raw stderr, DETAIL lines and failing commands are not persisted or printed.
Unknown or unsafe names become `unknown` or are dropped; schema may be `unknown`
when pg_restore's TOC context omits it. Only identifier strings matching
`^[a-z_][a-z0-9_.]*$`, finite numbers and booleans survive the report sanitizer
(recursively in containers with safe keys). Arbitrary free text is dropped.
GPG/sudo/query failure is reported with a fixed failure identifier, never stderr.
A per-mode verification failure does not suppress the other mode's restore attempt.

Verification reports:

- Exact presence of 13 public tables and per-table row counts. Real counts are
  compared with historical trips=6, trip_members=5, groups=3, trip_itinerary=118,
  trip_expenses=100, trip_photos=543; other seven tables are counted without an
  invented historical baseline. A newer dump may legitimately require review.
- Per-table column count and `h_`-prefixed MD5 of ordered names/types/nullability;
  PK/unique/check counts, index count and invalid/not-ready indexes. MD5 is only a
  deterministic schema fingerprint, not an archive integrity mechanism.
- Per-FK NULL-aware anti-join orphan counts (including MATCH FULL composite keys)
  and convalidated, unvalidated constraint count, owned sequence position booleans
  (`last_value >= max(owning column)`), and unowned sequence flags.
- Function/procedure and SECURITY DEFINER counts by schema, user triggers,
  installed extensions, unavailable prerequisite extensions and archive-declared
  extensions missing from the target. A public-only dump need not declare every
  external extension: inventory completeness is explicitly false. Missing-function
  errors remain dependency errors; the drill does not guess an extension provider.
- Auth/storage FK and function-body reference counts, per-table RLS enabled/forced
  flags (production expectation: false), policies count, and per-table privileges
  and grantability for anon/authenticated/service_role/PUBLIC from faithful mode.
  Compatibility grants are measured too but explicitly not restored ACL evidence.

## Reading verdicts and exit status

JSON uses lower-case keys/tokens; display names here correspond to those keys.

| Verdict | Interpretation |
|---|---|
| DATA_RESTORE | PASS requires expected tables/counts, clean validated FKs, successful decryption/pipes and no data/constraint/unclassified restore errors. Owner-only errors may coexist with data PASS. |
| SCHEMA_OBJECTS | PASS requires successful error-free restore, structural checks (13 PKs, valid indexes/constraints/sequences, RLS disabled). Synthetic additionally compares source schema signatures. Real has no authoritative production signature; PASS means structural checks only, not schema parity. |
| PERMISSIONS_ACL | Faithful PASS requires error-free owner/ACL restoration; it does not prove authorization policy correctness. Compatibility is NOT VERIFIED. Inspect faithful per-table grants. |
| EXTERNAL_DEPENDENCIES | FAIL for known missing extensions/dependencies. Otherwise NOT VERIFIED: local stubs and a public-only dump cannot prove external Auth/Storage/extension completeness. |
| APP_USABILITY | Always NOT VERIFIED. No Supabase Auth, PostgREST/Data API or Storage service is running, and no app login/API/media flow is exercised. |

Expect `PREFLIGHT | failures=0`, then an aggregate JSON report, a reports path,
`PASS | restore aggregates; APP_USABILITY = NOT VERIFIED`, and
`PASS | project teardown` on a successful fixture drill. This aggregate PASS is
scoped to the checked DB objects; it is never Phase 0 or application acceptance.
Any required verdict FAIL yields exit 2; setup/decryption/query failures yield
nonzero and fixed identifiers. Reports are still attempted for both restore modes.
Pre-restore failures produce a sanitized console FAIL without a DB report.
Missing external coverage always remains explicit even when the aggregate passes.

## Troubleshooting and retained inspection

- **sudo prompt / credentials expired:** preflight uses `sudo -n true` then prompts
  once with `sudo -v` if needed. Subsequent calls are noninteractive to avoid corrupting
  archive streams. For a long job, refresh sudo in another terminal. If cleanup fails,
  authenticate and run teardown explicitly. Do not add the owner to docker group as
  a workaround without a separate owner decision.
- **Pull fails / image size:** allow roughly 450 MiB for the image; actual layers and
  downloads may differ. Connectivity failures stop; only a missing exact tag permits
  fallback. Preflight does not pull. Worker performed no registry/network lookup.
- **OOM/startup/restore fails:** inspect project status privately; aggregate errors
  distinguish ownership, ACL, dependencies, constraints, data and other failures.
  Keep constraints intact. A failing query does not get converted into empty metrics.
  Rerun synthetic after addressing the cause. Docker execution remains owner-only.
- **Keep for inspection:** append `--keep` to synthetic or real. Normal completion
  (including failed verdicts) retains the container and prints the exact teardown
  command. Setup failures/signals clean up regardless of keep. Retained tmpfs data
  consumes memory, is sensitive after a real drill and is lost on container stop.
  Use `sudo docker exec` privately; no port is opened.
- **Interrupted process / WSL crash:** catchable signals trigger teardown. SIGKILL
  cannot be trapped. Check `sudo docker ps -a --filter
  label=com.docker.compose.project=trip-record-drill` and run teardown. Never use a
  global prune command. Teardown can be repeated safely.

The previous host `postgresql-17` server-package route remains a fallback only,
requiring a separately reviewed owner installation/service plan. Do not install or
start a system PostgreSQL server for this Docker drill. PG17 client tools alone
cannot replace a server. Full local Supabase remains a separate task: `supabase
start` needs Docker access from its invoking process. Sudo-only Docker does not
provide that to the normal-user CLI. Later owner choices are docker group
(root-equivalent), rootless Docker, or retaining sudo-only Docker and this Compose
path. None is changed by these scripts.

## Worker offline verification (2026-12-25)

The five `scripts/drill/drill.test.ts` tests pass, including recursive sanitizing,
streamed error classification, early-closing TOC-reader drain, Compose/script
static restrictions, and execution
of verification SQL against a PGlite synthetic database. The SQL test exercises
real baseline/seed loading, fingerprints, RLS, NULL-aware simple/composite FK orphan
checks, sequence comparisons and verdict boundaries. This is not Docker/PG17
entrypoint execution.

`npm run test:scripts`: 44 passed / 3 failed / 47 total. The failures are existing
`scripts/backup/recovery.test.ts:160` (empty child schema-mode stdout) and
`scripts/dev/isolation.test.ts:27,58` (empty child JSON stdout). Running only those
two existing test files, without drill tests, reproduces the same three failures
(16 passed / 3 failed / 19 total). Their files were not changed by this worker.
ESLint for scripts/drill, shell syntax, JS syntax and the repository TypeScript
check pass. Docker synthetic, real restore and runtime capability testing remain
pending owner execution; no real backup was decrypted by the worker.
