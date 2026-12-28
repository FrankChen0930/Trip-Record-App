import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
test('isolated command refuses deployment contexts before preparing files or spawning the command',()=>{
 const script=`import {runIsolated} from './scripts/dev/with-isolated-env.mjs';
 try {await runIsolated(['node','-e','process.exit(19)'],{root:'/must-not-read'});process.exitCode=20;}
 catch(error){if(error.message!=='ISOLATED_TOOL_DEPLOYMENT_REFUSED')process.exitCode=21;}`;
 for(const scope of [{VERCEL_ENV:'production'},{APP_ENV:'production'},{TRIP_RECORD_EXPECTED_ENV:'production'}]) {
  const result=spawnSync(process.execPath,['--input-type=module','-e',script],{env:{PATH:process.env.PATH,...scope},encoding:'utf8',timeout:10000});
  assert.equal(result.status,0);assert.equal(result.stderr,'');
 }
});
