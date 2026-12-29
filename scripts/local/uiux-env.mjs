/** Persistent synthetic experience layer. Exact u identity; never reads dotenv. */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, rmSync, openSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { entry, instance, options, run, status, configFor, sql, root, toolEnv } from './common.mjs';
import { start } from './local-start.mjs';
import { runIsolated } from '../dev/with-isolated-env.mjs';
import { defaultFeatureFlags } from '../dev/e2e-servers.mjs';
import { seedUiux, installUiux, tripA, tripB } from './uiux-seed.mjs';
export const info = instance('u');
const pidfile = join(info.directory, 'app.pid.json');
export function disk() {
  const r = spawnSync('df', ['-B1', '--output=avail', '/mnt/d'], { encoding:'utf8' });
  const free = Number(r.stdout?.trim().split('\n').at(-1));
  if (r.status !== 0 || free < 50 * 1024 ** 3) throw new Error('LOCAL_UIUX_DISK_RESERVE');
  return +(free / 1024 ** 3).toFixed(2);
}
export function uiuxArgs(args = process.argv.slice(2)) {
  const [command, ...rest] = args;
  if (!['up','reset','app','restart','stop','status','teardown','serve'].includes(command)) throw new Error('LOCAL_UIUX_COMMAND');
  let today = '2035-01-10';
  if (rest.length) {
    if (command !== 'app' || rest.length !== 2 || rest[0] !== '--today') throw new Error('LOCAL_UIUX_ARGUMENTS');
    today = rest[1];
  }
  const date = new Date(`${today}T01:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== today) throw new Error('LOCAL_UIUX_TODAY');
  return {command,today};
}
export function scopedNames(names) {
  if (names.some(n => !/^supabase_[a-z0-9_]+_trip-record-local-u$/.test(n))) throw new Error('LOCAL_UIUX_TARGET');
  return names;
}
function identity() {
  if (readFileSync(join(info.directory,'supabase/config.toml'),'utf8') !== configFor('u',3300)) throw new Error('LOCAL_UIUX_IDENTITY');
}
function appPid() {
  if (!existsSync(pidfile)) return null;
  const p = JSON.parse(readFileSync(pidfile,'utf8'));
  if (!Number.isInteger(p.pid) || p.pid < 2) throw new Error('LOCAL_UIUX_PID');
  try {
    const args = readFileSync(`/proc/${p.pid}/cmdline`,'utf8').split('\0');
    if (!args.some(Boolean)) { rmSync(pidfile); return null; } // Reaped/zombie launcher.
    if (!args.includes(join(root,'scripts/local/uiux-env.mjs')) || !args.includes('serve')) throw new Error('LOCAL_UIUX_PID_IDENTITY');
    return p;
  } catch (e) { if (e.code === 'ENOENT') { rmSync(pidfile); return null; } throw e; }
}
async function stopApp() {
  const p = appPid();
  if (!p) return;
  process.kill(p.pid,'SIGTERM');
  for (let n=0;n<100;n++) { if (!existsSync(`/proc/${p.pid}`)) break; await new Promise(r=>setTimeout(r,100)); }
  if (appPid()) throw new Error('LOCAL_UIUX_APP_STOP_TIMEOUT');
}
async function serve() {
  identity();disk();const s=status('u');
  const {today}=JSON.parse(readFileSync(pidfile,'utf8'));
  const localIntegration = {
    NEXT_PUBLIC_SUPABASE_URL:s.API_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY:s.ANON_KEY,SUPABASE_DB_URL:s.DB_URL,
    NEXT_PUBLIC_LOCAL_AUTH:'1',NEXT_PUBLIC_LOCAL_UIUX_LAYER:'u',NEXT_PUBLIC_LOCAL_UIUX_TODAY:today,
    R2_BUCKET:'trip-photos-local',ALLOWED_ORIGINS:'http://127.0.0.1:3300,http://localhost:3300',
    ...Object.fromEntries(Object.keys(defaultFeatureFlags).map(k=>[k,'1'])),
    ...(s.S3_PROTOCOL_ACCESS_KEY_ID ? {R2_ENDPOINT_OVERRIDE:s.API_URL+'/storage/v1/s3',R2_ACCESS_KEY_ID:s.S3_PROTOCOL_ACCESS_KEY_ID,R2_SECRET_ACCESS_KEY:s.S3_PROTOCOL_ACCESS_KEY_SECRET}:{}),
  };
  try { process.exitCode=await runIsolated(['npm','run','dev','--','--hostname','0.0.0.0','--port','3300','--disable-source-maps'], {watch:true,localIntegration}); }
  finally { rmSync(pidfile,{force:true}); }
}
export async function uiuxEnv({command,today}) {
  options(['--layer','u','--port','3300']);
  if (command==='serve') return serve();
  if (command==='up') {
    disk();if (appPid()) identity();else await start({layer:'u',port:3300});const s=status('u');await installUiux(s);
    if (!existsSync(join(info.directory,'seed-complete.json'))) await seedUiux(s);
  } else {
    identity();
    if(command==='reset') {disk();const s=status('u');await installUiux(s);await seedUiux(s);}
    if(command==='restart')await stopApp();
    if(command==='app' || command==='restart') {
      disk();status('u');const running=appPid();
      if(running) {if(running.today!==today)throw new Error('LOCAL_UIUX_STOP_APP_TO_CHANGE_TODAY');}
      else {
        const fd=openSync(join(info.directory,'app.log'),'w',0o600);
        const child=spawn(process.execPath,[join(root,'scripts/local/uiux-env.mjs'),'serve'],{cwd:root,env:toolEnv(),stdio:['ignore',fd,fd],detached:true});
        writeFileSync(pidfile,JSON.stringify({pid:child.pid,today}),{mode:0o600});closeSync(fd);child.unref();
      }
      let ready=false;
      for(let n=0;n<150;n++) {if(!appPid())throw new Error('LOCAL_UIUX_APP_EXIT');try{const r=await fetch('http://127.0.0.1:3300/login');if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,1000));}
      if(!ready)throw new Error('LOCAL_UIUX_APP_TIMEOUT');
    }
    if(['stop','teardown'].includes(command)) {
      await stopApp();
      const names=scopedNames(run('docker',['ps','-a','--format','{{.Names}}']).trim().split('\n').filter(n=>n.endsWith('_'+info.id)));
      if(command==='stop') {if(names.length)run('docker',['stop',...names],{timeout:180000});}
      else {
        const volumes=scopedNames(run('docker',['volume','ls','--format','{{.Name}}']).trim().split('\n').filter(n=>n.endsWith('_'+info.id)));
        if(names.length)run('docker',['rm','-f',...names],{timeout:180000});
        if(volumes.length)run('docker',['volume','rm',...volumes]);
        if(run('docker',['network','ls','--format','{{.Name}}']).split('\n').includes(info.id))run('docker',['network','rm',info.id]);
        rmSync(info.directory,{recursive:true});console.log('PASS LOCAL_UIUX_TEARDOWN_U_ONLY');return;
      }
    }
  }
  const names=scopedNames(run('docker',['ps','--format','{{.Names}}']).trim().split('\n').filter(n=>n.endsWith('_'+info.id)));
  const p=appPid();
  const seed=names.includes('supabase_db_'+info.id) ? JSON.parse(sql(status('u').DB_URL, `select jsonb_build_object(
    'postgresMajor',current_setting('server_version_num')::int/10000,
    'importEnabled',(select enabled from app_import.state),
    'tripAShared',(select count(*) from app_mates.items where trip_id='${tripA}'),
    'tripAFlights',(select count(*) from flight_segments where trip_id='${tripA}'),
    'tripAStays',(select count(*) from lodging_stays where trip_id='${tripA}'),
    'tripBShared',(select count(*) from app_mates.items where trip_id='${tripB}'),
    'tripBParticipants',(select count(*) from trip_participants where trip_id='${tripB}'))`,{readonly:true})) : null;
  console.log(JSON.stringify({layer:'u',project:info.id,app:p?'http://localhost:3300':null,pid:p?.pid??null,today:p?.today??null,containers:names,seed,dFreeGiB:disk(),volume:'preserved'},null,2));
}
entry({url:import.meta.url,run:()=>uiuxEnv(uiuxArgs())});
