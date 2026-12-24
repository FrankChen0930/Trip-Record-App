import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { removeIdleWorkspace } from './isolated-workspace.mjs';
removeIdleWorkspace(fileURLToPath(new URL('../..', import.meta.url)), 'e2e');
removeIdleWorkspace(fileURLToPath(new URL('../..', import.meta.url)), 'e2e-phase1');
// Fixed allowlist only. Never recurse through arbitrary caller paths.
for (const path of ['test-results', 'playwright-report', 'blob-report']) rmSync(new URL(`../../${path}`, import.meta.url), { recursive: true, force: true });
// Only the hashed workspace above belongs to this checkout. Legacy snapshots
// may belong to another active worktree and must never be swept globally.
console.log('Removed Playwright artifacts and E2E server snapshots');
