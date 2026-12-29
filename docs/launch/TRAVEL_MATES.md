# Travel mates — Stage 1

Scope: App collaboration only; WebMCP and remote MCP presets are deferred. Reference: travel-mates-spec.md (read in full), base 1af8742, branch feat/travel-mates. No AGENTS.md exists in the worktree or its ancestor directories checked. No dotenv files, deployment or production access.

## Inventory and decisions (before implementation)

- `lib/authz/invitation.ts` and `policy.ts` are explicitly draft domain models. Production enforcement is manifest step 06. Group administrators can issue quick/review/email-bound invitations. A verified Google identity with a NEW email can join a quick invitation without prebinding; review needs approval. No arbitrary email claiming is allowed.
- Ordinary organizers can only issue trip review/email-bound invitations targeting a visible existing active member. Therefore an ordinary trip creator cannot invite a NEW friend directly today. Add a separate, organizer-authorized trip quick invitation RPC, reusing invitations, receipts, trip_participants and OneTimeLink. One use per link, seven-day maximum, revocable; verified Google login plus explicit acceptance required. Creates a new ordinary member, never binds a historical member, adds no group membership. Existing invitations/Approvals remain unchanged. A GitHub/download/trip URL carries no capability; the secret invitation is intentionally a bearer admission capability and must only be sent to the intended friend.
- InviteLanding currently uses a popup login and requires a second acceptance, then links to roster. New trip links use one “加入旅程” action, retain explicit intent in tab memory during popup login, and return to the trip. Existing invite behavior remains compatible.
- `organizer_member_id` drives management and creation attribution; `created_by` drives private booking ownership. Neither is a planner label. The planner lives in a separate versioned row, editable by every active participant.
- Step 14 isolates flights by passenger and wallets by creator/holder; private details require owner/explicit grants. Step 16 saves flight/wallet membership atomically and restricts their edits to creator; lodging lacks a creator column and is editable by participants. For explicit legacy lodging sharing, require an existing lodging guest as the narrowest provable association. Never infer booker or payer from guest/assignee.
- Shared summaries are new rows, not copied automatically. Flight owner or lodging guest previews a narrow allowlist and explicitly shares. No notes, private details, original URLs or financial columns are copied. Lodging dates are dates, with no midnight rendering.
- Public URLs: conservative HTTPS website origin only, and Google Maps public search/place paths without query, fragment, credentials, escapes or order-management paths. Users must replace private/shortened/token-bearing URLs with public ones. Free text is bounded and rejects recognizable sensitive formats; the form explicitly prohibits personal/order/payment information. As with any free-text app, intentionally disguised secrets cannot be semantically detected.

## Implementation and validation plan

1. Add isolated `app_mates` storage, participant RLS, fixed-search-path authenticated RPCs, safe summary validation, CAS history/idempotency/undo, limited trip invitations. Rollback drops only this feature's objects, preserving accepted memberships and private bookings. No changes to AI migrations 01–05 or expected-columns (new schema only).
2. Add account-scoped App cards, planner/assignee/status controls, explicit creation/sharing preview, short prompt and paste diff with ambiguous match selection. Keep reusable RPC boundary for later tools.
3. Unit tests cover parsing, redaction boundaries and identity reset; PGlite and disposable PG17 cover accounts, admission, privacy, stale updates, replay, undo and revocation. Re-run affected AI reads/proposals and typecheck.

Commands: `npm run typecheck`; affected Node tests; `node --experimental-strip-types --test --test-isolation=none tests/db/travel-mates.test.mjs`; `sg docker -c 'node scripts/local/test-db-real.mjs travel-mates ai-create ai-production'`.

## Delivery / entry points

- `/trip/[id]`: “一起安排這趟旅程”, planner switch, claim/reassign/status/edit, invite new friend, paste AI text, personal undo history. The same shared cards appear for the selected day in the timeline; checkout day is excluded and dateline flights cover both local dates.
- `/trip/[id]/wallet`: a flight's creator or a lodging's existing guest can choose “分享行程摘要”, edit the allowlisted preview, then explicitly confirm. Original rows, private details, passenger/holder links and payments remain intact.
- `/invite/<single-use-token>`: new `m_` links show one “加入旅程” action. A logged-out user's explicit intent survives the popup login for five minutes using a non-bearer SHA-256 fingerprint in tab storage; no invitation token is sent to OAuth or persisted in storage. After admission a full navigation reloads the membership bridge and opens the trip.
- Prerequisites: reviewed migration and the existing Phase 1 membership rollout (`NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP=1`). No new feature flag, AI Import, WebMCP or remote MCP preset is required. Nothing has been deployed/applied to a remote database in this run.

## Exact verification results

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| Affected Node suites (command below) | **399 passed, 0 failed, 0 skipped** |
| `node --experimental-strip-types --test --test-isolation=none scripts/prod/upgrade.test.mjs` | **13 passed, 0 failed, 0 skipped**; sealed manifest/outer transaction checks |
| PGlite regression command below, with migration overlay | **104 passed, 0 failed, 3 skipped** (107 total); three pre-existing PG17-only contention cases |
| `node --experimental-strip-types --test --test-isolation=none tests/db/travel-mates.test.mjs` | **11 passed, 0 failed, 0 skipped**; PGlite uses sequential CAS and explicitly does not claim backend concurrency |
| `sg docker -c 'node scripts/local/test-db-real.mjs travel-mates ai-create ai-production'` | **50 passed, 0 failed, 0 skipped**: travel-mates 11, ai-create 21, ai-production 12, ai-production-legacy 6 |
| PG17 evidence | `PG17_MATES_TWO_BACKENDS_ONE_VERSION_CONFLICT`, `PG17_AI_CREATE_TWO_BACKENDS_ONE_EXECUTION`; the runner fails if proof is absent |
| Offline Chromium command below | **PASS**: sky/postcard/aurora, 390px mobile and 1280px desktop, no horizontal overflow, 44px controls, claim/cancel/confirm, ambiguous match/diff/paste, account switch, creation preview/cancel, external requests blocked |
| ESLint (all changed App files plus UI runner/fixture), `git diff --check` | exit 0 |

```sh
node --experimental-strip-types --test --test-isolation=none features/travel-mates/*.test.ts features/invitations/api.test.ts features/auth/sessionBoundary.test.ts features/auth/sessionMutations.test.ts lib/authz/*.test.ts lib/ai-ops/*.test.ts lib/ai-connect/*.test.ts scripts/local/test-db-real.test.mjs

DB_TEST_TRAVEL_MATES=1 node --experimental-strip-types --test --test-isolation=none tests/db/travel-mates.test.mjs tests/db/ai-create.test.mjs tests/db/ai-production.test.mjs tests/db/ai-production-legacy.test.mjs tests/db/ai-ops.test.mjs tests/db/ai-ops-write.test.mjs tests/db/phase1-membership.test.mjs tests/db/travel-bookings.test.mjs tests/db/batch3-travel-money.test.mjs

LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node scripts/local/test-travel-mates-ui.mjs
```

The browser harness bundles actual components with a synthetic transport and cached browser/font dependencies; it does not start Next, load dotenv, or prove real Google OAuth. Screenshots: `test-results/travel-mates/{sky,postcard,aurora}-mobile.png` (ignored artifacts). SQL authorization is separately exercised under authenticated roles on PGlite and PG17. The existing five read operations and four enabled proposal operations retain their regression coverage; the opt-in fixture overlay installs 06 before those suites run, and the production legacy suite applies the complete sealed manifest.

## Migration, rollback and remaining limits

- New migration: `supabase/production/ai/06_travel_mates.sql`, appended after 05 in the sealed production manifest. SHA-256: `54806b1d1e29b843627dc8b86ab05de97f4eed32f86327208b7effe1981cc569`. Installation replay is harmless. Existing 01–05 and `expected-columns.json` are unchanged: only new schema objects and new public RPCs are added; no baseline column changes are needed.
- Rollback: `06_travel_mates.rollback.sql` drops the new RPCs/schema, including shared summaries/history, and revokes its outstanding invitations. Accepted ordinary memberships/receipts and every original booking remain. Back up the shared feature data before an operator-approved rollback; no rollback was run on remote data.
- Original lodging has no creator/booker field. Existing guest membership is the narrowest supported sharing authorization; the UI and server never infer payer/booker/passenger from assignment. Public website links must be HTTPS origins, map links must use the supported Google Maps paths; shortened/query/fragment/management links must be replaced.
- Paste confirmations are one transaction per selected line. On a conflict, prior successful lines remain recorded/idempotent; the UI reports that count and asks for a fresh comparison. Cancel before confirmation makes no writes. A member can undo only their own latest unchanged entity version; creation undo marks the shared row cancelled.
- Revocation is enforced at every RPC, including replay. Writes hold a shared membership lock until commit; an already-started write and revocation serialize. Active pages poll every five seconds and on focus, and discard content on a refused refresh. Account/trip changes remount drafts; a confirmation retains its original session operation.
- Live Google sign-up settings and two real friends' popup-login journeys were not inspected or exercised. They remain the shortest manual check after an authorized rollout: creator sends two distinct links, each friend logs in and joins, one claims the flight, the other marks the existing shared hotel booked, then creator revokes one friend and that old tab refreshes. No real accounts, messages or invitations were used here.
- WebMCP and the remote “only this trip” preset are deliberately unimplemented. Server RPCs and the typed App API are reusable entry points for that later work. A GitHub/source/trip URL never substitutes for authenticated participation.

## Commits and exact file inventory

Implementation commits on `feat/travel-mates`: `ac0db49` (inventory/plan), `e08d1bc` (SQL and DB regression), `25efa4d` (App/UI/unit/browser checks). A final documentation commit records this report.

Changed files (25):

- `app/trip/[id]/page.tsx`
- `docs/launch/TRAVEL_MATES.md`
- `features/management/InviteLanding.tsx`
- `features/travel-mates/MatesPanel.tsx`
- `features/travel-mates/PasteResults.tsx`
- `features/travel-mates/ShareSummary.tsx`
- `features/travel-mates/SummaryForm.tsx`
- `features/travel-mates/TripInviteLanding.tsx`
- `features/travel-mates/api.test.ts`
- `features/travel-mates/api.ts`
- `features/travel-mates/mates.css`
- `features/travel-mates/model.test.ts`
- `features/travel-mates/model.ts`
- `features/travel/WalletPage.tsx`
- `scripts/ai-ops/pglite.mjs`
- `scripts/local/test-db-real.mjs`
- `scripts/local/test-db-real.test.mjs`
- `scripts/local/test-travel-mates-ui.mjs`
- `supabase/production/ai/06_travel_mates.rollback.sql`
- `supabase/production/ai/06_travel_mates.sql`
- `supabase/production/manifest.json`
- `tasks/plan.md`
- `tasks/todo.md`
- `tests/db/travel-mates.test.mjs`
- `tests/fixtures/travel-mates-ui.tsx`
