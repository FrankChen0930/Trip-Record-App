import { assertLocalEnv } from '../../lib/env/local.mjs';
import { defaultFeatureFlags, featureFlagsForPurpose } from './e2e-servers.mjs';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { assertNoEnvFiles, prepareWorkspace, installOfflineHarness } from './isolated-workspace.mjs';
import { guardTestDatabase } from '../guard/test-database.mjs';

export function isolatedEnv(parent = {}, appEnv = 'development', template = '') {
  if (!['development', 'test'].includes(appEnv)) throw new Error('APP_ENV: isolated development/test only');
  // Allow only OS/tool paths. Inherited cloud credentials, NODE_OPTIONS and dotenv selectors are discarded.
  const env = Object.fromEntries(['PATH', 'HOME', 'USER', 'TMPDIR', 'LANG', 'TERM', 'CI', 'SystemRoot', 'WSL_DISTRO_NAME'].filter(k => parent[k]).map(k => [k, parent[k]]));
  for (const match of template.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)) env[match[1]] = '';
  Object.assign(env, {
    ...defaultFeatureFlags,
    NEXT_PUBLIC_GOOGLE_MAPS_KEY: '', NEXT_PUBLIC_GOOGLE_MAP_ID: '', GOOGLE_PLACES_API_KEY: '',
    R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '',
    ALLOW_REMOTE_TEST_DB_HOSTS: '', SUPABASE_SERVICE_ROLE_KEY: '', BACKUP_SUPABASE_URL: '',
    APP_ENV: appEnv, NODE_ENV: appEnv === 'test' ? 'test' : 'development',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-placeholder-not-a-real-key',
    SUPABASE_DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
    NEXT_PUBLIC_R2_PUBLIC_URL: 'http://127.0.0.1:54321/mock-media',
    R2_BUCKET: 'trip-photos-local', ALLOWED_ORIGINS: 'http://127.0.0.1:3000,http://localhost:3000',
    MOCK_EXTERNAL_SERVICES: 'true', NEXT_PUBLIC_MOCK_EXTERNAL_SERVICES: 'true',
    NEXT_TELEMETRY_DISABLED: '1', SUPABASE_TELEMETRY_DISABLED: '1',
    npm_config_offline: 'true',
  });
  guardTestDatabase(env, { localOnly: true });
  return env;
}
export async function runIsolated(args, { root = process.cwd(), appEnv = 'development', purpose = 'command', watch = false, prepare, onSpawn, localIntegration } = {}) {
  if (process.env.VERCEL_ENV || process.env.APP_ENV === 'production' || process.env.TRIP_RECORD_EXPECTED_ENV === 'production') throw new Error('ISOLATED_TOOL_DEPLOYMENT_REFUSED');
  if (!args.length) throw new Error('Command required');
  // Turbopack cannot resolve dependencies symlinked outside its filesystem root.
  // Keep that root narrow: use webpack rather than granting access to the checkout.
  const npmNext = ['npm', 'npm.cmd'].includes(args[0]) && args[1] === 'run' && ['dev', 'build'].includes(args[2]);
  const directNext = args.some(arg => /(?:^|[/\\])next(?:[/\\]dist[/\\]bin[/\\]next)?$/.test(arg)) && args.some(arg => ['dev', 'build'].includes(arg));
  if ((npmNext || directNext) && !args.includes('--webpack')) args = [...args, ...(npmNext && !args.includes('--') ? ['--'] : []), '--webpack'];
  const env = isolatedEnv(process.env, appEnv);
  Object.assign(env, featureFlagsForPurpose(purpose));
  if (args.includes('build')) env.NODE_ENV = 'production';
  if ((npmNext || directNext) && args.includes('dev')) env.NODE_ENV = 'development';
  if (localIntegration) {
    const allowed = ['NEXT_PUBLIC_LOCAL_UIUX_LAYER', 'NEXT_PUBLIC_LOCAL_UIUX_TODAY', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_DB_URL',
      'NEXT_PUBLIC_LOCAL_AUTH', 'R2_ENDPOINT_OVERRIDE', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY',
      'R2_BUCKET', 'ALLOWED_ORIGINS', 'AI_CONNECT_ENABLED', 'AI_CONNECT_WRITES_ENABLED',
      'AI_CONNECT_ORIGIN', 'AI_CONNECT_ALLOWED_REDIRECT_URIS', 'AI_CONNECT_BROKER_DATABASE_URL',
      'AI_CONNECT_SUPABASE_URL', 'AI_CONNECT_SUPABASE_ANON_KEY', 'AI_CONNECT_SUPABASE_JWT_SECRET', ...Object.keys(defaultFeatureFlags)];
    if (Object.keys(localIntegration).some(key => !allowed.includes(key))) throw new Error('Local integration environment refused');
    Object.assign(env, localIntegration, { MOCK_EXTERNAL_SERVICES: 'false', NEXT_PUBLIC_MOCK_EXTERNAL_SERVICES: 'false' });
    assertLocalEnv(env);
    guardTestDatabase(env, { localOnly: true });
  }
  const workspace = prepareWorkspace(root, { purpose });
  let timer;
  let child;
  const handlers = new Map();
  try {
    Object.assign(env, installOfflineHarness(workspace.directory));
    if (purpose.startsWith('e2e')) env.NODE_OPTIONS += ' --max-old-space-size=2048';
    if (prepare) prepare(workspace.directory);
    assertNoEnvFiles(workspace.directory);
    console.log(`Isolated ${appEnv} workspace: ${workspace.directory}`);
    // Playwright owns and kills the entire E2E process group, including SIGKILL.
    const grouped = process.platform !== 'win32' && !purpose.startsWith('e2e');
    child = spawn(args[0], args.slice(1), { cwd: workspace.directory, env, stdio: 'inherit', detached: grouped });
    if (child.pid) workspace.registerChild(grouped ? -child.pid : child.pid);
    const stop = (signal = 'SIGTERM') => {
      try {
        if (!grouped) child.kill(signal);
        else process.kill(-child.pid, signal);
      } catch (error) { if (error.code !== 'ESRCH') throw error; }
    };
    if (onSpawn) onSpawn(stop);
    for (const signal of ['SIGINT', 'SIGTERM']) {
      const handler = () => stop(signal);
      handlers.set(signal, handler);
      process.once(signal, handler);
    }
    let syncError;
    if (watch) timer = setInterval(() => {
      try { workspace.sync(); }
      catch (error) { syncError = error; stop(); }
    }, 1000);
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    });
    if (syncError) throw syncError;
    return code;
  } finally {
    clearInterval(timer);
    for (const [signal, handler] of handlers) process.removeListener(signal, handler);
    workspace.release();
  }
}
export async function main(args = process.argv.slice(2)) {
  let appEnv = 'development';
  if (args[0] === '--app-env') { appEnv = args[1]; args = args.slice(2); }
  if (args[0] === '--') args = args.slice(1);
  // Files are mirrored once a second for Next's normal hot reload.
  process.exitCode = await runIsolated(args, { root: resolve('.'), appEnv, watch: args.includes('dev') });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(`Isolated command refused or failed: ${error.message}`); process.exitCode = 1; });
