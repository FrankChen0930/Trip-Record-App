# Historical SQL — NOT the migration chain

These eight files were moved byte-for-byte with `git mv`. Their p*.sql names did
not match the CLI timestamp convention and they never contained a complete base schema.
Do not replay this directory. Historical filenames in STATUS.md refer here now.

Per dated STATUS.md entries / audit §8.4 (documentation, not a production inspection):
- p2a_add_member_auth_columns: applied.
- p2a_disable_legacy_rls: RLS documented as disabled, no independent execution record.
- p5_map_columns, p7_wish_places, p8_accommodation_hours, p9_member_roles,
  p10_trip_default_transport: documented applied.
- **p2b_enable_rls.sql: NOT applied; MUST NOT run as-is.** It drops policies,
  misses wish_places, permits roster/role/binding writes and lacks the final auth design.
- p9 includes real historical identifiers/data updates. It is not a synthetic seed.

Only ../migrations/20261224000000_baseline_inferred.sql is used for fresh LOCAL
instances. It is inferred, not verified, and must never be pushed to production.
