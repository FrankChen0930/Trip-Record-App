import { resolve, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { runIsolated, isolatedEnv } from '../dev/with-isolated-env.mjs';
import { defaultFeatureFlags } from '../dev/e2e-servers.mjs';
import { entry, run, status, instance, root } from './common.mjs';

export function assertRc8Identity(head, tag, dirty) {
  if(!/^[0-9a-f]{40}$/.test(head) || head!==tag) throw new Error('LOCAL_RC8_TAG_MISMATCH');
  if(dirty) throw new Error('LOCAL_RC8_DIRTY');
}
export function verifyRc8(source) {
  const git = args => run('git', ['-C',source,...args], {env:{...isolatedEnv(process.env),GIT_OPTIONAL_LOCKS:'0'}}).trim();
  assertRc8Identity(git(['rev-parse','HEAD']),git(['rev-parse','refs/tags/hotfix-1.0-rc8^{commit}']),git(['status','--porcelain','--untracked-files=all']));
}
export async function rc8App(args=process.argv.slice(2)) {
  if(args.length && (args.length!==2 || args[0]!=='--source')) throw new Error('LOCAL_ARGUMENTS');
  const source=resolve(args[1]??join(root,'../my-trip-app-wt-rc8'));
  verifyRc8(source);
  const s=status('b'), ready=JSON.parse(readFileSync(join(instance('b').directory,'ready.json'),'utf8'));
  if(ready.port!==3000) throw new Error('LOCAL_RC8_PORT_3000_REQUIRED');
  console.log('LOCAL_RC8_PASSWORD_SESSION_HELPER_IS_NOT_GOOGLE_OAUTH');
  console.log('LOCAL_RC8_MEDIA_BLOCKED_FIXED_CLOUDFLARE_ENDPOINT');
  // runIsolated copies allowlisted source into /tmp and discards inherited integration
  // secrets. The original RC8 tree is never built, patched or watched for writes.
  process.exitCode=await runIsolated(['npm','run','dev','--','--hostname','127.0.0.1','--port','3000'],{
    root:source,watch:false,localIntegration:{NEXT_PUBLIC_SUPABASE_URL:s.API_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY:s.ANON_KEY,SUPABASE_DB_URL:s.DB_URL,
      ...Object.fromEntries(Object.keys(defaultFeatureFlags).map(key=>[key,'0']))},
  });
  verifyRc8(source);
}
entry({url:import.meta.url,run:()=>rc8App()});
