import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { entry, options, status, sql, toolEnv, loopback, pgEnv } from './common.mjs';
import { claims, fixture, literal as q, asActor, report } from './verify-support.mjs';

function connection(db, name) {
  loopback(db, ['postgres:', 'postgresql:']);
  const child = spawn('psql', ['-X', '--no-password', '-qAt', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'], {
    env: { ...toolEnv(), ...pgEnv(db), PGAPPNAME: name, PGCONNECT_TIMEOUT: '10', PGSSLMODE: 'disable', PGOPTIONS: '-c statement_timeout=20000 -c lock_timeout=15000' }, stdio: ['pipe','pipe','pipe'],
  });
  let output = '', errors = '';
  child.stdout.on('data', b => { output += b; });
  child.stderr.on('data', b => { errors += b; });
  child.stdin.on('error', () => {}); // A failed SQL command can close stdin before cleanup.
  const done = new Promise(resolve => { child.on('error', () => resolve(-1)); child.on('close', code => resolve(code)); });
  const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
  done.then(() => clearTimeout(timer));
  return { child, done, send: text => child.stdin.write(text + '\n'), output: () => output, errors: () => errors };
}
async function until(predicate) {
  const end = Date.now() + 10000;
  while (Date.now() < end) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 25)); }
  throw new Error('LOCAL_BARRIER_TIMEOUT');
}
export function outcome(first, second, expectedError) {
  assert.equal(first, 0);
  if (expectedError) { assert.notEqual(second.code, 0); assert.match(second.errors, new RegExp(`\\b${expectedError}\\b`)); }
  else assert.equal(second.code, 0);
}
// Session A performs a real write, then retains its transaction and locks. Session B
// attempts its write. A must observe B waiting on a Lock before it can COMMIT.
// No timing assumption or artificial advisory lock can satisfy this barrier.
// `during` runs in A while B is proven to wait: a lock-order cycle then surfaces as 40P01.
export async function race(s, a, b, left, right, expectedError, during) {
  const tag = `local-race-${randomUUID()}`;
  const A = connection(s.DB_URL, tag + '-a'), B = connection(s.DB_URL, tag + '-b');
  try {
    A.send(`begin; ${claims(a)} ${left};\n\\echo LOCAL_A_HELD`);
    await until(() => A.output().includes('LOCAL_A_HELD'));
    A.send('reset role;'); // Instrumentation uses the connection owner to inspect wait metadata.
    B.send(`begin; ${claims(b)} ${right}; commit;\n\\q`);
    let observed = false;
    for (let n = 0; n < 100 && !observed; n++) {
      // pg_stat_activity is cached for the rest of a transaction; refresh it on every poll.
      A.send(`select pg_stat_clear_snapshot(); select 'LOCAL_WAIT_${n}:' || exists(select 1 from pg_stat_activity where application_name=${q(tag + '-b')} and state='active' and wait_event_type='Lock' and xact_start is not null and pg_backend_pid()=any(pg_blocking_pids(pid)))::text;`);
      await until(() => A.output().includes(`LOCAL_WAIT_${n}:`));
      observed = A.output().includes(`LOCAL_WAIT_${n}:true`);
      if (!observed) await new Promise(resolve => setTimeout(resolve, 25));
    }
    if (!observed) throw new Error(`LOCAL_OVERLAP_NOT_PROVEN A[${A.errors().slice(0, 160)}] B[${B.errors().slice(0, 160)}]`);
    if (during) A.send(`${claims(a)} ${during}; reset role;`);
    A.send('commit;\n\\q');
    const [first, second] = await Promise.all([A.done, B.done]);
    outcome(first, { code: second, errors: B.errors() }, expectedError);
  } finally { A.child.kill(); B.child.kill(); await Promise.all([A.done, B.done]); }
}
export async function verifyConcurrency(o) {
  const s = status(o.layer), f = await fixture(s, o.layer);
  const t = q(f.trip), owner = f.owner, member = f.member;
  const read = query => sql(s.DB_URL, query, { readonly: true }).trim();
  const version = () => Number(read(`select version from trips where id=${t};`));
  const pretrip = (action, data) => JSON.parse(asActor(s, owner, `select app_pretrip_write(${t},${q(action)},${q(JSON.stringify(data))}::jsonb,${version()})`));
  try {
    if (o.layer === 'b') {
      await report('LOCAL_CON_B_TICKET_FIRST_WRITE', async () => {
        const id = randomUUID();
        asActor(s, owner, `insert into trip_itinerary(id,trip_id,day,location,item_type) values(${q(id)},${t},1,'LOCAL race ticket','ticket')`);
        const insert = `insert into trip_member_ticket_status(itinerary_id,member_name,is_ready) values(${q(id)},${q(member.nickname)},true)`;
        await race(s, member, member, insert, insert, '23505');
        assert.equal(read(`select count(*) from trip_member_ticket_status where itinerary_id=${q(id)};`), '1');
      });
      await report('LOCAL_CON_B_CLAIM', async () => {
        const a = await f.actor('claim', { bound: false, google: true });
        sql(s.DB_URL, `insert into trip_members(id,nickname,email) values(${q(a.member)},'LOCAL claim',${q(a.email)});`);
        try {
          await race(s, a, a, 'select app_claim_member_by_verified_email()', 'select app_claim_member_by_verified_email()');
          assert.equal(read(`select count(*) from trip_members where user_id=${q(a.user)};`), '1');
          assert.equal(read(`select id from trip_members where user_id=${q(a.user)};`), a.member);
        } finally { sql(s.DB_URL, `delete from trip_members where id=${q(a.member)};`); }
      });
    } else {
      await report('LOCAL_CON_C_LAST_INVITATION_SEAT', async () => {
        const a = await f.actor('invite-a', { google: true }), b = await f.actor('invite-b', { google: true });
        const invitation = JSON.parse(asActor(s, owner, `select app_create_invitation(${q(JSON.stringify({type:'group',groupId:f.group}))}::jsonb,'quick',now()+interval '1 hour',1)`));
        const call = `select app_accept_invitation(${q(invitation.token)})`;
        await race(s, a, b, call, call, 'INVITE_FULL');
        assert.equal(read(`select used_count from invitations where id=${q(invitation.id)};`), '1');
        assert.equal(read(`select count(*) from invitation_receipts where invitation_id=${q(invitation.id)};`), '1');
      });
      await report('LOCAL_CON_C_PAYMENT_ACCEPT_TWICE', async () => {
        const booking = JSON.parse(asActor(s, owner, `select app_save_travel_booking('wallet',null,null,${q(JSON.stringify({trip_id:f.trip,title:'LOCAL payment',category:'ticket'}))}::jsonb,array[${q(owner.member)}::uuid])`));
        const id = typeof booking === 'string' ? booking : booking.id;
        const event = randomUUID();
        asActor(s, owner, `select app_record_booking_payment(${q(event)},${t},'wallet_item',${q(id)},'deposit',100,'KRW',100,${q(owner.member)},array[${q(owner.member)}::uuid])`);
        const call = `select app_decide_booking_payment(${q(event)},'accept')`;
        await race(s, owner, owner, call, call);
        assert.equal(read(`select count(*) from trip_expenses where payment_event_id=${q(event)};`), '1');
      });
      let activity;
      await report('LOCAL_CON_C_CONFIRM_DAY_TWICE', async () => {
        const candidate = pretrip('candidate', {category:'cafe',title:'LOCAL race cafe'}).id;
        activity = pretrip('place', {candidateId:candidate,day:1}).id;
        const call = `select app_confirm_day(${t},1,current_date)`;
        await race(s, owner, owner, call, call);
        assert.equal(read(`select count(*) from actual_visits where trip_id=${t} and itinerary_id=${q(activity)} and member_id=${q(owner.member)};`), '1');
      });
      await report('LOCAL_CON_C_TRIP_CAS', async () => {
        const v = version(), call = `select app_set_trip_visibility(${t},'private',${v})`;
        await race(s, owner, owner, call, call, '40001');
        assert.equal(version(), v + 1);
      });
      await report('LOCAL_CON_C_PLAN_SWITCH', async () => {
        const a = pretrip('create_plan',{name:'LOCAL B'}).id, b = pretrip('create_plan',{name:'LOCAL C'}).id, v = version();
        const call = id => `select app_pretrip_write(${t},'apply',${q(JSON.stringify({planId:id}))}::jsonb,${v})`;
        await race(s, owner, owner, call(a), call(b), '40001');
        assert.equal(read(`select active_plan_id from trips where id=${t};`), a);
        assert.equal(version(),v+1);
      });
      await report('LOCAL_CON_C_SETTLE_TWICE', async () => {
        const key = randomUUID(), call = `select app_settle_transfer(${q(key)},${t},${q(member.member)},100,'KRW')`;
        await race(s, owner, owner, call, call);
        assert.equal(read(`select count(*) from trip_expenses where settlement_key=${q(key)};`), '1');
      });
      await report('LOCAL_CON_C_PREFERENCES_VS_IMPORT_LOCK_ORDER', async () => {
        await race(s, owner, owner, `update trips set name=name where id=${t}`,
          `select app_preferences_write(${t},0,'{"pace":"slow"}'::jsonb,array[]::text[],0)`, undefined, `select app_import_read(${t})`);
        assert.equal(read(`select version from app_preferences.trip_values where trip_id=${t} and member_id=${q(owner.member)};`), '1');
      });
      await report('LOCAL_CON_C_COMPLETE_VS_EXPENSE', async () => {
        const id = randomUUID();
        await race(s, owner, member, `select app_transition_trip(${t},'complete',${version()},'LOCAL race')`,
          `insert into trip_expenses(id,trip_id,item_name,amount,payer,participants) values(${q(id)},${t},'LOCAL late expense',1,${q(member.member)},array[${q(member.member)}])`, 'TRIP_LIFECYCLE_LOCKED');
        assert.equal(read(`select count(*) from trip_expenses where id=${q(id)};`), '0');
      });
    }
  } finally { await f.cleanup(); }
}
entry({ url: import.meta.url, run: () => verifyConcurrency(options()) });
