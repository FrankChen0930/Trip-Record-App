import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { literal, claims, storageKey, snapshotFingerprint } from './verify-support.mjs';
import { policySnapshotLayer } from './verify-api.mjs';
import { outcome } from './verify-concurrency.mjs';
import { seedDecision, processStart } from './up.mjs';
import { options } from './common.mjs';
import { assertRc8Identity } from './rc8-app.mjs';
import { root } from './common.mjs';
import { join } from 'node:path';

test('SQL literals quote apostrophes and synthetic JWT claims are transaction local',()=>{
  assert.equal(literal("a'b"),"'a''b'");
  const text=claims({user:'synthetic-user',email:"o'brien@example.test"});
  assert.match(text,/^set local role authenticated;/);assert.match(text,/request.jwt.claims/);assert.match(text,/o''brien/);assert.match(text,/,true\);$/);
});
test('persistence fingerprint ignores query ordering but detects row/UUID changes',()=>{
  assert.equal(snapshotFingerprint({rows:[{id:'a',value:1},{id:'b',value:2}]}),snapshotFingerprint({rows:[{value:2,id:'b'},{value:1,id:'a'}]}));
  assert.notEqual(snapshotFingerprint({id:'a'}),snapshotFingerprint({id:'b'}));
});
test('Supabase default browser storage key follows the project host prefix',()=>{
  assert.equal(storageKey('http://127.0.0.1:55421'),'sb-127-auth-token');
  assert.equal(storageKey('http://localhost:55521'),'sb-localhost-auth-token');
  assert.throws(()=>storageKey('https://cloud.example.test'));
});
test('race assertions require first success and the specific losing outcome',()=>{
  outcome(0,{code:0,errors:''});outcome(0,{code:3,errors:'ERROR: 23505: duplicate'},'23505');
  assert.throws(()=>outcome(0,{code:0,errors:''},'23505'));
  assert.throws(()=>outcome(0,{code:3,errors:'connection refused'},'23505'));
  assert.throws(()=>outcome(1,{code:0,errors:''}));
});
test('up only seeds an empty never-seeded database; interrupted/legacy state refuses',()=>{
  assert.equal(seedDecision('',0),true);assert.equal(seedDecision('complete',10),false);
  for(const [marker,count] of [['started',0],['',3],['unknown',0]]) assert.throws(()=>seedDecision(marker,count));
  assert.match(processStart(process.pid),/^\d+$/);
});
test('RC8 requires a full matching peeled commit and clean tree',()=>{
  const head='a'.repeat(40);assertRc8Identity(head,head,'');
  assert.throws(()=>assertRc8Identity(head,'b'.repeat(40),''),/LOCAL_RC8_TAG_MISMATCH/);
  assert.throws(()=>assertRc8Identity(head,head,' M source.ts'),/LOCAL_RC8_DIRTY/);
  assert.throws(()=>assertRc8Identity('','',''),/LOCAL_RC8_TAG_MISMATCH/);
});
test('verification layer parser fails closed on invalid and repeated arguments',()=>{
  assert.equal(options(['--layer','c']).layer,'c');
  for(const args of [['--layer','production'],['--url','https://example.test'],['--layer','b','--layer','c']]) assert.throws(()=>options(args));
});
test('verification imports have no service or CLI side effects',()=>{
  const r=spawnSync(process.execPath,['--input-type=module','-e',"await import('./scripts/local/verify-api.mjs'); await import('./scripts/local/verify-concurrency.mjs'); await import('./scripts/local/rc8-app.mjs'); await import('./scripts/local/down.mjs');"],{encoding:'utf8',timeout:10000});
  assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,'');
});
test('all local browser suites list offline without starting an app or loading service status',()=>{
  for(const [layer,suite] of [['b','rc8'],['c','korea'],['c','persistence'],['c','feature-c08'],['c','feature-b06'],['c','feature-b07'],['c','feature-b12'],['c','feature-b11'],['c','features']]) {
    const r=spawnSync(process.execPath,[join(root,'node_modules/@playwright/test/cli.js'),'test','--config',join(root,'playwright.local.config.ts'),'--list'],{
      cwd:root,encoding:'utf8',timeout:20000,env:{PATH:process.env.PATH,LOCAL_LAYER:layer,LOCAL_SUITE:suite,LOCAL_APP_URL:'http://127.0.0.1:3000',LOCAL_SHOTS:'/tmp/local-shots-offline'},
    });
    assert.equal(r.status,0,r.stderr);assert.match(r.stdout,new RegExp(`${suite==='features'?'feature-c08':suite}\\.spec\\.ts`));assert.match(r.stdout,suite==='features'?/Total: 6 tests in 5 files/:suite==='feature-b06'?/Total: 2 tests in 1 file/:/Total: 1 test in 1 file/);
  }
});

test('import verification owns a synthetic fixture instead of adding trial members', async()=>{
  const { readFile }=await import('node:fs/promises');
  const source=await readFile(new URL('./verify-import.mjs',import.meta.url),'utf8');
  assert.match(source,/fixture\(s,o\.layer\)/);
  assert.match(source,/\['c','p'\]\.includes\(o\.layer\)/);
  assert.match(source,/clientFor\(f\.owner\)/);
  assert.match(source,/clientFor\(f\.member\)/);
  assert.doesNotMatch(source,/readCredentials|emailFor|uuid\(10\)|login\('alpha'\)/);
});

test('trial trip counter import has no service side effects',()=>{
  const r=spawnSync(process.execPath,['--input-type=module','-e',"await import('./scripts/local/count-trial-trips.mjs')"],{encoding:'utf8',timeout:10000});
  assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,'');
});

test('AI candidate suite lists three real-local scenarios offline',()=>{
  const r=spawnSync(process.execPath,[join(root,'node_modules/@playwright/test/cli.js'),'test','--config',join(root,'playwright.local.config.ts'),'--list'],{
    cwd:root,encoding:'utf8',timeout:20000,env:{PATH:process.env.PATH,LOCAL_LAYER:'c',LOCAL_SUITE:'ai-candidates',LOCAL_APP_URL:'http://127.0.0.1:3100'},
  });
  assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/Total: 3 tests in 1 file/);assert.match(r.stdout,/ai-candidates\.spec\.ts/);
});

test('policy publication checks compare p with the reviewed C baseline and reject unknown layers',()=>{
  assert.equal(policySnapshotLayer('b'),'b');
  assert.equal(policySnapshotLayer('c'),'c');
  assert.equal(policySnapshotLayer('p'),'c');
  for(const layer of ['',undefined,'production','P']) assert.throws(()=>policySnapshotLayer(layer),/LOCAL_POLICY_LAYER/);
});

test('ChatGPT suite lists offline on C and p with two independent fixture scenarios',()=>{
  for(const [layer,port] of [['c',3100],['p',3200]]) {
    const r=spawnSync(process.execPath,[join(root,'node_modules/@playwright/test/cli.js'),'test','--config',join(root,'playwright.local.config.ts'),'--list'],{
      cwd:root,encoding:'utf8',timeout:20000,env:{PATH:process.env.PATH,LOCAL_LAYER:layer,LOCAL_SUITE:'ai-chatgpt',LOCAL_APP_URL:`http://127.0.0.1:${port}`},
    });
    assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/Total: 2 tests in 1 file/);assert.match(r.stdout,/ai-chatgpt\.spec\.ts/);
  }
});
