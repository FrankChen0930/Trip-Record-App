# Phase 4 appended migrations

Forward SQL uses `2026122600NNNN_name.sql`, with a matching `.rollback.sql`.
The layer generator appends these files after all phase3 files, regardless of
timestamp. Existing manifest entries must keep their order and bytes.

Applied entries are immutable. B07 adds `20261226000300_preferences.sql`
with a data-preserving access-revocation rollback. See
`docs/phases/phase-2/B07_LOCAL_IMPLEMENTATION.md` for behavior and verification.
