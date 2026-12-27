/** Disposable p only. Rehearses transactional SQL changes without discarding synthetic data. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sql, instance } from '../local/common.mjs';
import { perfArgs, perfTarget, perfSql, functionSnapshot } from '../local/perf-sql.mjs';
import { perfEntry } from '../local/perf-results.mjs';
import { claims, literal as q } from '../local/verify-support.mjs';
export function canonical(value) {
 if(Array.isArray(value)) return value.map(canonical); // Preserve semantic array order.
 if(value && typeof value==='object') return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
 return value;
}
export function digest(value) {return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');}
export function tableDigest(rows) {
 return digest(rows.map(canonical).sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0));
}
export function summarizeFunctions(rows) {
 return rows.map(({definition,...metadata})=>({...metadata,definitionSha256:digest(definition),definitionMd5:createHash('md5').update(definition).digest('hex')})).sort((a,b)=>a.signature.localeCompare(b.signature));
}
export function assertPreserved(before,after) {
 assert.equal(after.data,before.data,'LOCAL_REHEARSE_DATA_DRIFT');
 assert.equal(after.receipts,before.receipts,'LOCAL_REHEARSE_RECEIPT_DRIFT');
 assert.deepEqual(after.receiptChecks,before.receiptChecks,'LOCAL_REHEARSE_UNDO_VISIBILITY_DRIFT');
 const permissions=rows=>rows.map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>!['definitionSha256','definitionMd5'].includes(key))));
 assert.deepEqual(permissions(after.functions),permissions(before.functions),'LOCAL_REHEARSE_PRIVILEGE_DRIFT');
 for(const f of before.functions.filter(f=>f.signature!=='app_import_read(uuid)')) assert.deepEqual(after.functions.find(a=>a.signature===f.signature),f,'LOCAL_REHEARSE_HELPER_DRIFT');
}
const readJSON=(s,text)=>JSON.parse(sql(s.DB_URL,text,{readonly:true}));
function dataDigests(s) {
 // p must contain only synthetic Auth users; no mixed trial/real database is accepted.
 assert.equal(sql(s.DB_URL,"select count(*) from auth.users where raw_user_meta_data->>'synthetic' is distinct from 'true';",{readonly:true}).trim(),'0','LOCAL_REHEARSE_SYNTHETIC_ONLY');
 const tables=readJSON(s,`select jsonb_agg(jsonb_build_object('schema',schemaname,'name',tablename) order by schemaname,tablename)
  from pg_tables where schemaname in ('public','app_import') or (schemaname='auth' and tablename in ('users','identities'));`);
 const hashes=[];
 for(const t of tables) {
  assert.match(t.schema,/^[a-z_]+$/);assert.match(t.name,/^[a-z_][a-z_0-9]*$/);
  const hash=sql(s.DB_URL,`select md5(coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]')::text) from "${t.schema}"."${t.name}" t;`,{readonly:true}).trim();
  hashes.push({...t,hash});
 }
 const receiptTables=new Set(['batches','changes','import_batches','import_batch_items','import_sources']);
 return {data:tableDigest(hashes),receipts:tableDigest(hashes.filter(t=>receiptTables.has(t.name)))};
}
function receiptChecks(s) {
 const batches=readJSON(s,"select coalesce(jsonb_agg(jsonb_build_object('id',id,'actor',actor,'trip',trip,'receipt',receipt) order by id),'[]') from app_import.batches;");
 assert.ok(batches.length>0,'LOCAL_REHEARSE_EXISTING_RECEIPTS_REQUIRED');
 const checks=[];
 for(const b of batches) {
  const synthetic=sql(s.DB_URL,`select raw_user_meta_data->>'synthetic' from auth.users where id=${q(b.actor)};`,{readonly:true}).trim();
  assert.equal(synthetic,'true','LOCAL_REHEARSE_SYNTHETIC_ACTOR');
  // Execute the real undo protections under this receipt's actor, then roll back.
  // Session admin defaults are never used as the authenticated timeout.
  const output=sql(s.DB_URL,`begin; set local statement_timeout='8s'; ${claims({user:b.actor})}
   select jsonb_build_object('visible',app_import_history(${q(b.trip)}) @> jsonb_build_array(${q(JSON.stringify(b.receipt))}::jsonb),
    'undo',app_import_undo(${q(b.trip)},${q(b.id)})); rollback;`);
  const result=JSON.parse(output.trim().split('\n').findLast(line=>line.startsWith('{')&&line.includes('"visible"'))??'null');
  assert.equal(result?.visible,true,'LOCAL_REHEARSE_RECEIPT_HIDDEN');
  checks.push({batch:b.id,visible:true,undo:digest(result.undo),undoable:result.undo.undoableIds.length});
 }
 assert.ok(checks.some(c=>c.undoable>0),'LOCAL_REHEARSE_UNDOABLE_RECEIPT_REQUIRED');
 return checks;
}
function capture(s) {
 const before=dataDigests(s),checks=receiptChecks(s);
 assert.deepEqual(dataDigests(s),before,'LOCAL_REHEARSE_DRY_UNDO_CHANGED_DATA');
 return {...before,receiptChecks:checks,functions:summarizeFunctions(functionSnapshot(s)),
  prosrcMd5:sql(s.DB_URL,"select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure;",{readonly:true}).trim()};
}
export function rehearse(o) {
 if(o.layer!=='p') throw new Error('LOCAL_PERF_LAYER_P_ONLY');
 const s=perfTarget(),directory=join(instance('p').directory,'rehearsal');mkdirSync(directory,{recursive:true,mode:0o700});
 const path=join(directory,'baseline.json');
 if(o.command==='snapshot') {
  assert.ok(!existsSync(path),'LOCAL_REHEARSE_BASELINE_EXISTS');
  const snapshot=capture(s);assert.equal(snapshot.prosrcMd5,'93ce45a531e0350117550e503aef3a17','LOCAL_REHEARSE_ORIGINAL_REQUIRED');
  writeFileSync(path,JSON.stringify(snapshot)+'\n',{flag:'wx',mode:0o600});
 } else {
  const baseline=JSON.parse(readFileSync(path,'utf8'));
  // Check the current dataset and ACL before invoking any SQL mutation.
  assertPreserved(baseline,capture(s));
  if(o.command==='apply'||o.command==='rollback') perfSql({layer:'p',command:o.command});
  const after=capture(s);assertPreserved(baseline,after);
  assert.equal(after.prosrcMd5,o.command==='rollback'?'93ce45a531e0350117550e503aef3a17':'e47f7a2468fab08224dcfaf302bad3af','LOCAL_REHEARSE_FUNCTION_DRIFT');
  if(o.command==='rollback') assert.deepEqual(after.functions,baseline.functions,'LOCAL_REHEARSE_EXACT_ROLLBACK');
  writeFileSync(join(directory,`${Date.now()}-${o.command}.json`),JSON.stringify(after)+'\n',{flag:'wx',mode:0o600});
 }
 console.log(`PASS REHEARSE_${o.command.toUpperCase()} data=unchanged receipts=visible undo=dry_run_rollback`);
}
perfEntry({url:import.meta.url,run:()=>rehearse(perfArgs(undefined,['snapshot','apply','verify','rollback']))});
