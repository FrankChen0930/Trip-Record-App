#!/usr/bin/env node
/** One command; explicit mock/PGlite versus coordinator-only real-p mode. */
import { writeScenario } from './write-scenario.mjs';
export function writeDemoArgs(args) {
 if(args.length!==2 || args[0]!=='--layer' || !['mock','p'].includes(args[1])) throw new Error('P4B2_ARGS');
 return args[1];
}
async function main() {
 const layer=writeDemoArgs(process.argv.slice(2));let r;
 if(layer==='p') {process.env.LOCAL_DEBUG='0';r=await (await import('./write-real.mjs')).writeRealRunner();}
 else {
  const f=await (await import('./write-fixture.mjs')).writeFixture();
  r={...f,concurrent:false,protectCandidate:id=>f.db.query('insert into candidate_votes(trip_id,candidate_id,member_id,preference) values($1,$2,$3,0)',[f.fixture.trip,id,f.fixture.actors[1].member])};
 }
 try {await writeScenario(r);}finally{await r.close();}
}
if(process.argv[1] && new URL(import.meta.url).pathname===process.argv[1]) main().catch(()=>{console.log('FAIL P4B2_DEMO (no provider/private output)');process.exitCode=1;});
