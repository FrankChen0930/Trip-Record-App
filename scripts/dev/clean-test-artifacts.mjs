import { readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
const stagePrefix = `trip-record-mock-${createHash('sha256').update(resolve('.')).digest('hex').slice(0, 12)}-`;
// Fixed allowlist only. Never recurse through arbitrary caller paths.
for (const path of ['test-results', 'playwright-report', 'blob-report']) rmSync(new URL(`../../${path}`, import.meta.url), { recursive: true, force: true });
// Only this checkout's E2E snapshots; do not prune another worktree's server.
for (const name of readdirSync(tmpdir())) {
  if (name.startsWith(stagePrefix)) rmSync(join(tmpdir(), name), { recursive: true, force: true });
}
console.log('Removed Playwright artifacts and E2E server snapshots');
