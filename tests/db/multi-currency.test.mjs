import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bootstrap } from './bootstrap.mjs';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sql = file => readFile(new URL(`../../supabase/${file}`, import.meta.url), 'utf8');
test('LOCAL ONLY currency migration: backfill, rerun, constraints, RLS, rollback', async () => {
  const db = await bootstrap();
  const rows = async (query, args = []) => (await db.query(query, args)).rows;
  const as = async (role, user, fn) => {
    await db.exec(`set role ${role}`);
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id(user) })]);
    try { await fn(); } finally { await db.exec('reset role'); }
  };
  try {
    await db.exec(`create schema storage; create table storage.objects(name text primary key,bucket_id text,owner uuid);
      create table auth.identities(user_id uuid,provider text,identity_data jsonb);
      create or replace function auth.uid() returns uuid language sql stable as $$ select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
      grant usage on schema public,auth,storage to anon,authenticated;
      grant execute on function auth.uid() to anon,authenticated;
      insert into auth.users(id,email) values ('${id(21)}','outside@example.test'),('${id(22)}','beta@example.test'),('${id(23)}','shared@example.test');
      update trip_members set user_id=id where id in ('${id(21)}','${id(22)}','${id(23)}');
      insert into trip_expenses(id,trip_id,item_name,amount,payer,participants) values ('${id(900)}','${id(41)}','合成歷史尾差',1.235,'FixtureBeta',array['FixtureBeta']);`);
    await db.exec(await sql('hotfix/20261225000100_hotfix_rls.sql'));
    const original = await rows('select id,amount,payer,participants from trip_expenses order by id');
    const forward = await sql('phase2/20261226000200_multi_currency.sql');
    const rollback = await sql('phase2/20261226000200_multi_currency.rollback.sql');
    await db.exec(forward);
    assert.deepEqual(await rows('select id,amount,payer,participants from trip_expenses order by id'), original);
    assert.equal((await rows('select amount_minor::text n,currency from trip_expenses where id=$1', [id(900)]))[0].n, '124');
    assert.ok((await rows('select base_currency from trips')).every(r => r.base_currency === 'TWD'));
    await db.exec(forward);
    assert.equal((await rows('select amount_minor::text n from trip_expenses where id=$1', [id(900)]))[0].n, '124');
    await as('authenticated', 22, async () => {
      await rows('update trip_expenses set amount=2.25 where id=$1', [id(900)]);
      assert.equal((await rows('select amount_minor::text n from trip_expenses where id=$1', [id(900)]))[0].n, '225');
      await rows("insert into trip_fx_rates(trip_id,currency,rate_to_base,recorded_by) values($1,'KRW',0.02375,$2)", [id(41), id(22)]);
      await assert.rejects(rows("update trips set base_currency='KRW' where id=$1", [id(41)]), /CURRENCY_BASE_LOCKED/);
      await rows("insert into trip_category_budgets(trip_id,category,currency,amount_minor) values($1,'food','TWD',40000)", [id(41)]);
      await rows("insert into trip_category_budgets(trip_id,category,currency,amount_minor,scope,member_id) values($1,'food','KRW',10000,'person',$2)", [id(41), id(22)]);
      for (const query of ["update trip_fx_rates set rate_to_base=0", "update trip_fx_rates set rate_to_base=-1", "update trip_fx_rates set rate_to_base='NaN'", "update trip_fx_rates set source='automatic'", "update trip_expenses set currency='krw'", "update trip_expenses set kind='unknown'", "update trip_expenses set fx_rate_to_base=1", "update trip_category_budgets set amount_minor=-1"]) await assert.rejects(db.exec(query), e => e.code === '23514');
      await assert.rejects(rows("insert into trip_fx_rates(trip_id,currency,rate_to_base,recorded_by) values($1,'USD',1,$2)", [id(40), id(22)]), e => e.code === '42501');
      await assert.rejects(rows("update trip_fx_rates set recorded_by=$1", [id(23)]), e => e.code === '42501');
      await assert.rejects(rows("insert into trip_category_budgets(trip_id,category,currency,amount_minor,scope,member_id) values($1,'food','TWD',1,'person',$2)", [id(41), id(21)]), e => e.code === '42501');
    });
    // A permissive policy must not bypass the restrictive guard.
    await db.exec('create policy legacy_broad on trip_fx_rates for all to authenticated using(true) with check(true)');
    await as('authenticated', 21, async () => {
      assert.equal((await rows('select * from trip_fx_rates')).length, 0);
      assert.equal((await rows('select * from trip_category_budgets')).length, 0);
      assert.equal((await rows("update trip_fx_rates set rate_to_base=1 returning *")).length, 0);
      await assert.rejects(rows("insert into trip_fx_rates(trip_id,currency,rate_to_base,recorded_by) values($1,'USD',1,$2)", [id(41), id(21)]), e => e.code === '42501');
    });
    await as('authenticated', 23, async () => { assert.equal((await rows('select * from trip_fx_rates')).length, 1); });
    await as('authenticated', 999, async () => { assert.equal((await rows('select * from trip_fx_rates')).length, 0); });
    await as('anon', 999, async () => { await assert.rejects(rows('select * from trip_fx_rates'), e => e.code === '42501'); });
    await assert.rejects(db.exec(rollback), /CURRENCY_ROLLBACK_REQUIRES_EXPORT/);
    await db.exec('rollback');
    await db.exec('delete from trip_fx_rates; delete from trip_category_budgets');
    const beforeRollback = await rows('select id,amount,payer,participants from trip_expenses order by id');
    await db.exec(rollback);
    assert.deepEqual(await rows('select id,amount,payer,participants from trip_expenses order by id'), beforeRollback);
    assert.equal((await rows("select count(*)::int n from information_schema.columns where table_name='trip_expenses' and column_name='currency'"))[0].n, 0);
    await db.exec(forward);
    assert.equal((await rows('select amount_minor::text n from trip_expenses where id=$1', [id(900)]))[0].n, '225');
  } finally { await db.close(); }
});
