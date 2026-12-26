/** Non-default, in-memory only. Never accepts a URL or connects to PostgreSQL. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { stagingDatabase } from '../../tests/db/staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../staging/common.mjs';

if (process.env.DB_TEST_URL) throw new Error('PGLITE_ONLY: unset DB_TEST_URL');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const trip = id(80), other = id(81);
const proposal = await readFile(new URL('../../docs/ai-import/proposed/app_import_read_perf.sql', import.meta.url), 'utf8');
const section = name => proposal.split(`-- BEGIN ${name}\n`)[1].split(`-- END ${name}`)[0];
const db = await stagingDatabase();
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
async function as(n, fn, role = 'authenticated') {
 await db.exec(`set role ${role}`);
 await q("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: n ? id(n) : null })]);
 try { return await fn(); } finally { await db.exec('reset role'); }
}
const snapshot = () => q('select public.app_import_read($1) result', [trip]).then(rows => rows[0].result);
async function denied(n, pattern = /IMPORT_FORBIDDEN/, role) {
 await as(n, () => assert.rejects(snapshot(), pattern), role);
}
async function measure() {
 await as(1, snapshot); // warm separately; identical output verified outside timing
 const samples = [];
 for (let i = 0; i < 3; i++) {
  const start = performance.now();
  await as(1, snapshot);
  samples.push(performance.now() - start);
 }
 samples.sort((a, b) => a - b);
 return { median_ms: +samples[1].toFixed(2), min_ms: +samples[0].toFixed(2), max_ms: +samples[2].toFixed(2) };
}
async function denials() {
 await denied(3); // active member, no trip membership
 await denied(null); // authenticated without JWT
 await denied(null, /permission denied/, 'anon');
 await q('delete from trip_participants where trip_id=$1 and member_id=$2', [trip, id(12)]);
 await denied(2); // participant's existing JWT after revocation
 await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group')", [trip, id(12)]);
 const switches = [
  ['update app_import.state set enabled=false', 'update app_import.state set enabled=true'],
  ['update app_phase1.state set active=false', 'update app_phase1.state set active=true'],
  [`update trip_members set status='suspended' where id='${id(11)}'`, `update trip_members set status='active' where id='${id(11)}'`],
  [`update trips set legacy_eligible=true where id='${trip}'`, `update trips set legacy_eligible=false where id='${trip}'`],
  [`update trips set lifecycle='archived',manual_lifecycle='archived' where id='${trip}'`, `update trips set lifecycle='planning',manual_lifecycle=null where id='${trip}'`],
  ['create policy phase1_maintenance_lock on public.trips as restrictive for all using(false)', 'drop policy phase1_maintenance_lock on public.trips'],
 ];
 for (const [off, on] of switches) {
  await db.exec(off);
  try { await denied(1); } finally { await db.exec(on); }
 }
}
try {
 for (const file of (await loadLayer('upgrade')).files) await db.exec(await fileSql(file));
 for (let n = 1; n <= 3; n++) {
  await q('insert into auth.users(id,email) values($1,$2)', [id(n), `perf-${n}@example.test`]);
  await q("insert into trip_members(id,nickname,user_id,status) values($1,'合成旅伴',$2,'active')", [id(n + 10), id(n)]);
 }
 await q("insert into groups(id,name) values($1,'合成群組')", [id(70)]);
 await q('insert into group_members(group_id,member_id) values($1,$2)', [id(70), id(11)]);
 for (const target of [trip, other]) await as(1, () => q("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成效能旅程',$2,'2035-01-16','2035-01-20')", [target, id(70)]));
 await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group')", [trip, id(12)]);
 await db.exec('update app_import.state set enabled=true');
 // Cross-trip sentinel must never appear in the optimized snapshot.
 await q("insert into trip_bucket_list(trip_id,title,category) values($1,'合成另一旅程','attraction')", [other]);
 // Include own import records and another actor's personal content in equality checks.
 await q("insert into trip_memos(id,trip_id,title,content) values($1,$2,'合成筆記','合成內容')", [id(90), trip]);
 for (const n of [1, 2]) {
  await q(`insert into app_import.batches(id,actor,trip,request_id,content,receipt)
   values($1,$2,$3,$4,$5::jsonb,'{}')`, [id(200 + n), id(n), trip, `perf-${n}`, JSON.stringify({items:[{client_ref:`note-${n}`,kind:'note',payload:{title:'合成筆記'},sources:[{title:`合成個人來源 ${n}`,visibility:'personal',field:'title',platform:'manual',obtained_on:'2026-12-27'}]}]})]);
  await q(`insert into app_import.changes(batch,ref,kind,target,written_row)
   select $1,$2,'note',id,to_jsonb(m) from trip_memos m where id=$3`, [id(200 + n), `note-${n}`, id(90)]);
 }
 const rows = [];
 let seeded = 0;
 for (const size of [0, 5, 15, 50, 200]) {
  // Restore old before fixture writes, so the proposal cannot affect seed semantics.
  await db.exec(section('ROLLBACK'));
  for (; seeded < size; seeded++) {
   await q(`insert into trip_bucket_list(id,trip_id,title,category,address,price,price_currency,place_id,import_data)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`, [id(1000 + seeded), trip, `合成候選 ${seeded} 서울`, ['attraction','accommodation','medical','food'][seeded % 4], seeded % 3 ? null : '', seeded % 5 ? seeded * 10 : 0, [null,'KRW','JPY','TWD'][seeded % 4], `synthetic-${seeded}`, JSON.stringify({ name_local: '합성', reservation_required: false, official_branch_id: `branch-${seeded}`, estimated_cost: { unit: 'person' }, tags: ['合成'] })]);
  }
  await denials();
  const before = await as(1, snapshot), participantBefore = await as(2, snapshot);
  assert.equal(before.places.length, size);
  assert.equal(before.records.length, 1);
  assert.equal(participantBefore.records.length, 1);
  assert.equal(before.records[0].sources[0].title, '合成個人來源 1');
  assert.equal(participantBefore.records[0].sources[0].title, '合成個人來源 2');
  const old = await measure();
  await db.exec(section('APPLY'));
  assert.deepEqual(await as(1, snapshot), before);
  assert.deepEqual(await as(2, snapshot), participantBefore);
  const optimized = await measure();
  await denials();
  const beforeRollback = await as(1, snapshot);
  await db.exec(section('ROLLBACK'));
  assert.deepEqual(await as(1, snapshot), beforeRollback);
  await denials();
  rows.push({ candidates: size, old, proposed: optimized, speedup: +(old.median_ms / optimized.median_ms).toFixed(2) });
  console.log(JSON.stringify(rows.at(-1)));
 }
 console.log(JSON.stringify({ engine: 'PGlite (in-memory, full upgrade manifest)', samples: 3, warmups: 1, equality: 'organizer + participant + rollback at every size', denials: 'non-member, missing JWT, anon, revoked participant, switches, suspended, legacy, archived, maintenance; old/proposed/rollback at every size', rows }, null, 2));
} finally { await db.close(); }
