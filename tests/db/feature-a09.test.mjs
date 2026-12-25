import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {usageSourcesFixture,id} from './usage-sources-fixture.mjs';
let db,q,as,trip;
const base='supabase/phase4/20261226000600_storage_sizes';
const read=async()=>(await q('select app_storage_usage_rows() r'))[0].r;
before(async()=>{
 ({db,q,as,trip}=await usageSourcesFixture('a09'));
 await db.exec('create schema app_local;create table app_local.photo_uploads(path text,trip_id uuid,member_id uuid,day integer);');
 for(const [n,path] of [[1,'trips/00000000-0000-4000-8000-000000000080/day1/photo.jpg'],[2,'trips/00000000-0000-4000-8000-000000000080/day1/missing.jpg'],[3,'trips/00000000-0000-4000-8000-000000000080/day1/invalid.jpg']]){
  await q("insert into trip_photos(id,trip_id,day,url,is_storage,storage_path) values($1,$2,1,'',true,$3)",[id(90+n),trip,path]);
 }
 await q("insert into storage.objects(bucket_id,name,metadata) values('trip-photos-local','trips/00000000-0000-4000-8000-000000000080/day1/photo.jpg','{\"size\":70}'),('trip-photos-local','trips/00000000-0000-4000-8000-000000000080/day1/photo_thumb.webp','{\"size\":15}'),('other-bucket','trips/00000000-0000-4000-8000-000000000080/day1/missing.jpg','{\"size\":999}'),('trip-photos-local','trips/00000000-0000-4000-8000-000000000080/day1/invalid.jpg','{\"size\":\"bad\"}'),('trip-photos-local','unrelated-secret.jpg','{\"size\":42}')");
 await q('insert into app_local.photo_uploads values($1,$2,$3,1)',['trips/00000000-0000-4000-8000-000000000080/day1/photo.jpg',trip,id(12)]);
});
after(async()=>db?.close());
test('A09 owner gets exact local sizes and proven uploader, unmatched/invalid remain unknown; no inventory paths leak',async()=>{
 await as(1,async()=>{
 const rows=await read();assert.equal(rows.length,3);
 const r=rows.find(r=>r.id===id(91));assert.equal(r.sizeBytes,70);assert.equal(r.thumbnailBytes,15);assert.equal(r.thumbnailPath,'trips/00000000-0000-4000-8000-000000000080/day1/photo_thumb.webp');assert.equal(r.uploaderMemberId,id(12));
 for(const n of [92,93])assert.equal(rows.find(r=>r.id===id(n)).sizeBytes,null);
 assert.equal(Object.hasOwn(rows.find(r=>r.id===id(92)),'thumbnailPath'),false);
 assert.ok(!JSON.stringify(rows).includes('unrelated-secret'));
 });
 assert.equal((await q("select count(*)::int n from audit_logs where action='usage.read'"))[0].n,1);
});
test('A09 non-owner and anon denied, operations switch respected',async()=>{
 for(const n of [2,3])await as(n,()=>assert.rejects(read(),/OWNER_REQUIRED/));
 await as(null,()=>assert.rejects(read(),/permission denied/),'anon');
 await db.exec('update app_phase1.state set active=false');await as(1,()=>assert.rejects(read()));await db.exec('update app_phase1.state set active=true');
});
test('A09 missing storage schema and upload ledger return unknown without errors',async()=>{
 await db.exec('alter schema storage rename to storage_offline;drop schema app_local cascade;');
 await as(1,async()=>{for(const row of await read()){assert.equal(row.sizeBytes,null);assert.equal(row.uploaderMemberId,null);assert.equal(Object.hasOwn(row,'thumbnailPath'),false);}});
 await db.exec('alter schema storage_offline rename to storage;');
 await q("update storage.objects set metadata='{\"size\":\"99999999999999999999999999999999\"}' where name='trips/00000000-0000-4000-8000-000000000080/day1/invalid.jpg'");
 await as(1,async()=>assert.equal((await read()).find(r=>r.id===id(93)).sizeBytes,null));
});
test('A09 rollback fails closed and replay restores owner access without modifying data',async()=>{
 const forward=await readFile(`${base}.sql`,'utf8');await db.exec(forward);await db.exec(forward);
 const before=await as(1,read);await db.exec(await readFile(`${base}.rollback.sql`,'utf8'));
 await as(1,()=>assert.rejects(read(),/permission denied/));await db.exec(forward);
 assert.deepEqual(await as(1,read),before);
 assert.equal((await q("select has_function_privilege('anon','app_storage_usage_rows()','EXECUTE') ok"))[0].ok,false);
});
