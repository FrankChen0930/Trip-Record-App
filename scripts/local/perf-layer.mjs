/** Disposable p lifecycle. Uses the C schema plan, never C seed/trial accounts. */
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { entry, cli, instance, run, configFor, assertSafeDirectory } from './common.mjs';
import { start } from './local-start.mjs';
import { app } from './local-app.mjs';
import { buildProduction, startProduction, verifiedProduction } from './perf-production.mjs';
import { perfArgs, perfTarget } from './perf-sql.mjs';
export function teardownPlan(names, volumes) {
  const suffix = '_trip-record-local-p';
  if (!names.every(n=>/^supabase_[a-z0-9_]+_trip-record-local-p$/.test(n)) || !volumes.every(n=>/^supabase_[a-z0-9_]+_trip-record-local-p$/.test(n))) throw new Error('LOCAL_PERF_TEARDOWN_TARGET');
  return { containers:names.filter(n=>n.endsWith(suffix)),volumes:volumes.filter(n=>n.endsWith(suffix)) };
}
export async function perfLayer(o) {
  if (o.layer !== 'p' || o.port !== 3200) throw new Error('LOCAL_PERF_LAYER_P_ONLY');
  if (o.command === 'build-prod') return buildProduction();
  if (o.command === 'app-prod') return startProduction();
  if (o.command === 'verify-prod') { verifiedProduction(); console.log('PASS LOCAL_PERF_PRODUCTION_VERIFIED'); return; }
  if (o.command === 'up') { await start(o); perfTarget(); console.log('PASS LOCAL_PERF_READY seed=separate'); return; }
  if (o.command === 'app') { perfTarget(); await app(o); return; }
  if (o.command !== 'teardown') throw new Error('LOCAL_PERF_COMMAND');
  assertSafeDirectory(instance('p').directory);
  if (readFileSync(join(instance('p').directory,'supabase/config.toml'),'utf8') !== configFor('p',3200)) throw new Error('LOCAL_PERF_IDENTITY');
  const names=run('docker',['ps','-a','--format','{{.Names}}']).trim().split('\n').filter(n=>n.endsWith('_trip-record-local-p'));
  const volumes=run('docker',['volume','ls','--format','{{.Name}}']).trim().split('\n').filter(n=>n.endsWith('_trip-record-local-p'));
  const plan=teardownPlan(names,volumes);
  // CLI stop is scoped by exact generated project ID; never invoke global prune.
  run(cli,['stop','--workdir',instance('p').directory,'--no-backup'],{timeout:180000});
  for (const name of plan.containers) {
    const left=run('docker',['ps','-a','--format','{{.Names}}']).trim().split('\n');
    if(left.includes(name)) run('docker',['rm','-f',name]);
  }
  for (const volume of plan.volumes) {
    const left=run('docker',['volume','ls','--format','{{.Name}}']).trim().split('\n');
    if(left.includes(volume)) run('docker',['volume','rm',volume]);
  }
  if (run('docker',['network','ls','--format','{{.Name}}']).trim().split('\n').includes(instance('p').id)) run('docker',['network','rm',instance('p').id]);
  rmSync(instance('p').directory,{recursive:true});
  console.log('PASS LOCAL_PERF_TEARDOWN_P_ONLY');
}
entry({url:import.meta.url,run:()=>perfLayer(perfArgs(undefined,['up','app','build-prod','app-prod','verify-prod','teardown']))});
