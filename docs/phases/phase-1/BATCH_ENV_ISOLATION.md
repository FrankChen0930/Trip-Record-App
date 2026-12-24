# Phase 1 batch B2 — development environment isolation hardening

## Problem and scope

The old wrapper blanked names from `.env.example`. Next still read project-root
dotenv files, so an unknown name could reach server runtime, build tooling or tests.
NODE_ENV=test also does not disable dotenv loading: only the generic `.env.local`
is omitted in that mode. The previous E2E launcher already used a temporary source
copy, but duplicated workspace preparation and accumulated copies after SIGKILL.

This batch changes development/test launch infrastructure only. No product, auth,
RLS, dependency or ordinary dev/build npm script changes. The sole added npm script
is `verify:isolation`. No git commit was made. No real env file was read, printed or
created, including the main checkout's `.env.local`. All injected canaries are fake
and confined to throwaway temp roots. Verification used localhost services only.

Read/inspected: both existing launchers, DB guard and all DB entrypoints, both setup
shell scripts, `lib/env/index.ts`, environment documentation, Playwright config and
the installed `node_modules/@next/env/dist/index.js`.

## Design and changed files

- `scripts/dev/isolated-workspace.mjs`: shared source allowlist, recursive dotenv
  exclusion, source-symlink refusal, dependency symlink, startup scan, PID/child locks,
  stale-lock recovery, bounded reusable directories, source mirror and offline harness.
- `scripts/dev/with-isolated-env.mjs`: allowlisted parent environment plus explicit
  synthetic local values; no runtime env-file/catalogue read. Retains local DB guard.
  Runs all children from the shared snapshot and mirrors dev sources every second.
  Next dev/build use webpack and command-appropriate NODE_ENV, independently of APP_ENV.
  POSIX interactive children use a process group for npm/Next signal propagation.
- `scripts/dev/start-e2e-server.mjs`: delegates to the same runner, with APP_ENV=test
  and Next's NODE_ENV=development. Stays in Playwright's process group so its SIGKILL
  teardown also kills Next. No separate snapshot implementation remains.
- `scripts/db/local-command.mjs`: direct reset/seed also run tools from a dotenv-free
  snapshot; wrapper-launched entrypoints reuse their verified workspace. Existing
  loopback/port/database checks remain before tool invocation.
- `scripts/setup/local-setup.sh`: Docker readiness check uses the isolated wrapper.
  `test-setup.sh` already delegates to this setup; neither shell sources env files.
- `scripts/dev/clean-test-artifacts.mjs`: cleans this checkout's E2E snapshot under
  the same lock policy, plus existing reports/legacy snapshot cleanup.
- `scripts/dev/isolation.test.ts`: synthetic regression tests for unknown dotenv
  names, parent exports, three Next modes, contamination refusal, edits/deletions,
  symlink refusal, concurrency, dead owners and surviving children.
- `scripts/dev/verify-isolation.mjs`, `package.json`: opt-in real Next runtime/hot
  reload probe. The temporary API route is never written into this repository.
- `docs/dev/ENVIRONMENTS.md` and this report: guarantee, usage, evidence and limits.

The parent allowlist is PATH, HOME, USER, TMPDIR, LANG, TERM, SystemRoot,
WSL_DISTRO_NAME and CI. Everything else is discarded, including unknown secrets,
NODE_OPTIONS and cloud SDK selectors. Supabase/DB URLs are fixed loopback values;
Google/R2 credentials are blank. The runner creates its own font-mock/preload values.

Next's installed loader uses `.env.<mode>.local`, `.env.local` except in test,
`.env.<mode>`, then `.env`. Existing process values win; otherwise first definition
wins. Its cached initial env means independent processes are used for each unit-test
mode. With no dotenv files in the child working directory, unknown names cannot enter
through Next's implicit file loading. This guarantee no longer depends on a name list.

Each checkout has one stable `command` and one stable `e2e` directory under
`os.tmpdir()`. A new launch discards the previous cache; `.next` and node_modules
are never copied. The opt-in probe also uses fixed source/child paths and cleans
both. Live owners/children prevent reuse; dead locks are reclaimed. Invalid locks,
unexpected symlinks or any `.env*` in a workspace cause refusal. Source is about
1.6 MiB here before build artifacts; one observed finished command workspace was
187 MiB including its generated `.next`. There is no hard byte quota for Next caches,
but repeated runs cannot accumulate an unbounded number of snapshots per checkout.

A Turbopack live experiment failed with “Could not find the Next.js package” because
node_modules resolves outside the snapshot filesystem root. Webpack worked, including
source hot reload. The wrapper selects webpack instead of widening the resolution
root to include the real checkout. Dependencies were not copied or changed.

## Verification evidence (2026-12-24)

| Command | Result |
|---|---|
| `npm run test:scripts` | Exit 0; 21 passed, 0 failed/skipped |
| `npm test` | Exit 0; 73 passed, 0 failed/skipped |
| `npx tsc --noEmit -p tsconfig.check.json` | Exit 0; no diagnostics |
| `npx eslint scripts` | Exit 0; no diagnostics |
| `npm run verify:isolation` | Exit 0; real Next server route had loopback Supabase, blank R2, no unknown dotenv or parent canaries; a source edit hot reloaded |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | Exit 0; optimized webpack build, type checking and all 15 static pages completed |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npx playwright test tests/e2e/identity.spec.ts --project=desktop-chromium` | Exit 1; 5 failed, all identity/UI expectations timed out on the loading screen |
| `npm run test:e2e:clean` | Exit 0; reports and E2E workspace removed |

Build output is `/tmp/trip-record-isolated-51a3b51c4fdadb7c-command/.next` for this
worktree, not the repository `.next`. The repository has no `.next` or `.env.local`.
The installed runtime printed Node 24.19.0 / Next 16.5.3; the package manifest was
not changed to match or reinstall dependencies.

The script tests create synthetic `.env`, `.env.local`, `.env.development`,
`.env.development.local`, `.env.production`, `.env.production.local`, `.env.test`
and `.env.test.local`, plus a nested unknown dotenv file. They run the actual Next
env loader and a wrapper-spawned child and verify no canary names/values survive.
The integration probe uses a fake copy of this repo's approved source, synthetic
files and parent exports, then checks server-side runtime and mirrored-source reload.

The final identity run completed teardown normally but failed all five assertions.
For comparison, the original HEAD launcher and original HEAD wrapper were restored
only inside a temporary baseline harness, using the same installed dependencies,
webpack, mock browser fixture and original snapshot logic. The logged-out identity
case reproduced the same timeout/loading screen (1 failed, exit 1). This establishes
an existing browser-test failure for that case; no browser-product fix is included.
The exact root cause of the hydration/loading failure remains unresolved. The server
runtime isolation probe and build succeeded independently of browser hydration.

## Remaining limits

This is env-discovery isolation for trusted development commands, not an OS sandbox.
Installed node_modules and user tooling/HOME configuration remain trusted. An explicit
absolute path, custom dotenv loader, malicious dependency or caller-written command
can intentionally read outside the snapshot. The dependency symlink is deliberately
not traversed by dotenv scans. Do not preload env files into the wrapper itself.

The Node network preload blocks normal non-loopback fetch/socket use and fetch
redirects, and fonts are synthetic. It is defense in depth, not an OS egress boundary;
browsers require the mock fixture's interception, and loopback services may proxy
traffic. Interactive maps may still request external tiles/routes. Fonts differ from
production. No real accounts/services or Docker-dependent reset/seed were exercised.
Placeholder anon keys cannot authenticate to local GoTrue.

Only allowlisted paths are mirrored; config/dependency changes can require restart.
The mirror is not an atomic multi-file transaction. Source symlinks are refused,
including links that might otherwise be convenient for development. Windows process
termination behavior was not exercised. PID reuse errs toward refusal. Concurrent
same-purpose commands in one checkout refuse rather than share a workspace.

A SIGKILL between creating a lock and writing its PID needs manual inspection and
cleanup; an interrupted stale-lock reclaim can similarly leave `.lock.reap`. A SIGKILLed integration probe can leave its fixed fake source directory;
future probes refuse until it is stopped/removed. A contaminated workspace is refused
until explicitly removed after stopping its owner. Same-user hostile concurrent
filesystem tampering is outside the guarantee. Different checkouts each have their
own bounded pair; this batch does not delete another checkout's current snapshots.
