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

## Isolated Next.js and local commands

Plain `next dev`, `next build`, `npm run dev`, and `npm run build` load project
`.env*` files. APP_ENV and NODE_ENV alone do not provide isolation. Use:

```bash
npm run dev:isolated
node scripts/dev/with-isolated-env.mjs -- npm run build
node scripts/dev/with-isolated-env.mjs --app-env test -- node scripts/db/seed-local.mjs
npm run verify:isolation
```

`with-isolated-env.mjs` and the Playwright server share `isolated-workspace.mjs`.
They run children in `/tmp/trip-record-isolated-<checkout-path-hash>-command`
(or `-e2e`, under `os.tmpdir()` on other systems). Only approved application,
configuration, scripts and local Supabase paths are copied. Every `.env*` name is
excluded at every depth, including `.env.example`; none of their contents are read.
Source symlinks are refused. `node_modules` is the sole dependency symlink and is
trusted. `.git`, `.next`, node_modules and Supabase `.temp` state are never copied.
Before spawning, the workspace is scanned and any `.env*` file or unexpected symlink
causes refusal. A contaminated previous workspace also causes refusal rather than
silently reusing it. No credentials depend on the completeness of `.env.example`.

Children inherit only PATH, HOME, USER, TMPDIR, LANG, TERM, SystemRoot,
WSL_DISTRO_NAME and CI, plus explicit synthetic settings. Parent secrets, unknown
variables, NODE_OPTIONS and dotenv selectors are discarded. Optional Google/R2
settings are explicitly empty; Supabase/DB URLs are fixed loopback values and
validated by `guardTestDatabase({ localOnly: true })`. NODE_ENV follows the actual
Next command (development for dev, production for build); APP_ENV remains local.
Do not preload dotenv or Node `--env-file` into the wrapper itself.

There is one reusable workspace per checkout and purpose, with an exclusive PID
lock. Live owners and surviving child process groups prevent reuse; dead locks are
reclaimed. Each new launch discards the old build cache, bounding accumulated copies
to two normal workspaces per checkout. The opt-in probe has fixed source/child
paths as well and removes both on completion; a SIGKILL leftover source causes
refusal until inspected and removed. A build's output is the command workspace's `.next`,
never this checkout's `.next`. `npm run test:e2e:clean` removes the E2E workspace and
reports; it refuses a workspace with a live owner/child. An interrupted launch before writing its PID
can leave an unreadable lock (or an interrupted reclaim can leave `.lock.reap`):
inspect/stop its processes before manually removing that lock. A manually contaminated workspace must likewise be removed after stopping
its owner. There is no automatic deletion of another checkout's current snapshots.

Dev mirrors approved source paths every second, including edits, additions and
deletions. Mirror failure stops the child. Next's normal hot reload then recompiles;
new configuration/dependency changes can require restarting. Isolated npm dev/build
and direct Next dev/build select **webpack**: a live probe showed Turbopack cannot
resolve the dependency symlink within the narrow snapshot root. Widening that root
would weaken the boundary. `package.json` dev/build scripts themselves are unchanged.

An internal Node preload denies non-loopback fetch/socket connections and fetch
redirects; Google Fonts use synthetic offline CSS. This enables offline builds, with
different font appearance. This is defense in depth, not an OS network/filesystem
sandbox: trusted application code, installed dependencies, npm configuration under
HOME and the explicitly requested executable still have the user's permissions.
An explicitly requested absolute path or custom dotenv loader could bypass cwd
isolation; do not use these launchers for hostile commands. Browser network requests
need the Playwright interception harness; interactive map tiles/OSRM may still use
external services. Loopback services can proxy traffic. Synthetic anon keys cannot
authenticate to local GoTrue. Bare dev/build and legacy tools remain outside this
contract. Local reset/seed scripts also use the snapshot even when invoked directly;
setup's Docker check runs through the wrapper and never sources env files.

### Verification

`npm run test:scripts` creates disposable fake roots containing synthetic canaries
in all Next dotenv variants, including test/production `.local` files and a nested
unknown env file. It verifies snapshot exclusion, Next `loadEnvConfig` in separate
processes for development/production/test, wrapper child env and parent-secret
stripping, contaminated-workspace refusal, source mirroring, symlink refusal and
concurrent-lock refusal. No real env file is needed or read.

The installed `@next/env/dist/index.js` was inspected: order is
`.env.<mode>.local`, `.env.local` (except test), `.env.<mode>`, `.env`.
Existing process values win; otherwise the first file defining a key wins. The mode
is test when NODE_ENV=test, otherwise development/production from the loader's dev
argument. Loader caching is why each test mode uses a fresh process.

`npm run verify:isolation` is the heavier opt-in integration probe. It copies only
approved repo source into a disposable fake root, adds synthetic env files, starts
real Next dev through the shared wrapper, and checks a temporary server route's
runtime env and hot reload. The route exists only in disposable temp directories.
See [Phase 1 evidence](../phases/phase-1/BATCH_ENV_ISOLATION.md) for actual results
and remaining limits.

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
