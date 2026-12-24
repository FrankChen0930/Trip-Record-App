# Deterministic synthetic seed

`supabase/seed.sql` contains only invented fixtures, fixed UUIDs and timestamps
(2026-12-24T00:00:00Z). It is transactional and idempotent via `ON CONFLICT DO NOTHING`;
it is a fixture loader, not a reconciler (it does not overwrite edits).
Emails are `admin@example.test` and `alpha@example.test`; links use example.test.
Names and PINs are synthetic. Two `auth.users` rows support FK binding only, with
no password, identity records, OAuth tokens or promise of a usable login session.

All UUIDs use prefix `00000000-0000-4000-8000-` and a 12-digit suffix:

| Table | Rows | Fixed suffixes / scenarios |
|---|---:|---|
| auth.users | 2 | 1,2; synthetic admin and Alpha bindings |
| groups | 2 | 10=Circle Alpha; 11=Circle Beta |
| trip_members | 4 | 20=admin (bound); 21=Alpha member (bound); 22=Beta (unbound); 23=shared ordinary member (unbound) |
| group_members | 5 | 30–34; Alpha contains admin, Alpha, shared; Beta contains Beta, shared |
| trips | 3 | 40=Taiwan 2026-04-01–03 (Alpha); 41=Korea 2027-01-15–18 (Beta); 42=past weekend 2025-11-01–02 (Alpha) |
| trip_itinerary | 5 | 50–54; Taiwan park, Korea rail ticket, restaurant, museum, past cafe |
| trip_accommodations | 2 | 60,61; Taiwan inn and Korea hotel; check-in/out times |
| trip_member_ticket_status | 2 | 70,71; ready and pending Korea ticket |
| trip_expenses | 3 | 80–82; equal 600, custom 900 (300/600), transfer 300 |
| trip_bucket_list | 3 | 90–92; attraction, accommodation and note |
| wish_places | 2 | 100,101; shared global list; friend and visited sources |
| trip_memos | 3 | 110–112; shared text, member text, checked todo |
| trip_journals | 2 | 120,121; Taiwan day 1 and Korea planning day 1 |
| trip_photos | 3 | 130–132; Taiwan/Korea day 1, past day 0 |

`storage_path` follows `trips/<tripId>/day<N>/<uuid>.webp`. These are **mock DB
indices**, not uploaded files; media UUID suffixes are 140–142. No real media,
remote place IDs or physical storage objects are included. URLs in the fixture
are documentation placeholders; do not fetch them in tests.

Dates are fixed relative to this phase's 2026-12-24 reference date. Korea remains
January 2027; tests assert this date range, not the machine clock's notion of future.
Amounts are unitless synthetic values: **no KRW/TWD mixing or currency claim**.

Intentionally absent future fields: currency/FX, timezone, structured flights,
airport/PNR, reservation numbers, restaurant category, trip country/city, external
import IDs/idempotency keys, ownership/audit columns, offline queues, per-trip
member/role model, multi-night stays and any Phase 1+ auth/RLS design. Restaurants
use ordinary itinerary activity rows. No product schema expansion is hidden in seed.

`supabase/local-storage.sql` is a separate local-only Supabase fixture for the
public `trip-covers` bucket only (no policy/RLS changes). It is not applied to
PGlite (which has no Storage schema), nor asserted to match production policies. Local uploads can remain blocked by
Supabase Storage defaults until a later explicitly reviewed local policy design.
The baseline does not contain auth/storage stubs; PGlite stubs live only in
`tests/db/bootstrap.mjs`.

Run offline validation using `npm run test:db`. Use guarded local reset/seed entrypoints
only after Docker/psql are available; see [environments](ENVIRONMENTS.md).
