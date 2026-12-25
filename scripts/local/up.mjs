import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { entry, instance, options, root, sql, status } from './common.mjs';
import { start } from './local-start.mjs';
import { seed } from './local-seed.mjs';
import { health } from './local-health.mjs';
import { app } from './local-app.mjs';

export function seedDecision(marker, tripCount) {
  if(marker==='complete') return false;
  if(marker || tripCount!==0) throw new Error('LOCAL_SEED_STATE_REQUIRES_EXPLICIT_RECOVERY');
  return true;
}
export const processStart = pid => readFileSync(`/proc/${pid}/stat`,'utf8').split(') ').at(-1).split(' ')[19];
export async function up(args=process.argv.slice(2)) {
  const o=options(args); if(args.includes('--layer')&&o.layer!=='c') throw new Error('LOCAL_UP_LAYER_C_ONLY');o.layer='c';
  await start(o); // Includes new-stack/resume preflight; never resets a volume.
  const s=status('c');
  const marker=sql(s.DB_URL,"select value from app_local.installation where key='seed';",{readonly:true}).trim();
  const count=Number(sql(s.DB_URL,'select count(*) from trips;',{readonly:true}).trim());
  if(seedDecision(marker,count)) await seed(o);
  await health(o);
  const file=join(instance('c').directory,'app-process.json');
  if(existsSync(file)) throw new Error('LOCAL_APP_PROCESS_FILE_EXISTS');
  const record={pid:process.pid,start:processStart(process.pid),script:join(root,'scripts/local/up.mjs')};
  writeFileSync(file,JSON.stringify(record),{flag:'wx',mode:0o600});
  try {await app(o);} finally {unlinkSync(file);}
}
entry({url:import.meta.url,run:()=>up()});
