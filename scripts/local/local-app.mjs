import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runIsolated } from '../dev/with-isolated-env.mjs';
import { defaultFeatureFlags } from '../dev/e2e-servers.mjs';
import { entry, instance, options, status } from './common.mjs';
import { unifiedDemoEnv } from './unified-demo-env.mjs';
export async function app(o) {
  const s = status(o.layer);
  const ready = JSON.parse(readFileSync(join(instance(o.layer).directory, 'ready.json'), 'utf8'));
  if (o.port !== ready.port) throw new Error('LOCAL_APP_PORT_MUST_MATCH_AUTH_SITE_URL');
  const localIntegration = {
    NEXT_PUBLIC_SUPABASE_URL: s.API_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: s.ANON_KEY, SUPABASE_DB_URL: s.DB_URL,
    NEXT_PUBLIC_LOCAL_AUTH: '1', R2_BUCKET: 'trip-photos-local',
    ALLOWED_ORIGINS: `http://127.0.0.1:${o.port},http://localhost:${o.port}`,
    ...Object.fromEntries(Object.keys(defaultFeatureFlags).map(flag => [flag, o.layer !== 'b' ? '1' : '0'])),
    ...unifiedDemoEnv(o, s),
    ...(s.S3_PROTOCOL_ACCESS_KEY_ID && s.S3_PROTOCOL_ACCESS_KEY_SECRET ? {
      R2_ENDPOINT_OVERRIDE: s.API_URL + '/storage/v1/s3',
      R2_ACCESS_KEY_ID: s.S3_PROTOCOL_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY: s.S3_PROTOCOL_ACCESS_KEY_SECRET,
    } : {}),
  };
  console.log(`本機整合 App：http://127.0.0.1:${o.port}（合成帳號，真本機持久化）`);
  process.exitCode = await runIsolated(['npm', 'run', 'dev', '--', '--hostname', '127.0.0.1', '--port', String(o.port)], { watch: true, localIntegration });
}
entry({ url: import.meta.url, run: () => app(options()) });
