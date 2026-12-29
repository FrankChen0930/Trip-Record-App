/** Fail closed if any responsive/theme or deep acceptance case is missing. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const out=process.argv[2]??'/home/frank/trip-record-handoffs/uiux-simplify/run-20261230';
const matrix=[],deep=[];
for(const width of [360,390,430,1440])for(const theme of ['sky','postcard','aurora']){
 const r=JSON.parse(readFileSync(join(out,'smoke',`${width}-${theme}`,'results.json'),'utf8'));
 assert.equal(r.complete,true);assert.equal(r.layoutCriteriaVersion,3);assert.equal(r.mode,'matrix');assert.equal(r.requestedWidth,width);assert.equal(r.requestedTheme,theme);assert.deepEqual(r.errors,[]);assert.equal(r.results.length,22);
 assert.equal(new Set(r.results.map(row=>row.label)).size,22);
 for(const row of r.results){assert.equal(row.overflow,false);assert.equal(row.lastControlCovered,false);}
 matrix.push({width,theme,pages:22,errors:0,unexpectedOverflow:0,lastContentControlCovered:0});
}
for(const width of [390,1440]){
 const r=JSON.parse(readFileSync(join(out,'deep',String(width),'results.json'),'utf8'));
 assert.equal(r.complete,true);assert.equal(r.layoutCriteriaVersion,3);assert.equal(r.mode,'deep');assert.equal(r.requestedWidth,width);assert.deepEqual(r.errors,[]);assert.equal(r.registrations.length,1);assert.equal(r.registrations[0].width,width);
 deep.push({width,checks:r.registrations[0].checks,errors:0});
}
const measurement=JSON.parse(readFileSync(join(out,'after/measurements.json'),'utf8'));assert.equal(measurement.metrics.length,16);assert.deepEqual(measurement.errors,[]);
const home=JSON.parse(readFileSync(join(out,'smoke/home-refresh/results.json'),'utf8'));assert.equal(home.complete,true);assert.equal(home.mode,'home');assert.equal(home.results.length,12);assert.deepEqual(home.errors,[]);assert.equal(new Set(home.results.map(row=>row.label)).size,12);for(const row of home.results){assert.equal(row.overflow,false);assert.equal(row.lastControlCovered,false);}
const invitation=JSON.parse(readFileSync(join(out,'invite/results.json'),'utf8'));assert.equal(invitation.complete,true);assert.deepEqual(invitation.errors,[]);assert.deepEqual(invitation.results,[{width:390,accepted:true,correctTrip:true,syntheticGoogleIdentity:true,passwordOnlyRejected:true},{width:1440,accepted:true,correctTrip:true,syntheticGoogleIdentity:true,passwordOnlyRejected:true}]);
const result={revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),matrix,deep,invitation:invitation.results,totalPageChecks:264,homeRegressionChecks:12,measuredOperations:16,retainedEvidence:{home:'Prior Stage 2 home refresh; current matrix also checks home in all 12 cases',invitation:'Prior Stage 2 synthetic Google invitation acceptance; not rerun for these presentation fixes'},normalMutations:'real u data; invitation acceptance uses a temporary synthetic Google Auth identity fixture',projectedStates:'completed/loading/read-error/long-copy; explicitly gated transport',knownBlockedAction:'new trip deletion: existing trip_participants FK; readable error asserted, success not claimed',externalPlatforms:'not exercised'};
writeFileSync(join(out,'VALIDATION.json'),JSON.stringify(result,null,2));console.log('PASS UIUX_ACCEPTANCE matrix=12 pages=264 deep=2 measured=16 errors=0');
