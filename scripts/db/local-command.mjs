import { spawnSync } from 'node:child_process';
import { guardTestDatabase } from '../guard/test-database.mjs';
import { assertNoEnvFiles, isWorkspace, prepareWorkspace } from '../dev/isolated-workspace.mjs';
import { isolatedEnv } from '../dev/with-isolated-env.mjs';
export function runLocal(action, input = process.env) {
  if (!['reset', 'seed'].includes(action)) throw new Error('Unsupported local database action');
  guardTestDatabase(input, { localOnly: true });
  // The fixed local CLI target uses config.jsonc. Refuse mismatched endpoint inputs.
  const api = new URL(input.NEXT_PUBLIC_SUPABASE_URL);
  const db = new URL(input.SUPABASE_DB_URL);
  if ((api.port || '80') !== '54321' || db.port !== '54322' || db.pathname !== '/postgres') throw new Error('Target must match trip-record-local ports/database');
  const env = isolatedEnv(input, input.APP_ENV);
  const workspace = isWorkspace(process.cwd()) ? { directory: process.cwd(), release() {} } : prepareWorkspace(process.cwd());
  const cwd = workspace.directory;
  try {
    assertNoEnvFiles(cwd);
    const docker = spawnSync('docker', ['info'], { cwd, env, stdio: 'ignore' });
    if (docker.error || docker.status !== 0) throw new Error('BLOCKED: Docker is missing or unavailable. Use npm run test:db offline.');
    // CLI 3.8 uses local by default and has no --local flag. Never accept caller CLI args.
    let result;
    if (action === 'reset') result = spawnSync('npx', ['--offline', 'supabase', 'db', 'reset'], { cwd, env, stdio: 'inherit' });
    else {
      const psql = spawnSync('psql', ['--version'], { cwd, env, stdio: 'ignore' });
      if (psql.error || psql.status !== 0) throw new Error('BLOCKED: psql required for seed-only operation');
      const pgEnv = { ...env, PGHOST: db.hostname.replace(/^\[|\]$/g, ''), PGPORT: db.port, PGUSER: decodeURIComponent(db.username), PGPASSWORD: decodeURIComponent(db.password), PGDATABASE: 'postgres', PGPASSFILE: '/dev/null', PGCONNECT_TIMEOUT: '5' };
      result = spawnSync('psql', ['-X', '--set=ON_ERROR_STOP=1', '--file=supabase/seed.sql'], { cwd, env: pgEnv, stdio: ['ignore', 'ignore', 'ignore'] });
    }
    if (result.error || result.status !== 0) throw new Error('Local Supabase command failed');
  } finally { workspace.release(); }
}
