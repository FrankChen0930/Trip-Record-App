# Development / Test / Production

Phase 0 is infrastructure only. No UI, auth or RLS behavior changed. All new
verification runs offline. Never run existing `scripts/backfill-thumbs.mjs` as a
local smoke test: that legacy tool loads `.env.local` and reaches remote services.

| Environment | APP_ENV | Data and services | Credential source |
|---|---|---|---|
| Development | development | Local Supabase when Docker is available; synthetic fixture | Isolated command environment; examples are templates only |
| Test | test | In-memory PGlite; no Docker, sockets, files or real accounts | Explicit synthetic inputs in test bootstrap |
| Production | production | Existing remote Supabase / R2 / Google | Vercel settings + ignored `.env.local` only; never tracked |

`.env.example` is the name catalogue with empty values. Development/test examples
contain loopback defaults and **nonfunctional placeholder keys**, not credentials.
Never copy production values into examples or tests. No new script loads existing
`.env*` files. Backup tools have a separate explicit outside-repository `backup.env`
contract; see [backup guide](../ops/BACKUP_AND_RECOVERY.md).

`lib/env/index.ts` is pure validation/parsing for explicit inputs and APP_ENV; it
reports missing/invalid **names only**. Production requires Supabase and server
R2/Places settings; Maps browser key and Map ID remain optional. This module is
not wired into product startup in Phase 0, so it cannot change product behavior.

## Next.js auto-loading caveat

**Plain `next dev`, `next build`, `npm run dev`, and `npm run build` auto-load
`.env.local`, even when NODE_ENV is test/development.** NODE_ENV and APP_ENV alone
are not isolation. Do not use those bare commands for local experiments in this checkout.

Use:

```bash
npm run dev:isolated
node scripts/dev/with-isolated-env.mjs --app-env test -- node scripts/db/seed-local.mjs
```

The wrapper reads only the tracked `.env.example` name catalogue, starts with a
small OS environment allowlist, and explicitly sets **every catalogued variable**,
including blank optional Google/R2 secrets. Process environment values take precedence
over Next dotenv values. It validates both Supabase and DB loopback URLs before
launching the command; it never reads `.env.local`. Do not launch it with Node
`--env-file`, `dotenv`, shell `source`, or an environment preloader. Caller NODE_OPTIONS,
cloud SDK selectors and arbitrary inherited credentials are discarded in the child.
The real Next child may still read `.env.local` internally; overridden catalogue
values prevent its credentials being selected. The wrapper itself never reads it.

Mock flags are reserved **harness metadata**, not product mocks. Empty Google keys
select existing OSM fallback, which can still load public map tiles/OSRM. The wrapper
is a credential isolation tool, **not a network sandbox**. Do not start Next during
strictly offline verification; use the unit/PGlite suites below. A future browser test
harness must intercept/deny all external requests. `next build` can download Google
Fonts; it is intentionally not part of offline Phase 0 checks. For a later local
build use the wrapper and `--` command's normal NODE_ENV selection (Next sets
production for `build`); APP_ENV remains development and secrets stay overridden.

## Offline tests (available now)

```bash
npm run typecheck
npm test
npm run test:db
npm run test:scripts
```

Node 24 is installed here. `test:db` and `test:scripts` use `--test-isolation=none`
to expose individual cases in this sandbox; Node subprocess test isolation here
can expose only file-level results, hiding individual assertion diagnostics. PGlite lives
entirely in memory and uses a minimal test-only `auth.users`, `auth.uid()` returning
NULL, plus anon/authenticated/service_role roles. It does **not** emulate GoTrue,
Storage, OAuth, PostgREST, grants or production policies. Never interpret passing
group relationship assertions as authorization isolation: RLS is disabled.

## Docker-dependent local Supabase (BLOCKED on this machine)

`npx --offline supabase init` was run with installed CLI **3.8.0**, which emits
**config.jsonc**, not config.toml. Keep this single native config as the authority;
do not create a competing TOML file. Project ID is `trip-record-local`, API 54321,
DB 54322, shadow 54320, PostgreSQL major 17 (local choice; production version unknown).
Analytics, edge runtime, Studio, SMTP and storage vector are disabled. Auth is local
only; no external OAuth providers or production Auth settings were changed.

Docker installation/start and image downloads require a separate operator action.
The enabled classic stack needs PostgreSQL, GoTrue/Auth, PostgREST, gateway (Kong),
Realtime, Storage API and any CLI-required image proxy/management sidecars. CLI pins
image versions; they are not downloaded here. Plan **10–20 GiB initial free disk**
for images/volumes plus dataset growth; this is an estimate, not a measured footprint.
Check both WSL filesystem space and D: (the VHDX host). Keep the backup default
50 GiB host reserve. Even a local `supabase start` can pull images; not an offline test.

```bash
bash scripts/setup/local-setup.sh
bash scripts/setup/test-setup.sh
# After installing Docker separately, follow the printed local-only commands.
```

Setup scripts are idempotent checks with next steps, never installers and never
load/touch `.env.local`. They exit 1 with BLOCKED when Docker is unavailable.
CLI 3.8 uses **local by default** for `supabase db reset` and has no `--local` flag.
`reset-local.mjs` runs only the fixed `npx --offline supabase db reset` command after
the shared guard and Docker check. It does not accept extra CLI flags, references
or linked/remote targets. Reset applies only the timestamp baseline, synthetic seed,
and the separate local Storage bucket fixture.

`seed-local.mjs` uses local `psql -X --set=ON_ERROR_STOP=1 --file=supabase/seed.sql`
with explicit connection environment and no inherited pg service/password files.
It does not reset data or reapply Storage policies; it needs psql + Docker. There
is no generic `supabase seed` SQL command in CLI 3.8 (only `seed buckets`).
The wrapper's placeholder anon key cannot authenticate to real local GoTrue;
for interactive local Auth work a later explicitly reviewed launcher must provide
the actual **local-only** key without copying production `.env.local`.

## Guard contract

Every new seed/reset/DB-test/restore entrypoint calls `scripts/guard/test-database.mjs`.
It requires explicit APP_ENV=development/test, NEXT_PUBLIC_SUPABASE_URL,
NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_DB_URL. Both hosts must be exactly
127.0.0.1, localhost or ::1; URL protocols are restricted and connection query
parameters are refused (including `host=` overrides). Missing values fail closed.
Generic guard accepts an exact comma-separated `ALLOW_REMOTE_TEST_DB_HOSTS` list;
no glob/suffix matching. Supabase/cloud/pooler hosts are refused unless exactly
listed. **Local reset, seed and restore force localOnly and ignore that exception.**
Reset/seed additionally require the configured 54321/54322 ports and postgres DB.
PGlite uses explicit synthetic loopback labels without opening a network connection.

## Inferred schema boundary

The baseline header lists all assumptions and confidence sources. Original nullability,
UUID/timestamp defaults and several logical FKs are not known; only known DDL checks
are retained. `trip_members.trip_id` is omitted (stale memo query can fail locally),
`trip_memos.title` is nullable text and `trip_expenses.is_transfer` nullable boolean
with no guessed false default. No currency/flights/timezone columns or new security
policies are introduced in the application baseline. Replace it with a reviewed real
schema dump when available; **never push this inferred baseline to production**.
Legacy SQL was moved byte-identically out of the migration chain. p2b is unapproved,
unsafe as-is and excluded; see [legacy history](../../supabase/legacy-migrations/README.md).
