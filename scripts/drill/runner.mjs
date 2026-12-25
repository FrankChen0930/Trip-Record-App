import { operatorOptions } from '../backup/operator-options.mjs';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, mkdir, mkdtemp, rm, writeFile, lstat } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { checkDumpChecksum } from '../backup/dump-inspect.mjs';
import { inspectAndDrain } from './stream.mjs';
import { waitForPostgres, diagnosticSummary, sanitizeDiagnosticText } from './readiness.mjs';
import { buildReport, errorClassifier, markdown, sanitize } from './report.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const composeFile=join(root,'docker/drill/compose.yaml');
const project='trip-record-drill';
let includeCatalog=false;
let image='postgres:17.6', container='', owned=false, keep=false, scratch='', timer, finalizing=false;
const active=new Set();
function child(command,args,extra={}) {
  const p=spawn(command,args,{stdio:['pipe','pipe','pipe'],...extra});
  active.add(p);
  p.stdin?.on('error',()=>{}); // EPIPE is reflected in pipeline/exit statuses.
  p.done=new Promise(resolveDone=>{
    p.on('error',()=>resolveDone(127));
    p.on('close',code=>{active.delete(p);resolveDone(code ?? 128);});
  });
  return p;
}
async function run(command,args,{input='',limit=16*1024*1024,timeoutMs=0,mergeStderr=false}={}) {
  const p=child(command,args); let output='',manifestMissing=false;
  const timeout=timeoutMs ? setTimeout(()=>p.kill('SIGKILL'),timeoutMs) : null;
  p.stdout.on('data',b=>{output+=b.toString();if(output.length>limit) p.kill();});
  p.stderr.on('data',b=>{if(mergeStderr) {output+=b.toString();if(output.length>limit)p.kill();} if(/manifest unknown|manifest.*not found/.test(b.toString())) manifestMissing=true;});
  p.stdin.end(input);
  const status=await p.done;
  clearTimeout(timeout);
  if(output.length>limit) throw new Error('output_limit');
  return {status,output,manifestMissing};
}
const docker=(...args)=>run('sudo',['-n','docker',...args]);
const readinessDocker=(args,timeoutMs=5000)=>run('sudo',['-n','docker',...args],{timeoutMs});
const compose=(...args)=>docker('compose','--env-file',join(scratch,'compose-vars'),'-f',composeFile,'-p',project,...args);
function must(result,label) {if(result.status!==0) throw new Error(label);return result.output.trim();}
async function disk(estimated=true) {
  const r=await run('df',['-Pk','/mnt/d']);
  const lines=must(r,'disk_check').split('\n');
  const fields=lines.at(-1).trim().split(/\s+/);
  const free=Number(fields[3]);
  if(!Number.isSafeInteger(free) || fields.at(-1)!=='/mnt/d') throw new Error('d_mount_required');
  const need=(50*1024*1024)+(estimated ? 4*1024*1024+450*1024 : 0);
  if(free<need) throw new Error('d_reserve');
  return {d_free_kib:free,d_required_kib:need};
}
const pgArgs=(db,tool='psql',args=[])=>['-n','docker','exec','-i',container,tool,'-U','postgres',...(tool==='psql'?['-X','-qAt','-v','ON_ERROR_STOP=1','-d',db]:[]),...args];
async function sql(db,input) {return must(await run('sudo',pgArgs(db),{input}),'aggregate_query');}
async function metrics(db) {return JSON.parse(await sql(db,(includeCatalog ? "SET drill.include_schema_catalog = 'on';\n" : '')+await readFile(join(root,'scripts/drill/verify.sql'),'utf8')));}
function gpg(secret,args) {
  const p=child('gpg',['--batch','--no-symkey-cache','--no-tty','--pinentry-mode','loopback','--passphrase-fd','3','--homedir',join(scratch,'gpg'),...args],{stdio:['pipe','pipe','pipe','pipe']});
  p.stdio[3].on('error',()=>{});p.stdio[3].end(secret+'\n');p.stderr.resume();return p;
}
async function decryptTo(file,secret,target,stages=[]) {
  const dec=gpg(secret,['--decrypt',file]); dec.stdin.end();
  const parts=[dec,...stages,target];
  const streams=[];
  for(let i=0;i<parts.length-1;i++) streams.push(pipeline(parts[i].stdout,parts[i+1].stdin));
  const results=await Promise.allSettled(streams);
  const statuses=await Promise.all(parts.map(p=>p.done));
  return {decrypt:statuses[0],restore:statuses.at(-1),stages_ok:statuses.every(s=>s===0),pipes_ok:results.every(r=>r.status==='fulfilled')};
}
async function toc(file,secret) {
  const p=child('sudo',pgArgs('', 'pg_restore',['--list']));p.stderr.resume();
  let output='';p.stdout.on('data',b=>{output+=b.toString();if(output.length>32*1024*1024)p.kill();});
  const dec=gpg(secret,['--decrypt',file]);dec.stdin.end();
  await inspectAndDrain(dec.stdout,p.stdin);
  const statuses=await Promise.all([dec.done,p.done]);
  if(statuses.some(s=>s!==0) || output.length>32*1024*1024) throw new Error('archive_inspection');
  return {creates_public:/^\d+; \d+ \d+ SCHEMA - public /m.test(output),
    extensions:[...output.matchAll(/^\d+; \d+ \d+ EXTENSION - ([a-z0-9_-]+) /gm)].map(m=>m[1].replaceAll('-','_'))};
}
async function authStubs(file,secret,db) {
  const archive=child('sudo',pgArgs('','pg_restore',['--file=-']));archive.stderr.resume();
  const parser=child(process.execPath,[join(root,'scripts/backup/drill-report.mjs'),'auth-stubs']);parser.stderr.resume();
  const target=child('sudo',pgArgs(db));target.stdout.resume();target.stderr.resume();
  const status=await decryptTo(file,secret,target,[archive,parser]);
  if(!status.stages_ok || !status.pipes_ok) throw new Error('auth_dependency_stubs');
}
async function createDB(db) {
  await sql('postgres',`CREATE DATABASE ${db};`);
  await sql(db,await readFile(join(root,'scripts/drill/prerequisites.sql'),'utf8'));
}
async function restore(file,secret,mode,archive,baseline,source) {
  const db='drill_'+mode;
  await createDB(db);
  await authStubs(file,secret,db);
  if(archive.creates_public) await sql(db,'DROP SCHEMA public;');
  const p=child('sudo',pgArgs('','pg_restore',['--verbose','--dbname='+db,...(mode==='compatibility'?['--no-owner','--no-acl']:[])]));
  p.stdout.resume();
  const classifier=errorClassifier();p.stderr.on('data',b=>classifier.feed(b));
  const transport=await decryptTo(file,secret,p);
  const errors=classifier.finish();
  // Exit 1 from pg_restore is expected for a partial restore; still verify its results.
  let measured;
  try {measured=await metrics(db);} catch {
    return sanitize({mode,errors,transport,verification_failed:true,failure:'aggregate_query',verdicts:{data_restore:'fail',schema_objects:'fail',permissions_acl:mode==='faithful'?'fail':'not_verified',external_dependencies:'not_verified',app_usability:'not_verified'}});
  }
  const report=buildReport(mode,measured,errors,transport,baseline,source);
  report.archive_extensions=sanitize(archive.extensions);
  report.archive_extensions_missing=sanitize(archive.extensions.filter(e=>!measured.extensions.includes(e)));
  if(report.archive_extensions_missing.length) report.verdicts.external_dependencies='fail';
  return report;
}
async function start() {
  const existing=must(await docker('ps','-aq','--filter','label=com.docker.compose.project='+project),'project_check');
  if(existing) throw new Error('existing_project_teardown_first');
  if((await docker('image','inspect',image)).status!==0) {
    console.log('INFO | pulling postgres:17.6 (~450 MiB)');
    const pull=await docker('pull',image);
    if(pull.status!==0) {
      if(!pull.manifestMissing) throw new Error('image_pull');
      image='postgres:17'; console.log('INFO | exact tag unavailable; fallback postgres:17');
      must(await docker('pull',image),'fallback_image_pull');
    }
  }
  delete process.env.DRILL_IMAGE;
  await writeFile(join(scratch,'compose-vars'),'DRILL_IMAGE='+image+'\n',{mode:0o600,flag:'wx'});
  owned=true;must(await compose('up','-d','pg'),'container_start');
  container=must(await compose('ps','-a','-q','pg'),'container_id');
  if(!/^[a-f0-9]{12,64}$/.test(container)) throw new Error('container_id');
  const readiness=await waitForPostgres({docker:readinessDocker,container});
  if(readiness.category!=='READY') {
    await diagnose(readiness);
    throw new Error('postgres_readiness');
  }
}
async function diagnose(readiness={}) {
  // Collect before cleanup; Docker inspect output stays in memory and is projected.
  let summary;
  try {
    const inspected=await readinessDocker(['inspect',container]);
    if(inspected.status!==0) throw new Error('inspect_failed');
    const info=JSON.parse(inspected.output)[0];
    let logs={status:1,output:''};
    try {logs=await run('sudo',['-n','docker','logs','--tail','60',container],{mergeStderr:true,timeoutMs:5000,limit:1024*1024});} catch { /* Keep state even when logs exceed the bound. */ }
    summary=diagnosticSummary(info,logs.output,readiness);
    summary.logs_available=logs.status===0;
  } catch {
    summary={category:readiness.category ?? 'EXEC_FAILED',diagnostic_collection_failed:true};
  }
  // Apply the text filter to every projected string as well as logs.
  summary=JSON.parse(JSON.stringify(summary,(_key,value)=>typeof value==='string'?sanitizeDiagnosticText(value):value));
  console.log('DIAGNOSTIC | '+JSON.stringify({...summary,logs:undefined}));
  try {
    const destination=join(homedir(),'trip-record-backups','restore-drill');
    await mkdir(destination,{recursive:true,mode:0o700});
    const stat=await lstat(destination);
    if(!stat.isDirectory() || stat.isSymbolicLink())throw new Error('diagnostic_directory');
    const name='diagnostics-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomBytes(4).toString('hex')+'.json';
    await writeFile(join(destination,name),JSON.stringify(summary,null,2)+'\n',{mode:0o600,flag:'wx'});
    console.log('Diagnostic: '+join(destination,name));
  } catch {console.log('FAIL | diagnostic_write; teardown will continue');}
}
async function cleanup() {
  if(finalizing)return;
  finalizing=true;
  clearInterval(timer);
  for(const p of active)p.kill();
  if(owned && !keep) {
    const r=await compose('down','-v','--remove-orphans');
    if(r.status) {console.log('FAIL | teardown; sudo authentication may have expired');process.exitCode=1;}
    else console.log('PASS | project teardown');
  }
  if(owned && keep) console.log(`KEEP | bash '${join(root,'scripts/drill/drill.sh')}' teardown`);
  if(scratch) {
    await run('gpgconf',['--homedir',join(scratch,'gpg'),'--kill','gpg-agent']);
    await rm(scratch,{recursive:true,force:true});
  }
}
async function main() {
  operatorOptions('runner',process.argv.slice(2));
  const [action,...args]=process.argv.slice(2);
  if(action==='disk') {console.log('PASS | '+JSON.stringify(await disk()));return;}
  if(action==='diagnose') {
    if(args.length)throw new Error('usage');
    container=must(await docker('ps','-aq','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=pg'),'project_check');
    if(!/^[a-f0-9]{12,64}$/.test(container))throw new Error('existing_container_required');
    await diagnose();return;
  }
  if(!['synthetic','real'].includes(action)) throw new Error('usage');
  keep=args.includes('--keep');
  includeCatalog=args.includes('--schema-catalog');
  const positional=args.filter(a=>!['--keep','--schema-catalog'].includes(a));
  if((action==='synthetic' && positional.length) || (action==='real' && positional.length!==1)) throw new Error('usage');
  if(process.getuid?.()===0) throw new Error('run_as_normal_owner');
  const capacity=await disk();
  scratch=await mkdtemp(join(tmpdir(),'trip-record-drill-'));
  await mkdir(join(scratch,'gpg'),{mode:0o700});
  let file,secret,source,baseline;
  if(action==='real') {
    file=resolve(positional[0]);
    if(!file.endsWith('/public.dump.gpg')) throw new Error('expected_public_dump_gpg');
    await checkDumpChecksum(dirname(file)); console.log('PASS | encrypted SHA256');
    // Bash reads the controlling TTY with echo off; secret travels only in private pipes.
    const prompt=await run('bash',['-c','IFS= read -r -s -p "Backup passphrase: " secret </dev/tty; result=$?; printf "\\n" >/dev/tty; [ "$result" = 0 ] || exit 1; printf "%s" "$secret"']);
    if(prompt.status!==0)throw new Error('passphrase_tty');
    secret=prompt.output;
    if(!secret) throw new Error('empty_passphrase');
  } else secret=randomBytes(32).toString('hex');
  await start();
  let watching=false;
  timer=setInterval(async()=>{
    if(watching)return;watching=true;
    try {await disk(false);} catch {
      if(finalizing)return;
      console.log('FAIL | d_reserve_watchdog'); keep=false;
      for(const p of active)p.kill();
      // Stop server work too: killing the docker client alone does not stop pg_restore.
      await compose('stop','-t','2');
      process.exitCode=1;
    } finally {watching=false;}
  },2000);
  if(action==='synthetic') {
    await createDB('drill_source');
    await sql('drill_source',await readFile(join(root,'supabase/migrations/20261224000000_baseline_inferred.sql'),'utf8'));
    await sql('drill_source',await readFile(join(root,'supabase/seed.sql'),'utf8'));
    source=await metrics('drill_source');
    baseline=Object.fromEntries(source.tables.map(t=>[t.name,t.rows]));
    file=join(scratch,'public.dump.gpg');
    const dump=child('sudo',pgArgs('','pg_dump',['-Fc','-n','public','drill_source']));dump.stdin.end();dump.stderr.resume();
    const enc=gpg(secret,['--symmetric','--cipher-algo','AES256','--output',file]);enc.stdout.resume();
    await pipeline(dump.stdout,enc.stdin);
    if(await dump.done || await enc.done)throw new Error('synthetic_encryption');
  }
  const server_version_num=Number(await sql('postgres',"SELECT current_setting('server_version_num')::integer;"));
  const archive=await toc(file,secret);
  const modes=[];
  // A failed query in one mode must not suppress the other restore attempt.
  for(const mode of ['faithful','compatibility']) {
    try {modes.push(await restore(file,secret,mode,archive,baseline,source));}
    catch(e) {modes.push(sanitize({mode,verification_failed:true,failure:identifierError(e),verdicts:{data_restore:'fail',schema_objects:'fail',permissions_acl:'not_verified',external_dependencies:'not_verified',app_usability:'not_verified'}}));}
  }
  await disk(false);
  const report=sanitize({version:1,synthetic:action==='synthetic',image:image.replace(':','.'),capacity,modes,
    server_version_num,docker_runtime_validated:true,app_usability:'not_verified'});
  const destination=join(homedir(),'trip-record-backups','restore-drill');
  await mkdir(destination,{recursive:true,mode:0o700});
  const stat=await lstat(destination);if(!stat.isDirectory() || stat.isSymbolicLink())throw new Error('report_directory');
  const dir=await mkdtemp(join(destination,new Date().toISOString().replace(/[:.]/g,'-')+'-'));
  await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
  await writeFile(join(dir,'report.md'),markdown(report),{mode:0o600,flag:'wx'});
  console.log(JSON.stringify(report,null,2));
  console.log('Reports: '+dir);
  const passed=modes.every(m=>Object.entries(m.verdicts).filter(([k])=>k!=='app_usability' && k!=='external_dependencies' && !(m.mode==='compatibility' && k==='permissions_acl')).every(([,v])=>v==='pass')) && modes.every(m=>m.verdicts.external_dependencies!=='fail');
  console.log((passed?'PASS':'FAIL')+' | restore aggregates; APP_USABILITY = NOT VERIFIED');
  if(!passed)process.exitCode=2;
}
function identifierError(e) {return /^[a-z_][a-z0-9_]*$/.test(e?.message ?? '')?e.message:'operation_failed';}
for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{
  keep=false;for(const p of active)p.kill();
  void cleanup().finally(()=>process.exit(130));
});
try {await main();} catch(e) {keep=false;console.log('FAIL | '+identifierError(e));process.exitCode=1;}
finally {await cleanup();}
