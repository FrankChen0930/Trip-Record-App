#!/usr/bin/env node
import { demoArgs } from './args.mjs';
async function main() {
 const options=demoArgs(process.argv.slice(2));
 let runner,close=async()=>{};
 if(options.layer==='p') {
  // Suppress old debug hooks; this command never prints provider/SQL messages.
  process.env.LOCAL_DEBUG='0';
  const real=await import('./real.mjs');
  if(options.operation==='seed') {await real.seedReal();console.log('PASS AI_OPS_SEED');return;}
  if(options.operation==='seed-extra') {await real.seedExtraReal();console.log('PASS AI_OPS_SEED_EXTRA');return;}
  runner=await real.realRunner();
 } else if(options.layer==='pglite') {
  const {pgliteFixture}=await import('./pglite.mjs');
  const {sessionRead}=await import('./session.ts');
  const f=await pgliteFixture();close=()=>f.db.close();
  runner={fixture:f.fixture,snapshot:f.snapshot,read:(role,input,channel)=>sessionRead(f.client(role),`offline-${f.fixture.actors[['organizer','member','summary','uninvited','revoked'].indexOf(role)].user}`,input,channel),
   setMemberStatus:status=>f.db.query('update trip_members set status=$1 where id=$2',[status,f.fixture.actors[1].member])};
 } else {
  const {mockFixture}=await import('./mock.ts');
  const {executeRead}=await import('../../lib/ai-ops/service.ts');
  const f=mockFixture();runner={fixture:{trip:f.tripId},read:(role,input,channel)=>executeRead(f.context(role,channel),f.port,input)};
 }
 try {
  if(options.operation==='verify') {
   if(options.layer==='mock') throw new Error('AI_OPS_USE_PGLITE_VERIFY');
   const {verifyScenario}=await import('./verify.mjs');await verifyScenario(runner);return;
  }
  if(options.operation==='seed') throw new Error('AI_OPS_SEED_P_ONLY');
  const ops=options.operation==='flow'?['list_trips','get_itinerary','list_candidates','get_vote_summary']:[options.operation];
  for(const operation of ops) {
   const input={...(operation==='list_trips'?{}:{tripId:runner.fixture.trip}),...(operation==='get_itinerary' && options.input.date===undefined?{day:2}:{}),...options.input,operation};
   const result=await runner.read(options.role,input);
   console.log(JSON.stringify({operation,...result}));
   if(!result.ok) process.exitCode=1;
  }
 } finally {await close();}
}
main().catch(()=>{console.log('FAIL AI_OPS_COMMAND');process.exitCode=1;});
