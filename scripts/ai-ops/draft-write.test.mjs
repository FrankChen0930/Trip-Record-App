import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftFixture } from './draft-fixture.mjs';
import { draftScenario } from './draft-demo.mjs';
import { auditDraft } from './draft-audit.mjs';
import { writeScenario } from './write-scenario.mjs';
test('permission comparison restores exact function/object ACL, owners and all policies',async()=>{
 const result=await auditDraft();assert.equal(result.rollbackExact,true);assert.equal(result.oldFunctionsExact,true);assert.equal(result.policiesExact,true);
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
