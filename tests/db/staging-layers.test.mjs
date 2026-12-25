import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../../scripts/staging/common.mjs';
const seed = await readFile(new URL('../../supabase/staging/seed.sql', import.meta.url), 'utf8');
const apply = async (db, files) => { for (const entry of files) await db.exec(await fileSql(entry)); };
test('staging A → B → safe rollback → B → C; reconciled constraints, ACL and synthetic seed survive', async () => {
  const db = await stagingDatabase();
  try {
    const a = await loadLayer('legacy_baseline');
    const b = await loadLayer('hotfix_baseline');
    const c = await loadLayer('upgrade');
    await apply(db, a.files);
    await db.exec(seed);
    assert.equal((await db.query("select count(*)::int as n from trip_members where user_id is null and email like '%@example.test'")).rows[0].n, 2);
    await db.exec(seed); // Idempotent seed, no duplicate pairs or accommodation days.
    assert.equal((await db.query("select * from pg_tables where schemaname='public'")).rows.length, 13);
    assert.equal((await db.query("select * from pg_policies where schemaname='public' and roles=array['anon']::name[]")).rows.length, 6);
    assert.equal((await db.query("select has_table_privilege('anon','public.trips','SELECT') as ok")).rows[0].ok, true);
    assert.equal((await db.query("select * from pg_publication_tables where pubname='supabase_realtime'")).rows[0].tablename, 'trip_itinerary');
    await assert.rejects(db.exec("insert into trip_accommodations(trip_id,day,name) values('00000000-0000-4000-8000-000000000040',1,'合成重複')"), e => e.code === '23505');
    // Legacy tickets have NO inferred pair UNIQUE before 00600.
    await db.exec(`begin; insert into trip_member_ticket_status(itinerary_id,member_name) select itinerary_id,member_name from trip_member_ticket_status limit 1; rollback;`);
    const upgradeB = async (optionalRealtime = false) => {
      for (const entry of b.files.slice(a.files.length)) {
        if (optionalRealtime && entry.path === b.optional[0].before) await apply(db, b.optional[0].files);
        await apply(db, [entry]);
      }
    };
    await upgradeB(true);
    await db.exec(seed); // Generated seed is also safe after B reference triggers.
    const health = await readFile(new URL('../../supabase/staging/health.sql', import.meta.url), 'utf8');
    await db.exec(health);
    await apply(db, b.optional[0].rollback);
    await apply(db, b.rollback);
    assert.equal((await db.query("select has_table_privilege('anon','public.trips','SELECT') as ok")).rows[0].ok, false);
    assert.equal((await db.query("select bool_and(rowsecurity) as ok from pg_tables where schemaname='public'")).rows[0].ok, true);
    await upgradeB();
    await db.exec(health);
    // Drift must fail, rather than checking only policy names/counts.
    await db.exec('begin; alter policy hotfix_guard_anon on public.trips using(true) with check(true);');
    await assert.rejects(db.exec(health.replace('begin read only;', '').replace(/commit;\s*$/, '')), /HEALTH_POLICY_FINGERPRINT/);
    await db.exec('rollback');
    const before = (await db.query('select id,payer,participants,amount from trip_expenses order by id')).rows;
    await apply(db, c.files.slice(b.files.length));
    assert.deepEqual((await db.query('select id,payer,participants,amount from trip_expenses order by id')).rows, before);
    assert.equal((await db.query('select count(*)::int as n from legacy_trip_access')).rows[0].n, 8);
    assert.equal(c.blocked.length, 0, 'Phase 3 ledger draft is included');
    assert.equal((await db.query("select count(*)::int n from pg_tables where schemaname='public' and tablename in ('import_batches','import_batch_items') and rowsecurity")).rows[0].n, 2);
    assert.ok((await db.query("select to_regprocedure('public.app_trip_authorization_facts(uuid)') is not null as ok")).rows[0].ok, 'latest Phase 1 operations included');
    // Exercise the ledger against the cumulative Phase 1/2/3 schema, not just its DDL.
    await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('00000000-0000-4000-8000-000000000040','00000000-0000-4000-8000-000000000021','group_member');
      set role authenticated;
      set request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002"}';`);
    const operations = JSON.stringify([{kind:'note',action:'add',client_ref:'demo-note',title:'合成筆記',text:'分層驗證',sources:[]}]);
    const request = () => db.query("select app_apply_import('00000000-0000-4000-8000-000000000040','demo-layer-request',$1::jsonb) as receipt", [operations]);
    const receipt = (await request()).rows[0].receipt;
    assert.equal(receipt.applied_count, 1);
    assert.deepEqual((await request()).rows[0].receipt, receipt, 'ledger retry is idempotent');
    const undone = (await db.query('select app_undo_import($1::uuid) as receipt', [receipt.batch_id])).rows[0].receipt;
    assert.equal(undone.undone.length, 1);
    await db.exec('reset role');
    await db.exec(`create policy operator_keep on storage.objects for select to service_role using(true);
      alter policy trip_record_emergency_lockdown on storage.objects using(true) with check(true);`);
    await db.exec(await readFile(new URL('../../supabase/staging/reset.sql', import.meta.url), 'utf8'));
    const policies = (await db.query("select policyname,qual from pg_policies where schemaname='storage'")).rows;
    assert.ok(policies.some(p => p.policyname === 'operator_keep'), 'reset preserves unrelated Storage policies');
    assert.ok(policies.some(p => p.policyname === 'trip_record_emergency_lockdown' && p.qual !== 'true'), 'reset repairs a drifted lockdown');
    await db.exec('drop policy operator_keep on storage.objects'); // Remove only this test-owned fixture before exact B fingerprint.

    await apply(db, b.files);
    await db.exec(seed);
    await db.exec(health);
    await apply(db, c.files.slice(b.files.length));
    assert.equal((await db.query('select count(*)::int n from import_batches')).rows[0].n, 0, 'C can be rebuilt after reset');
  } finally { await db.close(); }
});
