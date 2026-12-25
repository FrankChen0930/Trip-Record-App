import { existsSync, readFileSync, readlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { entry, instance, root } from './common.mjs';
import { stop } from './local-stop.mjs';
import { processStart } from './up.mjs';
export async function down(args=process.argv.slice(2)) {
  if(args.length) throw new Error('LOCAL_ARGUMENTS');
  const file=join(instance('c').directory,'app-process.json');
  if(existsSync(file)) {
    const record=JSON.parse(readFileSync(file,'utf8'));
    if(!Number.isSafeInteger(record.pid)||record.pid<=1||record.script!==join(root,'scripts/local/up.mjs')) throw new Error('LOCAL_APP_PROCESS_IDENTITY');
    let alive=true;
    try {
      const cwd=readlinkSync(`/proc/${record.pid}/cwd`);
      if(processStart(record.pid)!==record.start || !readFileSync(`/proc/${record.pid}/cmdline`,'utf8').split('\0').slice(1).some(arg=>arg && resolve(cwd,arg)===record.script)) throw new Error('LOCAL_APP_PROCESS_IDENTITY');
    } catch(error) {if(error.code==='ENOENT') alive=false;else throw error;}
    if(alive) {
      process.kill(record.pid,'SIGTERM');
      for(let n=0;n<200&&existsSync(file);n++) await new Promise(resolve=>setTimeout(resolve,50));
      if(existsSync(file)) throw new Error('LOCAL_APP_STOP_TIMEOUT');
    }
  }
  stop({layer:'c',reset:false});
}
entry({url:import.meta.url,run:()=>down()});
