# UI/UX stage 1 — persistent synthetic experience and before audit

Branch `feat/uiux-simplify`, baseline `d449e70`. This stage preserves the baseline UI. Only the local experience clock is routed through `lib/uiux-clock.ts`; no redesign, production SQL or travel-mates tidy API changes.

## Experience

Open **http://localhost:3300/login** from Windows. Windows PowerShell `Invoke-WebRequest` returned HTTP 200 on 2026-12-30.

```sh
sg docker -c 'node scripts/local/uiux-env.mjs up'
sg docker -c 'node scripts/local/uiux-env.mjs app' # default 2035-01-10
sg docker -c 'node scripts/local/uiux-env.mjs status'
sg docker -c 'node scripts/local/uiux-env.mjs reset' # only two exact fixture trips
sg docker -c 'node scripts/local/uiux-env.mjs stop'  # app + u containers; volume retained
sg docker -c 'node scripts/local/uiux-env.mjs up'
sg docker -c 'node scripts/local/uiux-env.mjs app --today 2035-01-18' # stop first to change date
# Only when deliberately discarding u:
sg docker -c 'node scripts/local/uiux-env.mjs teardown'
```

Synthetic login addresses and generated password are in **ignored `.local-supabase/u/credentials.local.txt` (0600)**. No password belongs in handoffs, screenshots or commits. Four local email logins: owner, mate A, mate B, restricted spectator; all addresses use `example.test`. Google and external platforms are not used.

- Trip A `10000000-0000-4000-8000-000000000040`: 2035-01-16–20, two cross-timezone flights, four-night lodging, pending tidy 3, shared 0. Historic-source setup matches unified-demo's transaction-scoped pre-08 fixture technique, disabling/restoring user source triggers only during seeding. This is not a recreation of the data worker's full 06→08 upgrade investigation.
- Trip B `10000000-0000-4000-8000-000000000041`: 2035-01-09–13, Day 2 at default test date, three participants, three linked shared cards, assignees, pending/booked statuses, ticket, official plan, Day 1–3 stops, expenses, two candidates, journal and memo. Spectator belongs to group but has no limited-trip participation; shared RPC refuses it.
- `up` follows existing C schema plan in **u only**, keeps Import off, then installs existing production legacy bridge and 01–08. Installation journal refuses partial installs. `reset` removes descendants only for exact two fixture trip IDs, keeps account passwords and schema intact, and reseeds. Fixed source/shared-card IDs keep ordering comparable.
- u identity: `trip-record-local-u`, `.local-supabase/u`, Supabase base 55720 (API 55721, PG17 55722), app 3300 only. Backend binds loopback; app binds 0.0.0.0. Existing b/c/p, 3000 and their volumes are not targets. Every write command checks D free ≥50 GiB (first stack startup additionally reserves 10 GiB under existing preflight).
- App launches in an env-free isolated mirror under `/tmp`, watches this worktree, and stores its validated launcher PID in the u directory. `stop` checks exact command identity before signaling. `teardown` accepts only exact u container/volume names; no prune.
- Today override is honored only with explicit non-production u flag and exact local u API. Home, TodayCard, timeline initial day, day strip/progress, wallet, opening-hours highlight and photo calendar share the helper. Auth/receipts/persistence timestamps keep real clocks. Hosted deployment verification rejects all UIUX override names.

## Reproduce baseline evidence

```sh
sg docker -c 'LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node scripts/local/uiux-before.mjs'
node scripts/local/uiux-audit.mjs
```

Outputs: `/home/frank/trip-record-handoffs/uiux-simplify/run-20261230/before/` and `UI_AUDIT.csv`. Screenshot script uses real local password login and real UI mutations; resets synthetic trips per viewport and at end. No mocked routes or responses. External requests are blocked; no online map, Places, hotel-page or Google OAuth verification is claimed. Screens are sky, 390×844 and 1440×900. Other widths/themes, full redesign, DB regression matrix and independent integration acceptance belong to stage 2.

Measurements start from trip home top for each task, count DOM clicks (one select selection counts as one), exclude typed characters, and sum absolute document/inner scroll movement including focus scrolling. Navigation reset-to-top is excluded. These are this scripted path's costs, not a claim of universal minimal clicks. Audit has separate rows per viewport and leaves after columns empty. Sheets/permission/deep-link inventory distinguishes source inspection from actual browser evidence.

## Validation

- `npm run typecheck`: pass.
- `npm test`: 116 test files pass, zero failures/skips.
- Affected local/env/clock tests: 24 cases pass, zero failures/skips, using `--test-isolation=none`.
- Before browser run: 40 PNG (4,483,715 bytes), 16 completed measurements, zero pageerrors; actual login, claim, invite, tidy, vote/schedule and expense submission.
- UI_AUDIT.csv: 77 rows (22 page routes plus overlays/conditions and measurements); after columns empty.
- Scoped ESLint: zero errors; baseline `<img>` warnings in homepage and TripHero remain.
- Extra `npm run test:scripts` attempted under sandbox: did not finish (exit 143), with additional failures that were not diagnosed in this stage. Isolated reproduction of `scripts/ai-connect/real-demo.test.mjs` confirms four baseline `no-shadow` findings in unchanged create-demo/unified-shots scripts. Do not treat the broad suite as passing.
- Lifecycle stop → up → app → status passed: u volume retained, same synthetic trips restored; final six u containers and app running. Windows app and u Auth health endpoints both returned HTTP 200. Teardown target guard unit tested; real teardown intentionally not run.
- No production build, deployment, push, real OAuth or production DB investigation in this stage.

Section 4 is owned by `feat/uiux-summary` in the other worktree. Coordinator merges it later; this branch does not change its SQL or tidy RPC logic.

Affected-test command:

```sh
node --experimental-strip-types --test --test-isolation=none scripts/local/uiux-env.test.mjs scripts/local/local.test.mjs scripts/local/unified-demo-env.test.mjs scripts/dev/with-isolated-env.test.ts lib/uiux-clock.test.ts lib/env/deploy.test.ts lib/env/local.test.ts
```
