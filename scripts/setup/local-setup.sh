#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
# No package installation, dotenv loading, remote CLI commands, or automatic Docker startup.
if ! command -v docker >/dev/null 2>&1 || ! node scripts/dev/with-isolated-env.mjs -- docker info >/dev/null 2>&1; then
  echo 'BLOCKED: Docker is missing or unavailable. Offline tests: npm run test:db'
  echo 'Install/enable Docker separately, then rerun this script. No local database was started.'
  exit 1
fi
printf '%s\n' 'Ready. Next steps (explicit local isolated commands):' \
  'node scripts/dev/with-isolated-env.mjs -- npx --offline supabase start' \
  'node scripts/dev/with-isolated-env.mjs -- node scripts/db/reset-local.mjs' \
  'node scripts/dev/with-isolated-env.mjs -- npm run dev' \
  'See docs/dev/ENVIRONMENTS.md: placeholder keys are not real local Auth keys.'
