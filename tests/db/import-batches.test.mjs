import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { bootstrap } from './bootstrap.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db;
const rows=async(sql,args=[]) => (await db.query(sql,args)).rows;
const op=(ref,text='合成筆記')=>({kind:'note',action:'add',client_ref:ref,text,title:'合成標題',sources:[]});
const apply=async(req,ops)=> (await rows('select app_apply_import($1,$2,$3) as r',[id(40),req,JSON.stringify(ops)]))[0].r;
async function as(user,fn) {await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(user)})]);try{return await fn();}finally{await db.exec('reset role');}}
before(async()=>{
 db=await bootstrap({extensions:{pgcrypto}});
 await db.exec(`create table auth.identities(user_id uuid,provider text,identity_data jsonb);
 create or replace function auth.uid() returns uuid language sql stable as $$ select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
 grant usage on schema public,auth to authenticated,anon;`);
 await db.exec(await readFile('supabase/hotfix/20261225000100_hotfix_rls.sql','utf8'));
 await db.exec(await readFile('supabase/phase1/20261226000100_phase1_membership.sql','utf8'));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${id(40)}','${id(21)}','group_member')`);
 await db.exec(await readFile('supabase/phase3/20261226000400_import_batches.sql','utf8'));
});
after(async()=>{await db?.close();});
test('ledger writer cannot bypass RLS; non-participant cannot apply or see receipts',async()=>{
 const f=await rows("select prosecdef,rolsuper,rolbypassrls,rolcanlogin from pg_proc join pg_roles on pg_roles.oid=proowner where proname in ('app_apply_import','app_undo_import')");assert.ok(f.every(r=>r.prosecdef===true && !r.rolsuper && !r.rolbypassrls && !r.rolcanlogin));
 await as(1,async()=>{await assert.rejects(apply('denied',[op('a')]),/PARTICIPANT_REQUIRED/);assert.equal((await rows('select * from import_batches')).length,0);});
});
test('one failed row rolls back targets AND receipt; retry succeeds once',async()=>{
 await as(2,async()=>{
 const before=(await rows('select count(*)::int n from trip_memos'))[0].n;
 await assert.rejects(apply('atomic',[op('a'),{...op('b'),kind:'expense'}]),/UNSUPPORTED/);
 assert.equal((await rows('select count(*)::int n from trip_memos'))[0].n,before);
 assert.equal((await rows("select * from import_batches where request_id='atomic'")).length,0);
 const a=await apply('atomic',[op('a'),op('b')]),b=await apply('atomic',[op('a'),op('b')]);assert.deepEqual(a,b);
 assert.equal((await rows('select count(*)::int n from trip_memos'))[0].n,before+2);
 await assert.rejects(apply('atomic',[op('a','different')]),/IDEMPOTENCY_CONTENT_CONFLICT/);
 });
});
test('undo preserves subsequent edits, removes unchanged rows, repeat has no effects; receipt remains',async()=>{
 await as(2,async()=>{
 const r=await apply('undo',[op('u1'),op('u2')]);
 await rows('update trip_memos set content=$1 where id=$2',['人工修改',r.target_ids[0]]);
 const undo=(await rows('select app_undo_import($1) r',[r.batch_id]))[0].r;
 assert.deepEqual(undo.not_undone,[r.target_ids[0]]);assert.deepEqual(undo.undone,[r.target_ids[1]]);
 assert.deepEqual((await rows('select app_undo_import($1) r',[r.batch_id]))[0].r.undone,[]);
 assert.deepEqual(await apply('undo',[op('u1'),op('u2')]),r);
 });
});
test('duplicate per-item refs roll back and undo fails closed for other actor',async()=>{
 let r;await as(2,async()=>{await assert.rejects(apply('dup-ref',[op('same'),op('same')]),/UNSUPPORTED/);r=await apply('private-receipt',[op('safe')]);});
 await as(1,async()=>{await assert.rejects(rows('select app_undo_import($1)',[r.batch_id]),/BATCH_FORBIDDEN/);});
});
test('field-state uncertainty refuses SQL fills without leaving a receipt',async()=>{
 await as(2,async()=>{
 const r=await apply('fill-target',[op('initial')]);
 const memo=(await rows('select * from trip_memos where id=$1',[r.target_ids[0]]))[0];
 await assert.rejects(apply('fill-disabled',[{...op('fill'),action:'fill',id:memo.id,expected:memo}]),/FIELD_STATE_UNVERIFIED_FILL_DISABLED/);
 assert.equal((await rows("select * from import_batches where request_id='fill-disabled'")).length,0);
 });
});
test('authenticated cannot tamper with ledger content, receipts or undo snapshots or insert forged batches',async()=>{
 await as(2,async()=>{
 const r=await apply('integrity',[op('protected')]);
 await rows('update trip_memos set content=$1 where id=$2',['人工後續修改',r.target_ids[0]]);
 for(const q of [
  "update import_batches set content='[]',receipt='{\"forged\":true}' where id=$1",
  "update import_batch_items set before_row='{}',written_row='{}',undone=true where batch_id=$1",
  "insert into import_batches(target,request_id,content) values($1,'forged','[]')",
  "insert into import_batch_items(batch_id,client_ref,target_id,written_row) values($1,'forged',$1,'{}')",
 ]) await assert.rejects(rows(q,[q.includes('values($1,\'forged\',\'[]')?id(40):r.batch_id]),/permission denied/);
 assert.deepEqual((await rows('select app_undo_import($1) r',[r.batch_id]))[0].r.not_undone,r.target_ids);
 await assert.rejects(apply('integrity',[op('protected','異內容')]),/IDEMPOTENCY_CONTENT_CONFLICT/);
 });
});
test('SQL partial selection and zero-write preview complete only pending refs under a new plan',async()=>{
 await as(2,async()=>{
 for(const initial of [['safe'],[]]) {
 const ops=[op('safe'),op('formal')], req=`partial-${initial.length}`;
 const submit=async(refs,plan)=>(await rows('select app_apply_import($1,$2,$3,$4,$5) r',[id(40),req,JSON.stringify(ops),refs,plan]))[0].r;
 const before=(await rows('select count(*)::int n from trip_memos'))[0].n;
 const first=await submit(initial,'preview-first');assert.equal(first.applied_count,initial.length);assert.deepEqual(await submit(initial,'preview-first'),first);
 const second=await submit(['safe','formal'],'confirmation-second');assert.equal(second.applied_count,2);assert.equal(second.batch_id,first.batch_id);assert.deepEqual(second.pending_refs,[]);
 assert.deepEqual(await submit(['safe','formal'],'confirmation-second'),second);
 assert.equal((await rows('select count(*)::int n from trip_memos'))[0].n,before+2);
 await assert.rejects(rows('select app_apply_import($1,$2,$3,$4,$5)',[id(40),req,JSON.stringify([op('changed')]),['changed'],'new-plan']),/IDEMPOTENCY_CONTENT_CONFLICT/);
 }
 });
});
test('controlled ledger writer retains target-table ACL enforcement and rolls back its receipt on denial',async()=>{
 await db.exec('revoke insert on public.trip_memos from authenticated');
 try { await as(2,async()=>{
  await assert.rejects(apply('target-acl-denied',[op('safe')]),/permission denied for table trip_memos/);
  assert.equal((await rows("select * from import_batches where request_id='target-acl-denied'")).length,0);
 }); } finally { await db.exec('grant insert on public.trip_memos to authenticated'); }
});
test('revoking participation also denies idempotent replay',async()=>{
 const ops=[op('revoked')];await as(2,()=>apply('revoked',ops));
 await db.query('delete from trip_participants where trip_id=$1 and member_id=$2',[id(40),id(21)]);
 await as(2,async()=>{await assert.rejects(apply('revoked',ops),/PARTICIPANT_REQUIRED/);assert.equal((await rows('select * from import_batches')).length,0);});
});

test('ledger rollback removes controlled role and RPCs while preserving imported target rows',async()=>{
 const before=(await rows('select count(*)::int n from trip_memos'))[0].n;
 await db.exec(await readFile('supabase/phase3/20261226000400_import_batches.rollback.sql','utf8'));
 assert.equal((await rows('select count(*)::int n from trip_memos'))[0].n,before);
 assert.equal((await rows("select 1 from pg_roles where rolname='app_import_writer'")).length,0);
 assert.equal((await rows("select to_regprocedure('app_apply_import(uuid,text,jsonb,text[],text)') r"))[0].r,null);
});
