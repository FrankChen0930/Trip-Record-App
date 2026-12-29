// Database tests on real PostgreSQL 17 (the Supabase image already used by the local stack).
// Disposable containers: loopback only, memory-backed, removed on exit. Never touches layer B/C.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { entry, run, root, toolEnv } from './common.mjs';
import {perfTarget} from './perf-sql.mjs';
const wait = ms => new Promise(r => setTimeout(r, ms));
export function summarizeFileResult(file, reviewed, { output, code }) {
  const applicable = ['import-adapter.test.mjs','feature-c01.test.mjs','feature-c08.test.mjs','oracle-read.test.mjs','reviewed-concurrency.test.mjs','import-read-perf.test.mjs'].includes(file);
  const mustProve = reviewed && applicable;
  const proofs = (output.match(/REVIEWED_SQL_PROVEN/g) ?? []).length;
  const count = key => Number(output.match(new RegExp(`^# ${key} (\\d+)`, 'm'))?.[1] ?? 0);
  const pass = count('pass');
  const skip = count('skipped');
  const markers = output.split(/\r?\n/).map(line=>line.replace(/^(?:# )+/, '')).filter(line=>/^(PG17_UNIFIED_TWO_BACKENDS_ONE_VERSION_CONFLICT|PG17_UNIFIED_LINKED_TWO_BACKENDS_ONE_VERSION_CONFLICT|PG17_MATES_TWO_BACKENDS_ONE_VERSION_CONFLICT|PG17_MATES_SUSPENSION_THEN_ACCEPT_REFUSED|PG17_MATES_AI_PROPOSALS_ONE_VERSION_CONFLICT|PG17_MATES_REMOTE_ONE_VERSION_CONFLICT|PG17_AI_CREATE_TWO_BACKENDS_ONE_EXECUTION|PG17_TWO_BACKENDS_BLOCKED_LAST_SLOT_AND_EXACT_REPLAY|RESTORE_SNAPSHOT_DIFFER keys=(?:catalog\.(?:columns|constraints|policies|acl|routines|extensions|publication)|table_rows:\d+|sequences:\d+)(?:,(?:catalog\.(?:columns|constraints|policies|acl|routines|extensions|publication)|table_rows:\d+|sequences:\d+))*)$/.test(line));
  const requireCreateProof=/^ai-create.*\.test\.mjs$/.test(file);
  const requireUnifiedProof=file==='unified-ai.test.mjs';
  const requireMatesProof=file==='travel-mates.test.mjs';
  const fail = count('fail') || (requireUnifiedProof && (skip>0 || !['PG17_UNIFIED_TWO_BACKENDS_ONE_VERSION_CONFLICT','PG17_UNIFIED_LINKED_TWO_BACKENDS_ONE_VERSION_CONFLICT'].every(m=>markers.includes(m)))?1:0) || ((requireMatesProof && (skip>0 || !['PG17_MATES_TWO_BACKENDS_ONE_VERSION_CONFLICT','PG17_MATES_SUSPENSION_THEN_ACCEPT_REFUSED','PG17_MATES_AI_PROPOSALS_ONE_VERSION_CONFLICT','PG17_MATES_REMOTE_ONE_VERSION_CONFLICT'].every(m=>markers.includes(m)))) ? 1 : 0) || ((requireCreateProof && (skip>0 || !markers.includes('PG17_AI_CREATE_TWO_BACKENDS_ONE_EXECUTION'))) || code !== 0 || pass === 0 || (mustProve && proofs === 0) ? 1 : 0);
  const coverage = mustProve ? (file === 'import-read-perf.test.mjs' ? 'original_apply_rollback_mixed' : 'reviewed_group') : 'not_applicable_or_original_by_design';
  return { pass, fail, skip, markers, proofs, coverage };
}
export async function main(only = process.argv.slice(2)) {
  // Explicit opt-in: use scratch databases on the guarded disposable p server.
  // No extra container, volume, or changes to another layer.
  if (only.includes('--layer')) {
    const i=only.indexOf('--layer');
    if(only[i+1]!=='p')throw new Error('LOCAL_PGTEST_P_ONLY');
    only=[...only.slice(0,i),...only.slice(i+2)];
    if(!only.length || only.some(n=>!['summary-zero','shared-bookings','mates-tidy-fix','unified-ai','travel-mates'].includes(n)))throw new Error('LOCAL_PGTEST_P_SUITE');
    const s=perfTarget();const totals={pass:0,fail:0,skip:0};
    for(const name of only){
      const result=await new Promise(resolve=>{
        const child=spawn(process.execPath,['--experimental-strip-types','--test','--test-isolation=none','--test-reporter=tap',`tests/db/${name}.test.mjs`],{cwd:root,env:{...toolEnv(),DB_TEST_URL:s.DB_URL,DB_TEST_DISPOSABLE:'1',DB_TEST_CONTAINER:'supabase_db_trip-record-local-p',DB_TEST_TRAVEL_MATES:only.includes('travel-mates')?'1':''}});
        let output='';
        const collect=d=>{output+=d;if(output.length>1024*1024)child.kill();};
        child.stdout.on('data',collect);child.stderr.on('data',collect);
        child.on('error',()=>resolve({output,code:1}));child.on('close',code=>resolve({output,code}));
      });
      const {pass,fail,skip,markers}=summarizeFileResult(name+'.test.mjs',false,result);
      totals.pass+=pass;totals.fail+=fail;totals.skip+=skip;
      console.log(`${fail?'FAIL':'PASS'} ${name}.test.mjs pass=${pass} fail=${fail} skip=${skip}`);
      for(const marker of markers)console.log(marker);
      if(fail)console.log(result.output.slice(-12000));
    }
    console.log(`${totals.fail?'FAIL':'PASS'} REAL_POSTGRES_17_DISPOSABLE_P pass=${totals.pass} fail=${totals.fail} skip=${totals.skip}`);
    if(totals.fail)process.exitCode=1;return;
  }
  const reviewed = only.includes('--with-reviewed-sql');
  only = only.filter(arg => arg !== '--with-reviewed-sql');
  const image = run('docker', ['images', '--format', '{{.Repository}}:{{.Tag}}']).split('\n').find(i => /supabase\/postgres:17\./.test(i));
  if (!image) throw new Error('LOCAL_POSTGRES_IMAGE_MISSING');
  let files = readdirSync(join(root, 'tests/db')).filter(f => f.endsWith('.test.mjs') && f !== 'local-upgrade.test.mjs');
  if (only.length) files = files.filter(f => only.some(o => o==='travel-mates'?f==='travel-mates.test.mjs':o==='ai-create'?/^ai-create.*\.test\.mjs$/.test(f):f.includes(o)));
  if (!files.length) throw new Error('LOCAL_PGTEST_NO_FILES');
  const queue = [...files], totals = { pass: 0, fail: 0, skip: 0 }, names = [], password = randomBytes(18).toString('hex');
  // Roles are server-wide, so each worker gets its own server and runs its files one at a time.
  // Workers 1–3 use 55661–55663: within the disposable guard, clear of layer p (55620–55629).
  const worker = async n => {
    const name = `trip-record-pgtest-${process.pid}-${n}`, port = 55660 + n;
    names.push(name);
    run('docker', ['run', '-d', '--rm', '--name', name, '--label', 'trip-record=pgtest', '--memory', '1g', '--tmpfs', '/var/lib/postgresql/data:size=900m', '-e', 'POSTGRES_PASSWORD', '-p', `127.0.0.1:${port}:5432`, image], { env: { ...process.env, POSTGRES_PASSWORD: password } });
    const { default: pg } = await import('pg');
    const url = `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
    for (let ok = 0, i = 0; ok < 3; i++) {
      if (i > 90) throw new Error('LOCAL_PGTEST_START');
      const c = new pg.Client({ connectionString: url }); c.on('error', () => {});
      try { await c.connect(); await c.query('select 1'); ok++; } catch { ok = 0; } finally { await c.end().catch(() => {}); }
      await wait(500);
    }
    for (let file; (file = queue.shift());) {
      const result = await new Promise(resolve => {
        const child = spawn(process.execPath, ['--experimental-strip-types', '--test', '--test-isolation=none', '--test-reporter=tap', join('tests/db', file)], { cwd: root, env: { ...process.env, DB_TEST_URL: url, DB_TEST_CONTAINER: name, DB_TEST_DISPOSABLE: '1', DB_TEST_TRAVEL_MATES: only.includes('travel-mates') ? '1' : '', DB_TEST_REVIEWED_SQL: reviewed ? '1' : '' } });
        let text = '', overflow = false;
        const collect = d => { if (text.length + d.length > 1024 * 1024) { overflow = true; child.kill(); } else text += d; };
        child.stdout.on('data', collect); child.stderr.on('data', collect);
        child.on('error', () => resolve({ output: text, code: 1 }));
        child.on('close', code => resolve({ output: text, code: overflow ? 1 : code }));
      });
      const { output } = result;
      const { pass, fail, skip, markers, proofs, coverage } = summarizeFileResult(file, reviewed, result);
      totals.pass += pass; totals.fail += fail; totals.skip += skip;
      console.log(`${fail ? 'FAIL' : 'PASS'} ${file} pass=${pass} fail=${fail} skip=${skip} reviewed_proofs=${proofs} coverage=${coverage}`);
      for (const marker of markers) console.log(marker);
      const lines = output.split('\n');
      if(fail && file==='unified-ai.test.mjs') for(let i=0;i<lines.length;i++) if(/^not ok /.test(lines[i])) console.log(lines.slice(i,i+40).join('\n').slice(0,2400));
      lines.forEach((l, i) => { if (/^\s*not ok /.test(l)) console.log('  ' + l.trim().slice(0, 160) + ' | ' + (lines.slice(i, i + 25).find(x => /^\s*error: /.test(x)) ?? '').trim().slice(0, 200)); });
    }
  };
  // Keep a single disposable server alive at a time on memory-limited local hosts.
  try { await worker(1); }
  finally { for (const name of names) try { run('docker', ['stop', '-t', '1', name]); } catch { /* already gone */ } }
  console.log(`${totals.fail ? 'FAIL' : 'PASS'} REAL_POSTGRES_17 pass=${totals.pass} fail=${totals.fail} skip=${totals.skip}`);
  if (totals.fail) process.exitCode = 1;
}
entry({ url: import.meta.url, run: () => main() });
