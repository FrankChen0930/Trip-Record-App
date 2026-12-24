# Docker public-schema restore drill

Run this drill as the normal WSL owner from this worktree. Docker commands use
`sudo`; do not run the entire script with sudo. No Docker group membership,
global daemon changes, additional packages, or node_modules installation is needed.
The worker cannot execute Docker or sudo. **Owner-confirmed synthetic and real PASS on 2026-12-25; see results below.**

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
printed for the owner; there are no row values, row SQL or raw restore errors in
these reports. Optional schema catalog strings are sanitized separately. Keep real dump files and passphrases private.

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

The root filesystem is read-only. PGDATA is a **1 GiB maximum tmpfs**, with
separate 16 MiB Unix socket and 64 MiB `/tmp` tmpfs mounts. There is no persistent
data volume. Memory is limited to 2 GiB with memswap_limit also 2 GiB (container swap disabled),
CPUs to 2 and PIDs to 512; shared memory is explicitly 128 MiB. The 1 GiB tmpfs
is a ceiling, not a reservation. PostgreSQL processes and memory-backed data share
the memory budget and can OOM before reaching its tmpfs ceiling. Both target databases coexist
so faithful ACLs remain inspectable; a source DB also exists in synthetic mode.
A larger backup may exceed this deliberately conservative envelope and must FAIL,
not silently increase resource limits. Stopping/removing the container loses data.
`restart: "no"` prevents an automatic restart after daemon/WSL restart.

PGDATA equals the tmpfs mount point `/var/lib/postgresql/data`. The previous
configuration placed it in `data/pgdata` under a root-owned mode-0700 tmpfs.
Given the official entrypoint behavior described in the incident (mkdir/chmod
PGDATA, chown its tree and the socket directory, then gosu postgres), that leaves
the parent untraversable to postgres. Using the mount point directly lets the
entrypoint fix the mount's ownership without assuming a postgres UID/GID.
The configuration defect is confirmed by local code reading; attribution of the
owner's failure remains a hypothesis until the owner reruns with diagnostics.
The official image entrypoint source was not available locally, and the worker
performed no network lookup or Docker execution to independently read that source.

Capabilities are dropped except CHOWN, SETUID, SETGID, FOWNER and DAC_OVERRIDE.
CHOWN and FOWNER cover ownership/mode changes to PGDATA and the socket directory;
DAC_OVERRIDE permits the root traversal, and SETUID/SETGID permit gosu to drop to
postgres. Gosu drops existing privileges; it does not require a setuid privilege
gain, so no-new-privileges is compatible with that transition. The writable
PGDATA, socket directory and /tmp cover the expected entrypoint writes with a
read-only root filesystem. These are source-behavior assessments, pending runtime
confirmation on the owner installation. `no-new-privileges` is enabled. Static tests verify the
configured restrictions; **the owner synthetic run must establish that these caps
are sufficient on Engine 29.10.2.** No runtime capability test has been performed
by the worker. A startup failure is evidence to investigate, not permission to
add broad capabilities. Docker json-file logs are capped at 10 MiB × 2 files;
statement logging is disabled (`none`), error-statement logging is restricted to
`panic`, and `log_min_messages=warning`, `log_error_verbosity=terse` and a PID-only
line prefix retain startup warnings without DETAIL or ordinary failing SQL.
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


Readiness has a 90-second deadline with per-command timeouts. Each iteration checks
container state and stops immediately on exited/dead/restarting or OOM. Probes run
as postgres against `/var/run/postgresql`, database postgres: pg_isready exit 0
means accepting, 1 rejecting/starting, 2 no response and 3 no attempt. Other statuses
(including sudo/exec errors) are EXEC_FAILED. Readiness first waits for PID 1 to
become the final postgres process, then requires two consecutive successful probes
and `psql -c 'select 1'`. This excludes the temporary initialization server.

Before teardown, a readiness failure prints `DIAGNOSTIC |` with category and summary
fields, and attempts a mode-0600 file at
`~/trip-record-backups/restore-drill/diagnostics-<timestamp>-<random>.json`.
It contains only projected Docker state/configuration (no environment values,
healthcheck output, mount source paths or SQL), and at most 60 bounded log lines.
The sanitizer drops lines containing password, secret, key=, token, email/@, URLs,
DETAIL, STATEMENT, CONTEXT or COPY. Remaining log lines are mapped to fixed
startup messages; unrecognized messages are omitted so unmarked row values cannot
escape. Logs remain private; send back **only the
category line and JSON summary fields**: state (status, exit code, OOM, sanitized
error, timestamps, duration and health summary), restart_count, image, config,
pg_isready_exit/meaning and logs_available. Do not send the `logs` array or raw
Docker logs. An inability to write diagnostics does not suppress automatic teardown.

| Category | Interpretation / next check |
|---|---|
| PERMISSION_DENIED_DATA_DIR | Startup logs identify permission denied at PGDATA; confirm mount point and ownership. |
| INITDB_FAILED | Other initdb initialization failure; owner reviews sanitized startup evidence privately. |
| OOM_KILLED | Docker reports OOMKilled; inspect memory budget and fixture size. |
| CONTAINER_EXITED | Container stopped, died or is restarting; use exit code and sanitized state error. |
| SOCKET_NOT_READY | Running container has no response from the Unix socket at the deadline; also the neutral category for state-only diagnose without readiness probes. |
| EXEC_FAILED | Docker inspect/exec or sudo could not run reliably; check owner authentication and executable availability. |
| TIMEOUT_RUNNING | Container remained running but stable probes plus SQL did not complete within the deadline. |

For an existing retained container, run:

```bash
bash scripts/drill/drill.sh diagnose
```

This subcommand collects the same sanitized state/config/log projection without
querying database data or removing the container. It writes a new diagnostic JSON.
It requires exactly one project/service-scoped container; no arbitrary ID is accepted.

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

Readiness fake-runner tests cover early exit/dead/restarting, OOM, temporary init
server exclusion, flapping probes, SQL failure, exec failure and deadline behavior.
Sanitizer tests cover credentials, emails, URLs, sensitive SQL markers and bounded
logs; static checks cover isolation, minimal capabilities, PGDATA at the mount point,
1 GiB data tmpfs below the 2 GiB memory limit, shared memory and log settings.
Existing SQL/PGlite and stream tests remain in place. These checks do not execute
the official image entrypoint. Docker synthetic and runtime capability verification
remain owner-only; no real backup was decrypted by the worker.

Validation results for this change: all 10 drill tests pass. `npm run test:scripts`
reports 62 passed / 4 failed / 66 total. The failures are in unchanged files:
`scripts/backup/preflight-errors.test.ts:86`, `scripts/backup/recovery.test.ts:160`,
and `scripts/dev/isolation.test.ts:27,58`; each receives empty child-process
output. Running only those three files reproduces all four failures (20 passed /
4 failed), without loading drill tests. ESLint for scripts/drill, `bash -n` for
drill.sh and `tsc --noEmit -p tsconfig.check.json` pass. Compose 5.8.1 parsing,
entrypoint execution, capability sufficiency and Docker synthetic success remain
unverified until the owner runs `bash scripts/drill/drill.sh synthetic`.

## 2026-12-25 addendum — owner-confirmed DB backup / restore PASS

本節取代上方較早的 DB drill pending／NOT VERIFIED 紀錄；證據來自 owner 回報，worker 未讀取真實備份或報告、未連線服務。

- **0.3 DB 備份與還原 PASS（public-schema、隔離演練範圍）**：owner 於 2026-12-24 建立新的加密 public-schema dump（批次 timestamp `20261224T183837Z`），作為 PRIMARY baseline；較早 dump 的密語無法確認，因此建立新副本。舊成功、failed／partial dumps 全部保留，沒有刪除。分類位置僅記 `~/trip-record-backups/database/`。
- Synthetic **PASS（exit 0）**；新 dump real drill **PASS**，image `postgres:17.6`、`server_version_num=170006`，faithful／compatibility 兩模式各 **0 restore errors**。Faithful：`data_restore=pass`、`schema_objects=pass`、`permissions_acl=pass`（ACL restored）；compatibility（`--no-owner --no-acl`）：data／schema pass，permissions `not_verified`。兩模式 `external_dependencies=not_verified`、`app_usability=not_verified`。Teardown **PASS**，無殘留 containers。
- 已還原 13 public tables；13 PK、14 FK 全 validated、0 orphan rows；唯一外部 FK 為 `trip_members.user_id → auth.users`。3 unique、2 check constraints；17 indexes、0 invalid；0 sequences（UUID PK）、0 triggers、0 public functions。Extensions：pgcrypto、plpgsql、uuid-ossp；extension reference inventory 不完整，外部依賴仍未驗證。
- 13 表 RLS 全 disabled；anon、authenticated、service_role 各自對每表持有全部 8 種 table privileges。這是 dump 還原事實，不是安全上線狀態。Data API 維持 disabled、Storage lockdown 保留，待 owner release gates。
- R2 inventory 為 2026-12-24T17:18Z，新 DB dump 為 2026-12-24T18:38Z，約 **80 分鐘 snapshot skew**。Reconcile 必須記錄此時間差，小幅差異須依快照時間解讀，不能直接推定物件遺失。

DB PASS 不涵蓋 Auth users／identities、完整 Supabase services、外部依賴或應用可用性。Phase 0 整體仍 **PARTIAL**：Auth export scope、Storage service restore、完整 local Supabase integration、正式／實機功能驗收、其餘雲端盤點與治理項目依原清單追蹤；完整本機媒體還原屬可選。R2 sample restore 已 PASS。真實欄位 catalog 與 inferred baseline 的校正仍待完成。

### Owner-confirmed restored row counts

| Public table | Rows |
|---|---:|
| trips | 6 |
| trip_members | 5 |
| groups | 3 |
| group_members | 6 |
| trip_itinerary | 118 |
| trip_expenses | 100 |
| trip_photos | 543 |
| trip_accommodations | 5 |
| trip_bucket_list | 7 |
| trip_journals | 1 |
| trip_member_ticket_status | 0 |
| trip_memos | 0 |
| wish_places | 0 |

既有六項 baseline counts（trips、trip_members、groups、trip_itinerary、trip_expenses、trip_photos）全部相符。

### Optional schema catalog (offline tooling)

Owner 可在 synthetic／real command 加 `--schema-catalog`。預設不輸出 catalog；啟用後只含 public 表排序欄位、型別、NOT NULL、default 存在與安全 expression、constraint／index definitions、各角色 column privilege 彙總。非白名單 default／不安全 literals 以 `redacted` 取代；email、URL、UUID、長 literal 不輸出。這些是 schema metadata，不是 row data；仍須先審查才分享。

離線比較：`node scripts/drill/compare-schema.mjs <synthetic-catalog-file>`；或用 `-` 從 stdin 接收 CSV／TSV。JSON 接受 report 的 `modes[0].metrics.schema_catalog`、metrics catalog 或 catalog array。CSV／TSV 必須有 `table_name,column_name,format_type,is_nullable,ordinal_position` header（也接受 `data_type`，可加 `udt_name,character_maximum_length,numeric_precision,numeric_scale`）；建議直接提供 PostgreSQL `format_type` 避免 information_schema 型別別名／typmod 遺失。工具將 repo inferred baseline 載入全新 PGlite，列出逐表名稱／型別／NOT NULL 差異與欄位順序相符與否；缺表明示 present=false，不將缺失輸入判定為 MATCH。只用本機檔案，不連線 DB。

Owner 唯讀欄位查詢（僅供 owner 在已授權 session 執行；worker 未執行）：輸出可存為上述 CSV／TSV，不包含 default 或任何資料列。

```sql
SELECT c.table_schema, c.table_name, c.column_name,
       format_type(a.atttypid, a.atttypmod) AS format_type,
       c.is_nullable, c.ordinal_position
FROM information_schema.columns c
JOIN pg_namespace n ON n.nspname = c.table_schema
JOIN pg_class t ON t.relnamespace = n.oid AND t.relname = c.table_name
JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = c.column_name
WHERE c.table_schema = 'public' AND t.relkind IN ('r', 'p')
  AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY c.table_name, c.ordinal_position;
```
