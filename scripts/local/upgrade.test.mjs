import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { phaseFiles } from '../staging/generate-layers.mjs';

test('phase4 follows every phase3 file without changing previous order or adding rollback SQL', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'trip-phase-order-'));
  try {
    for (const phase of ['phase1', 'phase2', 'phase3']) await mkdir(join(directory, 'supabase', phase), { recursive: true });
    const files = ['phase1/200_first.sql', 'phase1/100_second.sql', 'phase2/050_second.sql', 'phase3/900_final.sql', 'phase3/900_final.rollback.sql', 'phase3/maintenance_unlock.sql'];
    for (const file of files) await writeFile(join(directory, 'supabase', file), '-- synthetic');
    const before = await phaseFiles(directory);
    assert.deepEqual(before, ['phase1/100_second.sql', 'phase1/200_first.sql', 'phase2/050_second.sql', 'phase3/900_final.sql'].map(f => `supabase/${f}`));
    await mkdir(join(directory, 'supabase/phase4'));
    for (const file of ['001_earlier_timestamp.sql', '001_earlier_timestamp.rollback.sql', 'README.md']) await writeFile(join(directory, 'supabase/phase4', file), '-- synthetic');
    assert.deepEqual(await phaseFiles(directory), [...before, 'supabase/phase4/001_earlier_timestamp.sql']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('upgrade import does not read installation, status, credentials or start services', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./scripts/local/local-upgrade.mjs')"], { encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr); assert.equal(result.stdout, '');
});
