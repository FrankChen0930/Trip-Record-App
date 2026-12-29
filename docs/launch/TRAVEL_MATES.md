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
