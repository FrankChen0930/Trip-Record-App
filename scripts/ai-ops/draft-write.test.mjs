import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftFixture } from './draft-fixture.mjs';
import { draftAuth, draftScenario } from './draft-demo.mjs';
import { auditDraft } from './draft-audit.mjs';
import { writeScenario } from './write-scenario.mjs';
test('permission comparison restores exact function/object ACL, owners and all policies',async()=>{
 const result=await auditDraft();assert.equal(result.rollbackExact,true);assert.equal(result.oldFunctionsExact,true);assert.equal(result.policiesExact,true);
});
test('fresh login revokes old sessions while both draft trips finish through the new caller',async()=>{
 const r=await draftFixture();
 try {
  const {importTestClient}=await import('./write-fixture.mjs'),{sessionRead}=await import('./session.ts');
  const {internalSession}=await import('./write-session.ts');
  let generation=0;
  const login=async()=>{
   const own=++generation,actor=r.fixture.actors[0],base=importTestClient(r.db,r.client('organizer'),actor);
   const token=`synthetic-login-${own}`;
   const client={...base,auth:{...base.auth,getUser:async provided=>own===generation && provided===token ? base.auth.getUser(`offline-${actor.user}`) : {data:{user:null},error:{message:'revoked synthetic session'}}}};
   return {session:async()=>({client,token}),read:(_role,input)=>sessionRead(client,token,input)};
  };
  const initial=await login(),old=await initial.session();
  const source={...r,mode:'mock',...draftAuth(initial,login)};
  const result=await draftScenario(source,{transport:false,emit:()=>{}});
  assert.equal(generation,2);
  await assert.rejects(internalSession(old.client,old.token),/INVALID_SESSION/);
  assert.equal(result.undoA.protected,3);assert.equal(result.independent.removed,3);
  assert.equal(result.mixed.removed,2);assert.equal(result.draftUndo,2);
  assert.equal(result.changedAndActiveProtected,true);assert.equal(result.officialPlanDiff,0);
 }finally{await r.close();}
});
test('restricted role preserves original add/undo contracts and four-stop draft demo',async()=>{
 const r=await draftFixture();
 try {
  const source={...r,mode:'mock',concurrent:false,protectCandidate:id=>r.db.query('insert into candidate_votes(trip_id,candidate_id,member_id,preference) values($1,$2,$3,0)',[r.fixture.trip,id,r.fixture.actors[1].member])};
  const original=await writeScenario(source,{emit:()=>{}});assert.equal(original.independent.removed,3);assert.equal(original.mixed.removed,2);
  const {importTestClient}=await import('./write-fixture.mjs'),{sessionRead}=await import('./session.ts');
  source.relogin=async()=>{const actor=r.fixture.actors[0],client=importTestClient(r.db,r.client('organizer'),actor);return {read:input=>sessionRead(client,`offline-${actor.user}`,input)};};
  const result=await draftScenario(source,{transport:false,emit:()=>{}});assert.equal(result.coreDemoComplete,true);assert.equal(result.undoA.protected,3);
 }finally{await r.close();}
});
