import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { isolatedBuild } from './isolated-build.mjs';
import { guardTestDatabase } from '../guard/test-database.mjs';

export function isolatedEnv(parent = {}, appEnv = 'development', template = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8')) {
  if (!['development', 'test'].includes(appEnv)) throw new Error('APP_ENV: isolated development/test only');
  // Allow only OS/tool paths. Inherited cloud credentials, NODE_OPTIONS and dotenv selectors are discarded.
  const env = Object.fromEntries(['PATH', 'HOME', 'USER', 'TMPDIR', 'SystemRoot', 'WSL_DISTRO_NAME'].filter(k => parent[k]).map(k => [k, parent[k]]));
  for (const match of template.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)) env[match[1]] = '';
  Object.assign(env, {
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
export async function main(args = process.argv.slice(2)) {
  let appEnv = 'development';
  if (args[0] === '--app-env') { appEnv = args[1]; args = args.slice(2); }
  if (args[0] === '--') args = args.slice(1);
  if (!args.length) throw new Error('Command required');
  const env = isolatedEnv(process.env, appEnv);
  // Next build owns NODE_ENV; explicit production is safe here because APP_ENV/URLs stay isolated.
  if (args.includes('build')) env.NODE_ENV = 'production';
  console.log(`Isolated ${appEnv}: Supabase loopback; external credentials overridden`);
  const snapshot = args.includes('build') ? isolatedBuild() : null;
  const child = spawn(args[0], args.slice(1), { env: { ...env, ...snapshot?.env }, cwd: snapshot?.cwd, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
  try { await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); resolve(); }); }); } finally { snapshot?.cleanup(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => { console.error('Isolated command refused or failed'); process.exitCode = 1; });
