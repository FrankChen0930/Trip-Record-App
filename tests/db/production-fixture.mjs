import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from './staging-bootstrap.mjs';
export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const sql=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
export async function productionFixture() {
 const db=await stagingDatabase();
 try {
  for(const path of ['supabase/migrations/20261224000000_baseline_inferred.sql','supabase/staging/legacy-acl.sql','supabase/migrations/20261225000000_production_storage_state.sql','supabase/staging/seed.sql'])await db.exec(await sql(path));
  // Old schema has no currency column: preserve amounts and text, never guess FX from the name.
  await db.query("insert into public.trip_expenses(id,trip_id,item_name,amount,payer,participants) values($1,$2,'Synthetic KRW 12000 converted to TWD by old app',300.25,'FixtureAlpha',array['FixtureAlpha'])",[id(83),id(40)]);
  await db.query("update trips set cover_url='legacy-cover.webp' where id=$1",[id(40)]);
  await db.query("update trips set cover_url=$1 where id=$2",[`covers/${id(42)}/${id(143)}.webp`,id(42)]);
  await db.query("insert into trip_photos(id,trip_id,day,url,is_storage) values($1,$2,1,'trip-photos/legacy-photo.webp',false)",[id(133),id(40)]);
  await db.exec("insert into storage.objects(bucket_id,name) values('trip-covers','legacy-cover.webp'),('trip-photos','legacy-photo.webp'),('trip-photos','not-referenced.webp')");
  return db;
 } catch(e){await db.close();throw e;}
}
export async function smoke(db) {
 await db.exec(`set role authenticated; set request.jwt.claims='{"sub":"${id(2)}"}';`);
 try {
  assert.equal((await db.query('select count(*)::int n from public.trips')).rows[0].n,2);
  assert.equal((await db.query('select count(*)::int n from public.trip_accommodations')).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from public.app_list_trip_companions($1)',[id(40)])).rows[0].n,3);
  const facts=(await db.query('select app_trip_authorization_facts($1) facts',[id(40)])).rows[0].facts;
  assert.equal(facts.legacyGroupEdit,true); assert.deepEqual(facts.legacySnapshotMemberIds,[id(21)]);assert.deepEqual(facts.participants,[]);
  assert.equal((await db.query('select app_can_edit_trip($1) ok',[id(40)])).rows[0].ok,true);
  assert.equal((await db.query('select app_can_manage_trip($1) ok',[id(40)])).rows[0].ok,false);
  await db.query("update public.trip_itinerary set note='Synthetic legacy member edit' where id=$1",[id(50)]);
  assert.equal((await db.query('select note from trip_itinerary where id=$1',[id(50)])).rows[0].note,'Synthetic legacy member edit');
  assert.equal((await db.query('select count(*)::int n from storage.objects')).rows[0].n,2);
  assert.equal((await db.query('select count(*)::int n from public.lodging_stays')).rows[0].n,0);
  await db.query("insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'Synthetic new expense',10,'FixtureAlpha',array['FixtureAlpha'])",[id(40)]);
  assert.equal((await db.query("select count(*)::int n from trip_expenses where created_by=app_current_member_id()")).rows[0].n,1);
  assert.equal((await db.query("update trip_expenses set amount=999 where id=$1 returning id",[id(80)])).rows.length,0,'unknown historical author stays immutable');
 } finally {await db.exec('reset role');}
}
