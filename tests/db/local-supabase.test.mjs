import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { fileSql } from '../../scripts/staging/common.mjs';
import { layerPlan } from '../../scripts/local/common.mjs';
import { seedSql, actors, uuid, emailFor } from '../../scripts/local/seed-data.mjs';
import { fingerprintQuery } from '../../scripts/local/local-health.mjs';
for (const layer of ['b','c']) test(`local ${layer.toUpperCase()}: apply manifest then seed twice against reconciled constraints`, async () => {
  const db = await stagingDatabase();
  try {
    for (const file of await layerPlan(layer)) await db.exec(await fileSql(file));
    await db.exec(await readFile(new URL('../../scripts/local/media.sql',import.meta.url),'utf8'));
    const ids = Object.fromEntries(actors.map((a,i) => [a,uuid(200+i)]));
    for (const actor of actors) await db.query('insert into auth.users(id,email) values($1,$2)', [ids[actor],emailFor(actor)]);
    await db.exec(seedSql(layer,ids)); await db.exec(seedSql(layer,ids));
    assert.equal((await db.query('select count(*)::int n from trip_accommodations')).rows[0].n,2);
    assert.equal((await db.query('select count(*)::int n from trip_members where user_id is null')).rows[0].n,2);
    assert.equal((await db.query('select payer,participants from trip_expenses order by id limit 1')).rows[0].payer,'FixtureAlpha');
    assert.equal((await db.query("select count(*)::int n from trip_photos where storage_path like '%.png'")).rows[0].n,3);
    if (layer === 'c') assert.equal((await db.query("select count(*)::int n from trip_participants where kind='one_off'")).rows[0].n,1);
    const fingerprint = (await db.query(fingerprintQuery)).rows[0].coalesce;
    assert.deepEqual(fingerprint,JSON.parse(await readFile(new URL(`../../scripts/local/policies-${layer}.json`,import.meta.url),'utf8')));
    for (const [actor,own,foreign] of [['alpha',40,41],['beta',41,40]]) {
      await db.exec(`set role authenticated; set request.jwt.claims='${JSON.stringify({sub:ids[actor]})}';`);
      assert.equal((await db.query('select id from trips where id=$1',[uuid(own)])).rows.length,1);
      assert.equal((await db.query('select id from trips where id=$1',[uuid(foreign)])).rows.length,0);
      assert.ok((await db.query('select id from trip_itinerary where trip_id=$1',[uuid(own)])).rows.length>0);
      assert.equal((await db.query('select id from trip_itinerary where trip_id=$1',[uuid(foreign)])).rows.length,0);
      await db.exec('reset role');
    }
    if (layer === 'c') {
      await db.exec(`set role authenticated; set request.jwt.claims='${JSON.stringify({sub:ids.guest})}';`);
      assert.equal((await db.query('select id from trips where id=$1',[uuid(41)])).rows.length,1);
      assert.equal((await db.query('select id from trips where id=$1',[uuid(40)])).rows.length,0);
      assert.equal((await db.query('select id from groups')).rows.length,0);
      await db.exec('reset role');
    }
    // SIMULATED GOOGLE IDENTITY must only exercise the B claim path; C still requires invitation.
    await db.query("insert into auth.identities(user_id,provider,identity_data) values($1,'google',$2::jsonb)",
      [ids.claim,JSON.stringify({email:emailFor('claim'),email_verified:true,sub:'local-synthetic-claim'})]);
    await db.exec(`set role authenticated; set request.jwt.claims='${JSON.stringify({sub:ids.claim})}';`);
    assert.equal((await db.query('select app_claim_member_by_verified_email() as result')).rows[0].result, layer === 'b' ? 'CLAIMED' : 'INVITATION_REQUIRED');
    await db.exec('reset role');
    await db.exec("insert into storage.objects(bucket_id,name) values('trip-photos-local','synthetic.png'); set role anon;");
    assert.equal((await db.query("select * from storage.objects where bucket_id='trip-photos-local'")).rows.length,0);
    await db.exec('reset role');
  } finally { await db.close(); }
});
