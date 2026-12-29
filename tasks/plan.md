# Travel mates Stage 1 implementation plan

Approved scope and acceptance criteria: user-provided `/home/frank/projects/travel-record-project/travel-mates-spec.md` and the Stage 1 task. Inventory and decisions: `docs/launch/TRAVEL_MATES.md`.

1. Inventory existing invitations, organizer rights, private flight/wallet boundaries.
2. Add independent participant-only summaries/planner, restricted invitation RPCs, versioned confirmed changes and safe undo. Preserve all old authorization/AI routines and private bookings.
3. Connect mobile App cards and explicit sharing; use the same write path for manual and pasted proposal confirmations, with account-bound drafts.
4. Verify unit behavior, manifest, PGlite and disposable PG17; document limits and commit logical changes. No deployment/push or real-data access.
