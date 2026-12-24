# Phase 0 implementation and verification — 2026-12-24

Branch: `feat/korea-upgrade-phase-0`. Single implementation worker, no delegation.
Changes remain uncommitted. The eight explicit `git mv` renames are staged by Git;
all new files and other modifications are left for review, not auto-added/committed.
Existing untracked agent/user files and the pre-existing .gitignore changes are preserved.

No existing environment file with real values was read, printed, copied or loaded.
No production service was contacted; no dependency installation, Docker startup,
real backup, production migration, auth/RLS rollout, deployment or product/UI edit.
Only synthetic local files, in-memory DBs and offline CLI init/help were used.

## Design decisions and baseline assumptions

- Installed Supabase CLI **3.8.0** emits native `config.jsonc` from `npx --offline
  supabase init`. This replaces the requested TOML expectation; only one authoritative
  config is kept. CLI has no `db reset --local` flag and no generic SQL `seed` command.
  Fixed local reset defaults are used; seed-only uses local psql after the same guard.
- APP_ENV is explicit and separate from NODE_ENV. Validation reports names only.
  The isolated launcher overrides every `.env.example` name, discards inherited
  cloud credentials/preloaders, and validates loopback. It does not itself read
  `.env.local`; Next auto-loading is documented. Mock flags do not implement product
  mocks or a network sandbox; no Next process was launched in this offline phase.
- Guard permits exact explicit remote host allowlisting for general test helpers;
  reset/seed/restore always force localOnly, so this exception cannot target them remotely.
- Baseline is **INFERRED, NOT VERIFIED AGAINST PRODUCTION** and must be replaced by
  a reviewed pg_dump baseline. Original seven base-table DDLs are missing. UUID PKs,
  UUID-v4 defaults, unknown timestamps and logical NO ACTION FKs are local assumptions.
  Unknown original NOT NULLs remain nullable instead of treating TS types as DB evidence.
- `trip_members.trip_id` omitted: only stale memo lookup evidence (low confidence).
  That existing query can fail locally. `trip_memos.title` is nullable text;
  `trip_expenses.is_transfer` nullable boolean without a guessed default. Ticket
  `(itinerary_id,member_name)` UNIQUE inferred from onConflict dependency.
- Documented groups/group_members/journals/bucket/memo DDL and p2a/p5/p7/p8/p9/p10
  schema effects are folded in. Memo UUID default uses gen_random_uuid instead of
  uuid-ossp's uuid_generate_v4. p9 real data rewrites are excluded. No speculative
  nickname/user_id/place_id/storage_path/accommodation uniques, date/day/time/amount
  CHECKs, indexes, grants, policies or triggers. Actual production versions unknown.
- All 13 application tables have RLS disabled by default. p2b is excluded entirely.
  Group tests assert data shape, never authorization. Local Storage stub creates
  only trip-covers bucket; no policy/RLS changes (uploads may remain blocked).
- Synthetic seed has 13 app tables + 2 stub-compatible auth.users rows, fixed IDs,
  timestamps and example.test addresses; all requested scenarios are represented.
  No currency/timezone/flights or other Phase 1+ columns.
- Backups require a dedicated private outside-repo backup.env. No dotenv/production
  fallback. Inventory/download, capacity, capped dump, encryption, checksums and local
  restore-drill tools are implemented; real integration is deliberately unexecuted.
  Multipart ETags are not MD5; resumed files require a local SHA-256 receipt.
  Restore requires an empty local public schema and explicit sensitive Auth opt-in
  where needed; full platform/Auth/Storage service recovery remains unverified.

## Verification outputs

| Exact command | Exit | Observed output |
|---|---:|---|
| `npm run typecheck` | 0 | `tsc --noEmit -p tsconfig.check.json`, no diagnostics |
| `npm test` | 0 | `tests 17`, `pass 17`, `fail 0`, cancelled/skipped/todo 0 — file-level results |
| `node --experimental-strip-types --test --test-isolation=none 'features/**/*.test.ts' 'lib/**/*.test.ts'` | 0 | `tests 73`, `pass 73`, `fail 0`, cancelled/skipped/todo 0 — individual cases |
| `npm run test:db` | 0 | `tests 8`, `pass 8`, `fail 0`, cancelled/skipped/todo 0 |
| `npm run test:scripts` | 0 | `tests 17`, `pass 17`, `fail 0`, cancelled/skipped/todo 0 |
| `bash -n scripts/setup/local-setup.sh scripts/setup/test-setup.sh` | 0 | no output |
| `git diff --check` | 0 | no output |
| `bash scripts/setup/local-setup.sh` | 1 (expected BLOCKED) | Docker missing/unavailable; no DB started |
| `bash scripts/setup/test-setup.sh` | 1 (expected BLOCKED) | offline test next steps; Docker missing/unavailable |

ESLint command (only new code, exit 0; no diagnostics, **0 errors / 0 warnings**):

```bash
npx --offline eslint lib/env/index.ts lib/env/index.test.ts scripts/guard/test-database.mjs scripts/guard/test-database.test.ts scripts/dev/with-isolated-env.mjs scripts/dev/with-isolated-env.test.ts scripts/db/*.mjs scripts/db/local-command.test.ts scripts/backup/*.mjs scripts/backup/helpers.test.ts tests/db/*.mjs
```

Node emits the existing MODULE_TYPELESS_PACKAGE_JSON warning for TS tests. The
project module type was not changed. In this sandbox process-isolated Node testing
can report only file counts and hide individual assertion diagnostics; supplemental in-process
runs above expose all actual cases. Initial failing assertions were corrected before
these passing checks: FK count 14 and update one row per FK to avoid hitting UNIQUE
before FK checks. No live integrations are inferred from unit test success.

All eight historical SQL files were compared with `git show HEAD:supabase/migrations/<name>`
using SHA-256 and byte equality: **8/8 byte-identical**, zero SQL semantic edits.
`git diff --cached --stat` shows eight renames, 0 insertions / 0 deletions.

Not attempted: network-dependent build/font download, whole-repo lint fixes, Docker
images/stack/reset, real key-based local browser/Auth flow, PowerShell drive measurement,
pg_dump against a real DB, live R2/Storage listing/download, actual GPG encryption of a
backup set, real local DB restore, production schema verification or deployment.

## Complete repository file inventory

Modified (only): `.gitignore` (append only), `package.json` (three new scripts).

Moved byte-identically from `supabase/migrations/` to `supabase/legacy-migrations/`:

- p10_trip_default_transport.sql
- p2a_add_member_auth_columns.sql
- p2a_disable_legacy_rls.sql
- p2b_enable_rls.sql
- p5_map_columns.sql
- p7_wish_places.sql
- p8_accommodation_hours.sql
- p9_member_roles.sql

New files:

- `.env.development.example`
- `.env.example`
- `.env.test.example`
- `docs/dev/ENVIRONMENTS.md`
- `docs/dev/PHASE0_REPORT.md`
- `docs/dev/SEED_DATA.md`
- `docs/ops/BACKUP_AND_RECOVERY.md`
- `lib/env/index.test.ts`
- `lib/env/index.ts`
- `scripts/backup/common.mjs`
- `scripts/backup/db-dump.mjs`
- `scripts/backup/decrypt.mjs`
- `scripts/backup/encrypt.mjs`
- `scripts/backup/helpers.test.ts`
- `scripts/backup/manifest.mjs`
- `scripts/backup/objects.mjs`
- `scripts/backup/preflight.mjs`
- `scripts/backup/r2-client.mjs`
- `scripts/backup/r2-download.mjs`
- `scripts/backup/r2-inventory.mjs`
- `scripts/backup/restore-drill.mjs`
- `scripts/backup/storage-backup.mjs`
- `scripts/backup/verify.mjs`
- `scripts/db/local-command.mjs`
- `scripts/db/local-command.test.ts`
- `scripts/db/reset-local.mjs`
- `scripts/db/seed-local.mjs`
- `scripts/dev/with-isolated-env.mjs`
- `scripts/dev/with-isolated-env.test.ts`
- `scripts/guard/test-database.mjs`
- `scripts/guard/test-database.test.ts`
- `scripts/setup/local-setup.sh`
- `scripts/setup/test-setup.sh`
- `supabase/.gitignore`
- `supabase/README.md`
- `supabase/config.jsonc`
- `supabase/legacy-migrations/README.md`
- `supabase/local-storage.sql`
- `supabase/migrations/20261224000000_baseline_inferred.sql`
- `supabase/seed.sql`
- `tests/db/baseline.test.mjs`
- `tests/db/bootstrap.mjs`
