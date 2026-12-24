#!/usr/bin/env bash
# Run from your normal WSL terminal: plugin installation writes ~/.claude.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

for plugin in ruflo-mods ruflo-swarm ruflo-console ruflo-protector; do
  claude plugin install "${plugin}@ruflo" --scope project
done

claude plugin list
printf '\nRuflo plugin installation commands finished. Restart Claude in: %s\n' "$PWD"
printf 'Then check /mcp and /ruflo.\n'
