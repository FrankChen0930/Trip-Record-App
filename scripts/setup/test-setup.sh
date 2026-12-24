#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
printf '%s\n' 'Offline DB tests need no Docker: npm run test:db' 'Offline helper tests: npm run test:scripts'
bash scripts/setup/local-setup.sh
