import test from 'node:test';
import assert from 'node:assert/strict';
import { productionFixture,smoke,id } from './production-fixture.mjs';
import { applySteps,loadSteps,preconditions,verify,inventoryQueries } from '../../scripts/prod/upgrade.mjs';
test('production chain preserves old shapes, legacy editors and private media without participant inference',async()=>{
 const db=await productionFixture();
 try {
  const steps=await loadSteps({appOnly:process.env.DB_TEST_LAUNCH_AI!=='1'});
  for(const query of Object.values(inventoryQueries))await db.query(query);
  await preconditions(db,id(1));
  const expenses=(await db.query('select id,amount,payer,participants from trip_expenses order by id')).rows;
  await applySteps(db,steps,id(1),()=>{});
  await verify(db,steps);
  await applySteps(db,steps,id(1),()=>{}); // exact replay skips, no duplicated backfill/snapshot.
  assert.deepEqual((await db.query('select id,amount,payer,participants from trip_expenses order by id')).rows,expenses);
  assert.equal(String((await db.query('select amount_minor from trip_expenses where id=$1',[id(83)])).rows[0].amount_minor),'30025');
  await smoke(db);
  await db.query('insert into auth.users(id) values($1)',[id(3)]);
  await db.query("update trip_members set user_id=$1,status='active' where id=$2",[id(3),id(22)]);
  await db.query('insert into group_members(group_id,member_id) values($1,$2)',[id(10),id(22)]);
  await db.exec(`set role authenticated; set request.jwt.claims='{"sub":"${id(3)}"}';`);
  assert.equal((await db.query('select app_can_edit_trip($1) ok',[id(40)])).rows[0].ok,false,'late group member never gains frozen access');
  assert.equal((await db.query('select count(*)::int n from storage.objects')).rows[0].n,0);
  await db.exec('reset role');
  await db.query("update trip_members set status='suspended' where id=$1",[id(21)]);
  await db.exec(`set role authenticated; set request.jwt.claims='{"sub":"${id(2)}"}';`);
  assert.equal((await db.query('select app_can_edit_trip($1) ok',[id(40)])).rows[0].ok,false);
  assert.equal((await db.query('select count(*)::int n from storage.objects')).rows[0].n,0);
  await db.exec('reset role');
  await db.query("update trip_members set status='active' where id=$1",[id(21)]);
  await db.query("update trips set visibility='private' where id=$1",[id(40)]);
  await db.exec(`set role authenticated; set request.jwt.claims='{"sub":"${id(2)}"}';`);
  assert.equal((await db.query('select count(*)::int n from storage.objects')).rows[0].n,0);
  assert.equal((await db.query('select app_can_edit_trip($1) ok',[id(40)])).rows[0].ok,false);
  await db.exec('reset role');
  await db.query("update trips set visibility='group_shared' where id=$1",[id(40)]);
  await db.query('delete from group_members where member_id=$1',[id(21)]);
  await db.exec(`set role authenticated; set request.jwt.claims='{"sub":"${id(2)}"}';`);
  assert.equal((await db.query('select app_can_edit_trip($1) ok',[id(40)])).rows[0].ok,false);
  assert.equal((await db.query('select count(*)::int n from storage.objects')).rows[0].n,0);
  await db.exec('reset role; set role anon');
  assert.equal((await db.query('select count(*)::int n from storage.objects')).rows[0].n,0);
  await db.exec('reset role');
 }finally{await db.close();}
});
