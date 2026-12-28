import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { offlineFixture, offlineLookup, clientId, appRequest } from '../../scripts/ai-connect/offline.mjs';
import { consentConnection, revokeConnection } from '../../lib/ai-connect/consent.ts';
import { baselineSQL } from '../../scripts/ai-connect/sql.mjs';
import { createHash } from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
test('connection SQL: caller consent, cross-account, expiry, revocation, persisted restart and exact rollback',async()=>{
 const f=await offlineFixture();let db=f.db;
 const [owner,member,summary,,revoked]=f.fixture.actors;
 const client=a=>()=>f.appClient(a);
 const consent=a=>consentConnection(appRequest(a),clientId,f.fixture.trip,client(a));
 try {
  assert.equal((await db.query("select count(*)::int as n from pg_proc where proname in ('ai_ops_p4b2_confirmation','ai_ops_p4b2_execute','ai_ops_p4b2_undo_preview')")).rows[0].n,0);
  const before=await f.snapshot();
  const a=await consent(member), b=await consent(member);
  assert.deepEqual((await db.query(baselineSQL)).rows[0].jsonb_build_object,f.appBaseline,'App functions, policies and existing ACLs unchanged');
  assert.ok(await offlineLookup(db).lookup(hash(a.token)));
  assert.equal(await offlineLookup(db).lookup(hash('missing')),null);
  assert.equal((await db.query('select hash from ai_connect.tokens where grant_id=$1',[a.grantId])).rows[0].hash,hash(a.token));
  await assert.rejects(consentConnection(appRequest(member),clientId,f.fixture.secondTrip,client(member)));
  await assert.rejects(consent(revoked));
  await assert.rejects(revokeConnection(appRequest(owner),a.grantId,client(owner)));
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:summary.user})]);
  await db.exec('set role authenticated');
  assert.equal((await db.query('select * from ai_connect.grants')).rows.length,0);
  assert.equal((await db.query('select * from ai_connect.tokens')).rows.length,0);
  await assert.rejects(db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,expires_at) values($1,$2,$3,array[$4]::uuid[],now()+interval '1 hour')",[clientId,owner.user,owner.member,f.fixture.trip]));
  await assert.rejects(db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,expires_at) values($1,$2,$3,array[$4]::uuid[],array['get_itinerary'],now()+interval '1 hour')",[clientId,summary.user,summary.member,f.fixture.trip]));
  await assert.rejects(db.query("update ai_connect.grants set trip_ids=array[$1]::uuid[] where id=$2",[f.fixture.secondTrip,a.grantId]));
  await db.exec('reset role');
  await db.exec('set role ai_connect_broker');
  await assert.rejects(db.query('select * from public.trips'));
  await assert.rejects(db.query("insert into ai_connect.clients values(gen_random_uuid(),'bad',true)"));
  await db.exec('reset role');
  // Persist full database including role, table and grant state; reopen a fresh engine.
  const dump=await db.dumpDataDir();await db.close();
  db=new PGlite({loadDataDir:dump});await db.waitReady;
  assert.ok(await offlineLookup(db).lookup(hash(a.token)));
  // Verified user RPC after restart, no in-memory grant registry.
  const {appClient}=await import('../../scripts/ai-connect/offline.mjs');
  await revokeConnection(appRequest(member),a.grantId,()=>appClient(db,member));
  assert.equal(await offlineLookup(db).lookup(hash(a.token)),null);
  assert.ok(await offlineLookup(db).lookup(hash(b.token)),'other connection stays active');
  await db.query("update ai_connect.tokens set expires_at=now()-interval '1 second' where grant_id=$1",[b.grantId]);
  assert.equal(await offlineLookup(db).lookup(hash(b.token)),null);
  await db.query("update ai_connect.tokens set expires_at=now()+interval '1 hour' where grant_id=$1",[b.grantId]);
  await db.query("update ai_connect.grants set expires_at=now()-interval '1 second' where id=$1",[b.grantId]);
  assert.equal(await offlineLookup(db).lookup(hash(b.token)),null);
  await db.query("update ai_connect.grants set expires_at=now()+interval '1 hour' where id=$1",[b.grantId]);
  await db.query('update ai_connect.clients set enabled=false where id=$1',[clientId]);
  assert.equal(await offlineLookup(db).lookup(hash(b.token)),null,'disabled trusted client refuses');
  await db.query('update ai_connect.clients set enabled=true where id=$1',[clientId]);
  assert.ok(await offlineLookup(db).lookup(hash(b.token)));
  const funcs=(await db.query("select prosecdef,proacl::text from pg_proc where proname in ('ai_connect_consent','ai_connect_revoke')")).rows;
  assert.equal(funcs.length,2);assert.ok(funcs.every(r=>r.prosecdef===false));
  assert.equal((await db.query("select count(*)::int as n from pg_proc p cross join lateral aclexplode(p.proacl) a where p.proname in ('ai_connect_consent','ai_connect_revoke') and a.grantee=0")).rows[0].n,0);
  await db.exec(await readFile(new URL('../../supabase/phase4c1/20261228000300_read_connections.rollback.sql',import.meta.url),'utf8'));
  assert.deepEqual((await db.query(baselineSQL)).rows[0].jsonb_build_object,f.appBaseline,'Exact rollback of App functions, policies, existing ACLs and roles');
  assert.equal((await db.query("select to_regnamespace('ai_connect') as n")).rows[0].n,null);
  // Existing App business data stays intact.
  const {snapshotSql}=await import('../../scripts/ai-ops/scenario.mjs');
  assert.deepEqual((await db.query(snapshotSql(f.fixture))).rows[0].snapshot,before);
 } finally {await db.close();}
});
