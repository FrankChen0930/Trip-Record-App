# Phase 4 appended migrations

Forward SQL uses `2026122600NNNN_name.sql`, with a matching `.rollback.sql`.
The layer generator appends these files after all phase3 files, regardless of
timestamp. Existing manifest entries must keep their order and bytes.

No product migration is included yet. C08, B06, B07, B12 and B11 remain pending.
