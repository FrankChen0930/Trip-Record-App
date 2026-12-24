import { readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { removeIdleWorkspace } from './isolated-workspace.mjs';
removeIdleWorkspace(fileURLToPath(new URL('../..', import.meta.url)), 'e2e');
// Fixed allowlist only. Never recurse through arbitrary caller paths.
for (const path of ['test-results', 'playwright-report', 'blob-report']) rmSync(new URL(`../../${path}`, import.meta.url), { recursive: true, force: true });
// E2E server snapshots (see start-e2e-server.mjs); fixed prefix in the OS temp dir only.
for (const name of readdirSync(tmpdir())) {
  if (name.startsWith('trip-record-e2e-')) rmSync(join(tmpdir(), name), { recursive: true, force: true });
}
console.log('Removed Playwright artifacts and E2E server snapshots');
