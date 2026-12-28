// Run after integrating wt/launch-ai. Local files only; inspect diff and commit hashes.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { root } from './upgrade.mjs';
import { resolve } from 'node:path';
const path=resolve(root,'supabase/production/manifest.json');
const manifest=JSON.parse(await readFile(path,'utf8'));
for(const step of manifest.steps) {
  const content=await readFile(resolve(root,step.path));
  step.sha256=createHash('sha256').update(content).digest('hex');
  if(step.rollback) await readFile(resolve(root,step.rollback));
}
await writeFile(path,JSON.stringify(manifest,null,2)+'\n');
console.log('MANIFEST_SEALED: inspect diff and commit before rehearsal');
