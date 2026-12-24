import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareWorkspace, installOfflineHarness, assertNoEnvFiles } from './isolated-workspace.mjs';
test('build snapshot excludes dotenv and generated artifacts, carries offline hooks, and cleans up',()=>{
 const root=mkdtempSync(join(tmpdir(),'trip-build-fixture-'));
 try {
  for(const dir of ['app','node_modules','.next','.git']) mkdirSync(join(root,dir));
  writeFileSync(join(root,'package.json'), JSON.stringify({ scripts: { build: 'next build' } }));
  writeFileSync(join(root,'app','page.tsx'),'synthetic source');
  writeFileSync(join(root,'app','.env.local'),'synthetic-only');
  writeFileSync(join(root,'.env.local'),'synthetic-only');
  const workspace=prepareWorkspace(root);
  const snapshot={ cwd: workspace.directory, env: installOfflineHarness(workspace.directory), cleanup: () => { workspace.release(); rmSync(workspace.directory,{recursive:true,force:true}); } };
  try {
   assert.equal(readFileSync(join(snapshot.cwd,'app','page.tsx'),'utf8'),'synthetic source');
   for(const path of ['.env.local','app/.env.local','.next','.git']) assert.equal(existsSync(join(snapshot.cwd,path)),false,path);
   assert.equal(JSON.parse(readFileSync(join(snapshot.cwd,'package.json'),'utf8')).scripts.build, 'next build');
   assert.equal(JSON.parse(readFileSync(join(root,'package.json'),'utf8')).scripts.build, 'next build');
   assertNoEnvFiles(snapshot.cwd);
   assert.ok(existsSync(snapshot.env.NEXT_FONT_GOOGLE_MOCKED_RESPONSES));
   assert.ok(snapshot.env.NODE_OPTIONS.startsWith('--require='));
  } finally { snapshot.cleanup(); }
  assert.equal(existsSync(snapshot.cwd),false);
 } finally { rmSync(root,{recursive:true,force:true}); }
});
