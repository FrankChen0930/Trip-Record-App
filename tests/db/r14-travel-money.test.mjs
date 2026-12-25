import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../../scripts/staging/common.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const trip = id(80), member = id(11), event = id(90);
let db, wallet;
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
async function asCaller(fn) {
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id(1) })]);
  await db.exec('set role authenticated');
  try { return await fn(); } finally { await db.exec('reset role'); }
}
const save = () => q('select app_save_travel_booking($1,$2,$3,$4,$5)', ['wallet', wallet.id, wallet.version, { trip_id: trip, title: '合成修改' }, [member]]);
const members = () => q("select app_travel_booking_members('wallet',$1)", [wallet.id]);
const record = (key = event, fx = 0.025) => q("select app_record_booking_payment($1,$2,'wallet_item',$3,'deposit',30000,'KRW',100000,$4,$5,$6)", [key, trip, wallet.id, member, [member], fx]);
const decide = (decision = 'accept', key = event) => q('select app_decide_booking_payment($1,$2) id', [key, decision]);
async function snapshot() {
  const result = {};
  for (const table of ['trips', 'wallet_items', 'wallet_item_holders', 'travel_timeline_refs', 'booking_payment_events', 'trip_expenses']) {
    result[table] = await q(`select to_jsonb(t) r from public.${table} t order by to_jsonb(t)::text`);
  }
  return result;
}
async function isolated(fn) {
  await db.exec('begin');
  try { await fn(); } finally { await db.exec('rollback'); }
}
// Expected statement failures need a savepoint inside these transaction fixtures.
async function denied(fn, code = '42501', message) {
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id(1) })]);
  await db.exec('set role authenticated');
  await db.exec('savepoint expected_denial');
  try {
    await assert.rejects(fn(), e => e.code === code && (!message || message.test(e.message)));
  } finally { await db.exec('rollback to savepoint expected_denial; reset role'); }
}
before(async () => {
  db = await stagingDatabase();
  for (const file of (await loadLayer('upgrade')).files) await db.exec(await fileSql(file));
  await db.exec(`insert into auth.users(id,email) values('${id(1)}','r14@example.test');
    insert into trip_members(id,nickname,user_id,status) values('${member}','合成旅伴','${id(1)}','active');
    insert into groups(id,name) values('${id(70)}','合成群組');
    insert into group_members(group_id,member_id) values('${id(70)}','${member}');`);
  await asCaller(() => q("insert into trips(id,name,group_id) values($1,'合成付款旅程',$2)", [trip, id(70)]));
  wallet = (await asCaller(() => q('select app_save_travel_booking($1,null,null,$2,$3) r', ['wallet', { trip_id: trip, category: 'ticket', title: '合成票券' }, [member]])))[0].r;
});
after(async () => { await db?.close(); });

for (const fence of ['inactive', 'maintenance']) {
  for (const [name, call] of [['save', save], ['members', members], ['record', () => record(id(91))], ['decide', decide]]) {
    test(`R14 ${name} RPC rejects ${fence} without changing data or versions`, () => isolated(async () => {
      await asCaller(() => record());
      if (fence === 'inactive') await db.exec('update app_phase1.state set active=false');
      else await db.exec('create policy phase1_maintenance_lock on public.trips as restrictive for all to authenticated using(false) with check(false)');
      const before = await snapshot();
      await denied(call, '42501', /MAINTENANCE_LOCKED/);
      assert.deepEqual(await snapshot(), before);
    }));
  }
}
for (const decision of ['later', 'reject']) {
  test(`R14 ${decision} FX payment preserves target currency and blocks base change`, () => isolated(async () => {
    await asCaller(() => record());
    await asCaller(() => decide(decision));
    const before = await snapshot();
    assert.equal((await q('select fx_base_currency from booking_payment_events'))[0].fx_base_currency, 'TWD');
    await denied(() => q("update trips set base_currency='KRW' where id=$1", [trip]), 'P0001', /CURRENCY_BASE_LOCKED/);
    assert.deepEqual(await snapshot(), before);
    await asCaller(() => decide());
    assert.equal((await q('select fx_rate_to_base from trip_expenses'))[0].fx_rate_to_base, '0.02500000');
  }));
}
test('R14 acceptance rejects a stale FX target without reinterpreting the event', () => isolated(async () => {
  await asCaller(() => record());
  // Synthetic owner corruption emulates a stale imported snapshot, never a user API.
  await db.exec("update booking_payment_events set fx_base_currency='KRW'");
  const before = await snapshot();
  await denied(decide, '23514', /PAYMENT_FX_BASE_MISMATCH/);
  assert.deepEqual(await snapshot(), before);
}));


for (const state of ['completed', 'archived']) {
  test(`R14 ${state} serial order: prior payments persist, subsequent writes and decisions fail`, () => isolated(async () => {
    await asCaller(() => record(id(95)));
    await db.query('update trips set lifecycle=$1,manual_lifecycle=$1 where id=$2', [state, trip]);
    const before = await snapshot();
    for (const call of [save, members, () => record(id(96)), ...['accept', 'later', 'reject'].map(d => () => decide(d, id(95)))]) {
      await denied(call);
      assert.deepEqual(await snapshot(), before);
    }
    // Even a future accidental table grant cannot bypass the shared trigger.
    await db.exec('grant update on booking_payment_events,travel_timeline_refs to authenticated');
    await db.exec('create policy r14_test_update on booking_payment_events for update to authenticated using(true) with check(true)');
    await db.exec('create policy r14_test_update on travel_timeline_refs for update to authenticated using(true) with check(true)');
    await db.exec('create policy r14_test_select on travel_timeline_refs for select to authenticated using(true)');
    await denied(() => q("update booking_payment_events set decision='reject' where id=$1", [id(95)]), '42501', /TRIP_LIFECYCLE_LOCKED/);
    // Wallet has no timeline ref; add a synthetic reference as fixture owner.
    await db.query("insert into travel_timeline_refs values($1,'lodging_stay',$2)", [trip, id(999)]);
    await denied(() => q('update travel_timeline_refs set ref_id=ref_id'), '42501', /TRIP_LIFECYCLE_LOCKED/);
  }));
}

test('R14 rollback retains all decisions, FX evidence and unique links; reapply remains idempotent', async () => {
  await asCaller(async () => {
    await record(); await decide();
    await record(id(91)); await decide('reject', id(91));
    await record(id(92));
  });
  const before = await snapshot();
  const expense = (await q('select id from trip_expenses where payment_event_id=$1', [event]))[0].id;
  await db.exec(await readFile('supabase/phase2/20261226000500_travel_money.rollback.sql', 'utf8'));
  assert.deepEqual(await snapshot(), before);
  for (const call of [save, members, () => record(id(93)), decide]) {
    await assert.rejects(asCaller(call), e => e.code === '42501');
  }
  for (const table of ['booking_payment_events', 'travel_timeline_refs']) {
    assert.equal((await q("select has_table_privilege('authenticated',$1,'INSERT,UPDATE,DELETE') allowed", [table]))[0].allowed, false);
  }
  await asCaller(() => assert.rejects(q('delete from trip_expenses where id=$1', [expense]), e => e.code === '42501'));
  await db.exec(await readFile('supabase/phase2/20261226000500_travel_money.sql', 'utf8'));
  assert.deepEqual(await snapshot(), before);
  assert.equal((await asCaller(decide))[0].id, expense);
  await asCaller(() => record());
  assert.equal((await q('select count(*) n from trip_expenses where payment_event_id=$1', [event]))[0].n, 1);
  await asCaller(() => decide('accept', id(92)));
  assert.equal((await q('select count(*) n from trip_expenses'))[0].n, 2);
});
