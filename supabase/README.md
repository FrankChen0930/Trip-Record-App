# Local Supabase infrastructure

This directory is for **local synthetic development only**. CLI 3.8.0 initialized
`config.jsonc` offline. Docker is not installed and no stack was started.

- `migrations/`: one inferred baseline, NOT verified against production.
- `legacy-migrations/`: historical byte-identical SQL, excluded from replay; p2b unsafe/unapplied.
- `seed.sql`: fixed synthetic accounts and rows, no real media.
- `local-storage.sql`: local bucket stub only, no RLS/policy changes.

Use guarded scripts in `scripts/db/`, not remote/link/push commands. Read
[environments](../docs/dev/ENVIRONMENTS.md), [seed guide](../docs/dev/SEED_DATA.md)
and [backup/recovery](../docs/ops/BACKUP_AND_RECOVERY.md) before use. Replace the
inferred baseline with an actual reviewed dump when available; never deploy it.
