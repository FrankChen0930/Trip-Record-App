# Shared bookings (D/E)

## Inventory and implementation contract

Inspected `06_travel_mates.sql`: isolated app_mates items/planners/history; participant-only access, CAS writes, request receipts, undo, explicit share and sensitive field validation. Existing share has no source identity and can duplicate. Public RPC signatures must remain compatible.

Normal App `features/travel/api.ts` calls `app_save_travel_booking`; WalletPage shows private flights/stays/wallet and an explicit ShareSummary. AI `ai_create.confirm` also calls the same booking RPC for flights/stays and separate wallet rows. Flight passengers, lodging guests, booking_private_details and wallet holders retain their private RLS. AI status lives on the private wallet; source lodging has no booking status. A URL is never evidence of booking.

Trip list access uses `app_can_read_trip` / `app_trip_role`: active organizer, explicit participant, or non-private trip's group member. Legacy fallback must reproduce this rule for arbitrary assignee candidates, without inserting participant rows. Explicit-participant trips retain participant-only collaboration.

08 depends only on 06 (and its existing baseline). Source triggers cover every write path; unique (kind, source_id) prevents duplicates. Source summaries use allowlisted columns, sanitize text and public URLs, never read private tables. Source edits increment item version only when public data changes; preserve item status/assignee. Source deletion cancels linked items. Historical source rows are not published during installation: tidy preview + one transaction confirmation checks an opaque public-field fingerprint. Rollback preserves flights/lodging and shared items, restoring 06 routines.

Work remains local, synthetic fixtures only; no push/deploy/production access.
