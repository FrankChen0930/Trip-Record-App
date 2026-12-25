import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { bootstrap, baselineName, productionStorageName } from './bootstrap.mjs';
let db;
before(async () => { db = await bootstrap(); });
after(async () => { await db?.close(); });
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
async function rows(sql, args = []) { return (await db.query(sql, args)).rows; }
async function rejected(sql, args = [], code) {
  await assert.rejects(db.query(sql, args), error => error.code === code);
}
test('exactly 13 app tables; deterministic seed counts, idempotent seed', async () => {
  const counts = { groups:2, trips:3, trip_members:4, group_members:5, trip_itinerary:5, trip_accommodations:2, trip_photos:3, trip_member_ticket_status:2, trip_expenses:3, trip_bucket_list:3, trip_memos:3, trip_journals:2, wish_places:2 };
  assert.equal((await rows("select tablename from pg_tables where schemaname='public'")).length, 13);
  await db.exec(await readFile(new URL('../../supabase/seed.sql', import.meta.url), 'utf8'));
  for (const [table, expected] of Object.entries(counts)) assert.equal((await rows(`select count(*)::int as n from public.${table}`))[0].n, expected, table);
  assert.equal((await rows('select count(*)::int n from auth.users'))[0].n, 2);
});
test('group membership shape: distinct circles, shared ordinary member, bound and unbound', async () => {
  assert.equal((await rows('select distinct group_id from trips')).length, 2);
  assert.equal((await rows('select distinct t.id from trips t join group_members gm on gm.group_id=t.group_id where gm.member_id=$1', [id(23)])).length, 3);
  assert.equal((await rows('select distinct t.id from trips t join group_members gm on gm.group_id=t.group_id where gm.member_id=$1', [id(22)])).length, 1);
  assert.equal((await rows('select * from trip_members where user_id is null')).length, 2);
  assert.equal((await rows("select * from trip_members where role='admin'" )).length, 1);
  assert.equal((await rows('select * from trip_members m left join auth.users u on u.id=m.user_id where m.user_id is not null and u.id is null')).length, 0);
});
test('all known/inferred foreign keys reject missing references; existing seed has no dangling references', async () => {
  const fks = await rows(`select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid::regclass::text as target, b.attname as target_col
    from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
    join pg_attribute b on b.attrelid=c.confrelid and b.attnum=c.confkey[1]
    where c.contype='f' and c.connamespace='public'::regnamespace`);
  assert.equal(fks.length, 14);
  for (const fk of fks) {
    const quote = s => s.split('.').map(x => '"'+x.replaceAll('"','""')+'"').join('.');
    assert.equal((await rows(`select count(*)::int n from ${quote(fk.tbl)} s left join ${quote(fk.target)} t on s.${quote(fk.col)}=t.${quote(fk.target_col)} where s.${quote(fk.col)} is not null and t.${quote(fk.target_col)} is null`))[0].n, 0);
    await rejected(`update ${quote(fk.tbl)} set ${quote(fk.col)}=$1 where id=(select id from ${quote(fk.tbl)} limit 1)`, [id(999)], '23503');
  }
});
test('expected unique constraints and check constraints are enforced', async () => {
  await rejected('update trip_members set email=$1 where id=$2', ['ADMIN@EXAMPLE.TEST', id(21)], '23505');
  await rejected('insert into group_members(group_id,member_id) values($1,$2)', [id(10),id(21)], '23505');
  await rejected("insert into trip_journals(trip_id,day,content) values($1,1,'duplicate')", [id(40)], '23505');
  await rejected("insert into trip_accommodations(trip_id,day,name) values($1,1,'demo duplicate')", [id(40)], '23505');
  await db.exec('begin');
  await rows('insert into trip_member_ticket_status(itinerary_id,member_name) values($1,$2)', [id(51),'FixtureBeta']);
  assert.equal((await rows('select id from trip_member_ticket_status where itinerary_id=$1 and member_name=$2',[id(51),'FixtureBeta'])).length,2);
  await rows("update trip_bucket_list set category='restaurant'");
  await db.exec('rollback');
  await rejected("update trip_members set role='owner'", [], '23514');
  await rejected("update wish_places set source_type='unknown'", [], '23514');
  await rejected("insert into trip_journals(day) values(1)", [], '23502');
});
test('fixtures cover ticket/restaurant/stay, custom split/transfer, all buckets and memo types', async () => {
  assert.equal((await rows("select * from trip_itinerary where item_type='ticket'")).length,1);
  assert.equal((await rows("select * from trip_expenses where split_type='custom' and split_details is not null")).length,1);
  assert.equal((await rows('select * from trip_expenses where is_transfer')).length,1);
  assert.equal((await rows('select distinct category from trip_bucket_list')).length,3);
  assert.equal((await rows("select * from trip_memos where type='todo' and is_checked")).length,1);
  for (const photo of await rows('select trip_id,day,storage_path from trip_photos')) assert.match(photo.storage_path, new RegExp(`^trips/${photo.trip_id}/day${photo.day}/[0-9a-f-]{36}\\.webp$`));
  assert.equal((await rows("select * from trips where start_date between '2027-01-01' and '2027-01-31'")).length,1);
});
test('inferred app baseline plus verified Storage addendum; no p2b or public RLS/auth function', async () => {
  assert.deepEqual(await readdir(new URL('../../supabase/migrations/', import.meta.url)), [baselineName, productionStorageName]);
  assert.equal((await rows("select * from pg_tables where schemaname='public' and rowsecurity")).length,0);
  assert.equal((await rows("select * from pg_policies where schemaname='public'")).length,6);
  assert.equal((await rows("select to_regprocedure('public.can_access_trip(uuid)') as fn"))[0].fn,null);
  assert.equal((await rows("select * from information_schema.columns where table_schema='public' and table_name='trip_members' and column_name='trip_id'")).length,0);
});
test('documented SET NULL / CASCADE behavior and 13 UUID primary keys', async () => {
  assert.equal((await rows("select * from pg_constraint where contype='p' and connamespace='public'::regnamespace")).length,13);
  await db.exec('begin');
  try {
    await db.query('delete from trip_members where id=$1',[id(22)]);
    assert.equal((await rows('select * from group_members where member_id=$1',[id(22)])).length,0);
    assert.equal((await rows('select member_id from trip_memos where id=$1',[id(111)]))[0].member_id,null);
    assert.equal((await rows('select found_by from wish_places where id=$1',[id(100)]))[0].found_by,null);
    await db.query("insert into trips(id,name) values($1,'synthetic cascade fixture')",[id(200)]);
    await db.query("insert into trip_journals(trip_id,day,content) values($1,1,'fixture')",[id(200)]);
    await db.query("insert into trip_bucket_list(trip_id,category,title) values($1,'note','fixture')",[id(200)]);
    await db.query("insert into trip_memos(trip_id,content) values($1,'fixture')",[id(200)]);
    const [activity]=await rows("insert into trip_itinerary(trip_id,day,location) values($1,1,'Demo activity') returning id",[id(200)]);
    await rows("insert into trip_member_ticket_status(itinerary_id,member_name) values($1,'Demo member')",[activity.id]);
    await rows("insert into trip_accommodations(trip_id,day,name) values($1,1,'Demo stay')",[id(200)]);
    await rows("insert into trip_photos(trip_id,day,url) values($1,1,'')",[id(200)]);
    await rows("insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'Demo expense',0,'Demo',array['Demo'])",[id(200)]);
    await db.query('delete from trips where id=$1',[id(200)]);
    for (const table of ['trip_journals','trip_bucket_list','trip_memos','trip_itinerary','trip_accommodations','trip_photos','trip_expenses']) assert.equal((await rows(`select * from ${table} where trip_id=$1`,[id(200)])).length,0);
    assert.equal((await rows('select id from trip_member_ticket_status where itinerary_id=$1',[activity.id])).length,0);
  } finally { await db.exec('rollback'); }
});
test('reconciled defaults work; explicit NULL remains distinct from omitted defaults', async () => {
  await db.exec('begin');
  try {
    const member=(await rows('insert into trip_members default values returning role'))[0];
    assert.equal(member.role,'member');
    assert.equal((await rows("insert into trips(name) values('demo trip') returning default_transport"))[0].default_transport,'機車');
    assert.equal((await rows("insert into trip_expenses(item_name,amount,payer,participants) values('demo item',0,'Demo',array['Demo']) returning is_transfer"))[0].is_transfer,false);
    const future=await rows("select column_name from information_schema.columns where table_schema='public' and column_name in ('currency','timezone','flight_number','base_currency','exchange_rate','external_id')");
    assert.equal(future.length,0);
    assert.deepEqual((await rows("insert into trips(name,is_multi_day,default_transport,created_at) values('Demo nullable',null,null,null) returning is_multi_day,default_transport,created_at"))[0],{is_multi_day:null,default_transport:null,created_at:null});
    assert.deepEqual((await rows("insert into trip_photos(day,url,is_storage,created_at) values(1,'',null,null) returning is_storage,created_at"))[0],{is_storage:null,created_at:null});
  } finally { await db.exec('rollback'); }
});

test('eight reconciled tables expose 81 columns, 18 constraints, 10 indexes; six exact legacy anon policies',async()=>{
  const tables=['trips','trip_members','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list'];
  assert.equal((await rows("select count(*)::int n from information_schema.columns where table_schema='public' and table_name=any($1)",[tables]))[0].n,81);
  assert.equal((await rows("select count(*)::int n from pg_constraint c join pg_class t on t.oid=c.conrelid where t.relnamespace='public'::regnamespace and t.relname=any($1) and c.contype in ('p','u','f','c')",[tables]))[0].n,18);
  assert.equal((await rows("select count(*)::int n from pg_indexes where schemaname='public' and tablename=any($1)",[tables]))[0].n,10);
  assert.equal((await rows("select count(*)::int n from pg_policies where schemaname='public' and tablename=policyname and permissive='PERMISSIVE' and roles=array['anon']::name[] and cmd='ALL' and qual='true' and with_check='true'"))[0].n,6);
});
