import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { request, sql, loopback } from './common.mjs';

export const literal = value => "'" + String(value).replaceAll("'", "''") + "'";
export function snapshotFingerprint(value) {
  const canonical = v => Array.isArray(v) ? v.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
    : v && typeof v==='object' ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])) : v;
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}
export function claims(actor) {
  return `set local role authenticated; select set_config('request.jwt.claims',${literal(JSON.stringify({ sub: actor.user, role: 'authenticated', email: actor.email }))},true);`;
}
export function asActor(s, actor, statement) {
  return sql(s.DB_URL, `begin; ${claims(actor)} ${statement}; commit;`).trim().split('\n').filter(Boolean).at(-1);
}
export async function login(s, email, password) {
  const r = await request(s.API_URL, '/auth/v1/token?grant_type=password', s.ANON_KEY, { method: 'POST', body: { email, password } });
  assert.equal(r.status, 200, 'LOCAL_PASSWORD_LOGIN');
  const session=await r.json();
  session.expires_at ??= Math.floor(Date.now()/1000)+session.expires_in;
  return session;
}
export async function newActor(s, tag, { bound = true, google = false, layer = 'b' } = {}) {
  const password = randomBytes(24).toString('base64url');
  const email = `local-${tag}-${randomUUID()}@example.test`;
  const r = await request(s.API_URL, '/auth/v1/admin/users', s.SERVICE_ROLE_KEY, { method: 'POST', body: { email, password, email_confirm: true, user_metadata: { synthetic: true } } });
  assert.equal(r.status, 200, 'LOCAL_SYNTHETIC_USER');
  const { id: user } = await r.json();
  const actor = { user, email, member: randomUUID(), nickname: `Local-${tag}`, session: await login(s, email, password),
    freshSession: () => login(s,email,password) };
  try {
    if (bound) sql(s.DB_URL, `insert into trip_members(id,nickname,user_id,email${layer !== 'b' ? ',status' : ''}) values(${literal(actor.member)},${literal(actor.nickname)},${literal(user)},${literal(email)}${layer !== 'b' ? ",'active'" : ''});`);
    if (google) sql(s.DB_URL, `insert into auth.identities(id,user_id,provider_id,provider,identity_data,created_at,updated_at) values(gen_random_uuid(),${literal(user)},${literal(user)},'google',${literal(JSON.stringify({ sub: user, email, email_verified: true }))}::jsonb,now(),now());`);
    return actor;
  } catch (error) {
    sql(s.DB_URL,`delete from trip_members where id=${literal(actor.member)};`);
    await request(s.API_URL, `/auth/v1/admin/users/${user}`, s.SERVICE_ROLE_KEY, { method: 'DELETE' });
    throw error;
  }
}
export async function rpc(s, actor, name, body = {}) {
  return request(s.API_URL, `/rest/v1/rpc/${name}`, s.ANON_KEY, { token: actor.session.access_token, method: 'POST', body });
}
export function storageKey(api) {
  return `sb-${loopback(api).hostname.split('.')[0]}-auth-token`;
}
export async function report(code, action) {
  try { await action(); console.log(`PASS ${code}`); return true; }
  catch (error) { console.log(`FAIL ${code}${process.env.LOCAL_DEBUG === '1' ? ' ' + String(error.message).replace(/eyJ[\w.-]+/g, '<token>').slice(0, 400) : ''}`); process.exitCode = 1; return false; }
}
// A fixture owns exact UUIDs; never delete seed rows or match by a name prefix.
export async function fixture(s, layer) {
  const f = { group: randomUUID(), trip: randomUUID(), actors: [], layer };
  f.actor = async (tag, opts) => { const a = await newActor(s, tag, { ...opts, layer }); f.actors.push(a); return a; };
  f.cleanup = async () => {
    sql(s.DB_URL, `begin;
      ${layer !== 'b' ? `delete from audit_logs where actor_member_id in (select id from trip_members where user_id in (${f.actors.map(a => literal(a.user)).join(',') || 'null'}));
      delete from invitation_receipts where invitation_id in(select id from invitations where group_id=${literal(f.group)});
      delete from invite_applications where invitation_id in(select id from invitations where group_id=${literal(f.group)});
      delete from invitations where group_id=${literal(f.group)};
      delete from trip_photos where trip_id=${literal(f.trip)};
      delete from app_local.photo_uploads where trip_id=${literal(f.trip)};
      delete from trip_participants where trip_id=${literal(f.trip)};
      delete from trip_lifecycle_events where trip_id=${literal(f.trip)};
      delete from actual_visits where trip_id=${literal(f.trip)};
      delete from activity_participation where trip_id=${literal(f.trip)};
      alter table trip_expenses disable trigger travel_payment_expense;
      delete from trip_expenses where trip_id=${literal(f.trip)};
      alter table trip_expenses enable trigger travel_payment_expense;
      delete from booking_payment_events where trip_id=${literal(f.trip)};
      delete from wallet_items where trip_id=${literal(f.trip)};
      delete from travel_timeline_refs where trip_id=${literal(f.trip)};
      delete from flight_segments where trip_id=${literal(f.trip)};
      delete from lodging_stays where trip_id=${literal(f.trip)};
      delete from transport_segments where trip_id=${literal(f.trip)};
      delete from trip_itinerary where trip_id=${literal(f.trip)};
      delete from trip_plan_snapshots where trip_id=${literal(f.trip)};
      update trips set active_plan_id=null where id=${literal(f.trip)};` : ''}
      ${layer !== 'b' ? `delete from import_sources where trip_id=${literal(f.trip)};
      delete from app_import.changes where batch in(select id from app_import.batches where trip=${literal(f.trip)});
      delete from app_import.previews where trip=${literal(f.trip)};
      delete from app_import.batches where trip=${literal(f.trip)};` : ''}
      delete from trips where id=${literal(f.trip)};
      delete from groups where id=${literal(f.group)};
      delete from trip_members where user_id in (${f.actors.map(a => literal(a.user)).join(',') || 'null'});
      commit;`);
    for (const a of f.actors) {
      const r = await request(s.API_URL, `/auth/v1/admin/users/${a.user}`, s.SERVICE_ROLE_KEY, { method: 'DELETE' });
      assert.ok(r.ok, 'LOCAL_CLEANUP_USER');
    }
  };
  try {
    f.owner = await f.actor('organizer'); f.member = await f.actor('participant');
    sql(s.DB_URL, `insert into groups(id,name) values(${literal(f.group)},'LOCAL verification');
      insert into group_members(group_id,member_id${layer !== 'b' ? ',role' : ''}) values(${literal(f.group)},${literal(f.owner.member)}${layer !== 'b' ? ",'admin'" : ''}),(${literal(f.group)},${literal(f.member.member)}${layer !== 'b' ? ",'member'" : ''});`);
    asActor(s, f.owner, `insert into trips(id,name,group_id,start_date,end_date) values(${literal(f.trip)},'LOCAL verification',${literal(f.group)},current_date,current_date+3)`);
    if (layer !== 'b') sql(s.DB_URL, `insert into trip_participants(trip_id,member_id,kind) values(${literal(f.trip)},${literal(f.member.member)},'group_member') on conflict do nothing;`);
    return f;
  } catch (e) { await f.cleanup(); throw e; }
}
