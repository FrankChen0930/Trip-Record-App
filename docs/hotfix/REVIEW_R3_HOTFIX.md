**Verdict: Request changes before re-enabling the Data API.** The core table policies substantially improve isolation, but the supplied Storage policies and rollback have concrete defects. Several production-dependent access paths remain unverified.

Reviewed **`4f47721 → 104a202` using Git snapshots only**. No files were modified. All references below refer to `104a202`, not the working tree. I also ran two isolated, in-memory PGlite reproductions using SQL retrieved from that commit.

## High

### 1. Core rollback fails after applying the supplied Storage policies

**References:** `supabase/hotfix/20261225000100_hotfix_rls.rollback.sql:159`; `supabase/hotfix/storage_policies_draft.sql:10`; `docs/hotfix/HOTFIX_1_0_DEPLOYMENT.md:72`

The Storage policies depend on `public.app_is_active_member()`. The core rollback drops that function before the deployment instructions remove the Storage policies.

**Failing scenario:** Apply forward SQL, apply the Storage draft as instructed, then follow rollback steps 2–4. PostgreSQL rejects the function drop, aborting the entire rollback transaction.

**Reproduced result:**

```text
cannot drop function app_is_active_member() because other objects depend on it
```

**Fix:** Remove the dependent Storage policies before dropping helpers, preferably in a coordinated rollback transaction. Correct the documented order and test forward → Storage → rollback. Do not solve this with an unrestricted `DROP FUNCTION ... CASCADE`.

### 2. Any bound member can overwrite or delete another group’s covers

**References:** `supabase/hotfix/storage_policies_draft.sql:10–20`; `features/trips/api.ts:35–43`

The Storage draft authorizes writes using only bucket identity and active membership. It never checks the object’s trip, group, or owner. Its restrictive guards impose the same membership-only condition.

**Failing scenario:** A group-A member obtains an existing group-B cover path from its public URL and directly calls the Storage API to delete it. The supplied DELETE policy authorizes this. UPDATE similarly permits overwriting existing covers when the required SELECT permission is available.

This remains possible even though group B’s `trips` row is protected by RLS.

**Fix:** Associate cover objects with an authorized trip, then check trip access for INSERT and both old/new UPDATE locations and DELETE. Existing `covers/<random-name>` objects need a trusted mapping or a temporary policy that denies destructive client operations.

### 3. “Verified email” claim is unsafe if Auth auto-confirms addresses

**References:** `supabase/hotfix/20261225000100_hotfix_rls.sql:138–145`; `docs/hotfix/HOTFIX_1_0_DEPLOYMENT.md:78–80`

**Configuration-dependent; not established as enabled in production.**

The RPC treats a non-null `auth.users.email_confirmed_at` as proof of mailbox ownership. Supabase documents that disabling **Confirm Email** implicitly confirms addresses in the database. [Supabase Auth configuration](https://supabase.com/docs/guides/auth/general-configuration)

**Failing scenario:** Public email/password signup is enabled with confirmation disabled. An attacker registers an unbound member’s preconfigured email, receives an authenticated session, and calls the claim RPC. The timestamp check passes without mailbox verification. If the target member has admin role, the attacker obtains admin access.

**Fix:** Make verified-email Auth configuration a mandatory release gate, including signup and email-change behavior. If that guarantee cannot be established, disable automatic email claims and use an owner-controlled binding process. Never substitute user-editable `user_metadata.email_verified`.

A provider lacking `email_verified` is not automatically exploitable here: the relevant question is whether Auth independently verified the **current** `auth.users.email`.

## Medium

### 4. Realtime DELETE events are outside the promised row isolation

**References:** `features/itinerary/hooks/useItinerary.ts:41–49`; `features/expenses/hooks/useExpenses.ts:25`; `docs/hotfix/HOTFIX_1_0_DESIGN.md:22,54`

The ticket subscription listens to the entire table. More importantly, Supabase does not apply RLS to DELETE events; with RLS enabled, the old record contains only its primary key. [Supabase Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)

**Failing scenario:** An authenticated outsider subscribes directly to DELETE events on a published table. Table SELECT grants remain available to `authenticated`, while row-level membership checks cannot authorize the deleted row. Deleted identifiers and timing can cross group boundaries. Removing channels in the legitimate UI does not constrain a hostile client.

**Fix:** Do not release with an unqualified “unbound users receive no data” claim while this path remains enabled. Remove affected tables from Postgres Changes until an authorized broadcast mechanism is available, or explicitly accept and verify the limited metadata exposure. Test using a hostile subscription without the app’s filters.

### 5. Existing authenticated sequence privileges survive the hotfix

**References:** `supabase/hotfix/20261225000100_hotfix_rls.sql:75,79,82`; `supabase/hotfix/postcheck_readonly.sql:19`

Sequence privileges are revoked from `anon` and PUBLIC, but not from `authenticated`. There is no authenticated sequence postcheck.

**Failing scenario:** A production sequence already grants `authenticated` UPDATE or USAGE. A user with no bound member retains those privileges independently of table RLS.

**Reproduced:** After applying forward SQL to a fixture with such a legacy grant, an unbound authenticated role successfully executed:

```sql
select setval('public.legacy_sequence', 900000);
```

This proves retained SQL privileges. It does **not** establish direct browser reachability: the inferred schema has no public application sequences, and a REST exploit would require an exposed sequence-using interface.

**Fix:** Inventory existing sequences, revoke authenticated privileges, and restore only those required by reviewed inserts. Include sequence-using RPCs and all relevant object creators’ default ACLs in the review.

### 6. Photo deletion can destroy objects still referenced elsewhere

**References:** `app/api/photos/object/route.ts:25–29`; `features/photos/lib/keys.ts:16–23`

The shared-reference check:

- sees only rows visible through the caller’s RLS;
- checks only the exact original `storage_path`;
- does not check references to the derived thumbnail being deleted.

**Failing scenario:** A historical group-B photo references an object under an accessible group-A trip prefix. Group A deletes its row. The reference query cannot see group B’s row, returns one reference, and the server deletes the shared object. A separate row referencing the thumbnail is missed even within the same group.

The inferred schema permits these references; it has no storage-path uniqueness or trip-prefix constraint.

**Fix:** Use a narrowly authorized server operation that checks references globally for every object being removed, including thumbnail aliases. Prefer a trusted object registry and coordinated deletion process; do not expose a general global-photo lookup RPC.

### 7. Normal trip creation defaults to a value RLS rejects

**References:** `app/page.tsx:56,118–125,229–233`; `supabase/hotfix/20261225000100_hotfix_rls.sql:183–189`

The form defaults to no group and labels group selection optional. RLS permits a normal member to create or update a trip only with a group they belong to.

**Failing scenario:** A normal member opens “new trip,” supplies the required name/date, and saves without changing the default group. INSERT fails. Selecting “no group” while editing also fails.

**Fix:** Require an authorized group for normal members, choose a sensible default, and reserve “no group” for admins. Disable creation with an explanation when the member has no group.

### 8. Query failures and denied mutations can be reported as empty data or success

**References:** `app/page.tsx:33–35`; `app/places/page.tsx:47,227–235`; `features/members/hooks/useTripMembers.ts:10–21`; `features/trips/hooks/useTripMutations.ts:9–12,24–26`

Several views discard query errors and default data to empty arrays. Mutation handlers generally inspect only `error`, although RLS-denied UPDATE/DELETE operations can succeed with zero affected rows.

**Failing scenarios:**

- A retained restrictive policy blocks `wish_places`; the page displays “no saved places.”
- Member/group roster queries fail; expense and ticket member lists become empty.
- Membership is revoked while a page remains open; a trip UPDATE affects zero rows, but the UI reports that changes were saved.

NULL-group trips and ownerless wishes are deliberately hidden from normal members. That is documented behavior, but the UI does not explain why previously visible historical data disappeared.

**Fix:** Propagate loading/error states through roster hooks and render them explicitly. Require returned IDs or affected-row confirmation for mutations. Confirm historical NULL-group and NULL-owner access changes with the owner before release.

### 9. Deployment and rollback instructions do not incorporate the disabled Data API

**References:** `docs/hotfix/HOTFIX_1_0_DEPLOYMENT.md:31–37,51–64,68–76`; `features/auth/AuthBridge.tsx:29–41`; `lib/serverAuth.ts:19`

The plan assumes the app can verify membership before SQL deployment and perform browser smoke checks afterward. Both browser membership checks and server authorization depend on the Data API.

**Failing scenario:** With the Data API disabled, valid Google login succeeds but membership authorization fails. Only `PGRST202` receives compatibility treatment; API-disabled failures do not. The documented production sequence never states when to re-enable the API. Conversely, rollback restores unrestricted grants without explicitly disabling the API first.

**Fix:** Specify this order:

1. Keep the Data API disabled while deploying the app and applying SQL.
2. Verify database behavior through an owner-controlled SQL connection using caller roles.
3. Re-enable the Data API only after those checks pass.
4. Perform real browser/API/Realtime smoke tests; retry or reload existing authorization-error screens.
5. Disable the Data API **before any rollback** that restores unrestricted access.

The app cannot provide normal database functionality while its required Data API is disabled.

## Low

### 10. Login still advertises the retired PIN claim flow

**Reference:** `features/auth/components/LoginScreen.tsx:119–120`

The login screen promises member selection and a four-digit PIN claim, but that implementation has been removed.

**Fix:** Replace the text with the preassigned-email authorization process. I found no remaining executable PIN claim or localStorage-based identity switch in the reviewed application paths.

## Checks that appear sound within the inferred schema

- PUBLIC/table/column grants are explicitly revoked before safe grants are restored. Existing **permissive** policies are bounded by restrictive guards.
- Unbound users cannot perform ordinary row CRUD on the 13 tables under the new predicates.
- Normal members cannot directly update `role`, `user_id`, `email`, or `pin`, or manage group membership.
- Direct PIN/email SELECT is denied; the roster RPC exposes email only to self/admin.
- Trip group changes and child-row moves check destination access. Ticket authorization follows itinerary → trip. `wish_places.found_by` changes are bounded.
- NULL-group trips are admin-only. Unbound members remain stored and can appear in authorized group rosters.
- Claim matching is case-insensitive equality, not pattern matching. Ambiguous matches and already-bound targets are rejected. The table lock serializes claims and the admin binding RPC.
- Auth-side email changes do not transfer an existing binding: authorization remains attached to the UID.
- Helpers use postgres ownership, empty `search_path`, qualified relations, and restricted EXECUTE grants.
- Server routes verify bearer tokens using `auth.getUser(token)`. Photo routes additionally check trip/group access. Presign generates the key server-side; delete rejects traversal-shaped keys.
- Unknown public views/materialized views and remaining executable unknown public SECURITY DEFINER functions abort the forward transaction.

**Compatibility caveat:** Retained restrictive policies can still deny legitimate operations. Revoking PUBLIC function EXECUTE can also break defaults or policy functions previously executable only through PUBLIC. The inferred baseline and current tests cannot settle either production dependency.

## What the tests do not prove

`tests/db/hotfix-rls.test.mjs` provides useful policy checks, but it does not prove:

- **Production-schema equivalence:** actual policies, triggers, partitions, owners, inherited privileges, exposed schemas, defaults, extensions, and function bodies remain unknown.
- **Auth verification guarantees:** its `auth.users` stub cannot model auto-confirmation, provider verification, identity linking, or email-change workflows.
- **Real concurrency:** claims run sequentially on one PGlite connection; no simultaneous independent-session claim test exists.
- **Storage security or coordinated rollback:** the suite never applies the Storage draft before rollback.
- **Existing authenticated sequence isolation:** only future anonymous sequence access is tested.
- **Realtime isolation:** publication, replica identity, DELETE delivery, token refresh, and hostile subscriptions are untested.
- **Real PostgREST/browser behavior:** synthetic role switching does not verify schema-cache refresh, actual JWT handling, Data API toggling, or column grants through the API.
- **Media integrity:** no real R2 signing/PUT/delete tests, hidden shared references, thumbnail aliases, or concurrent reference changes.
- **Historical-data compatibility:** synthetic expenses, members, and photos do not establish that all production references and key formats remain usable.
- **Exact rollback restoration:** the suite checks selected restored access, not full before/after ACL equivalence. Forward reruns are tested; repeated rollback is not supported after its snapshot schema is dropped.
- **UI error honesty:** SQL assertions do not establish that empty/error states and zero-row writes are presented correctly.

I did not rerun the repository’s full suites or treat the acceptance document’s recorded results as independent verification. The two targeted snapshot-only reproductions confirmed findings 1 and 5.

Finally, **known R2 public URLs—and public cover delivery where configured—remain readable by anonymous users regardless of RLS** (`features/photos/api.ts:8–23`; `docs/hotfix/HOTFIX_1_0_DESIGN.md:24`). This is an explicitly retained exposure, not a table-policy bypass; the release must not claim that the hotfix makes those media private.