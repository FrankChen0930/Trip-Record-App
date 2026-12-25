import { backupOptions } from './cli-options.mjs';
import { join, dirname, resolve, relative } from 'node:path';
import { entry, writeJson, refuse, assertPrivate, readJson } from './common.mjs';
import { backupDirectories, encryptedSet, exists } from './backup-files.mjs';
export async function offsiteList(root) {
  const files=new Set();let sets=0;
  for(const dir of await backupDirectories(root)) {
    if(await exists(join(dir,'manifest.jsonl')) && await exists(join(dir,'summary.json'))) {
      const summary=await readJson(join(dir,'summary.json'));
      if(summary.readOnly!==true || !summary.generatedAt || !Number.isSafeInteger(summary.summary?.objects)) refuse('Incomplete inventory run');
      await assertPrivate(join(dir,'manifest.jsonl'));
      files.add(join(dir,'manifest.jsonl'));files.add(join(dir,'summary.json'));
    }
    const set=await encryptedSet(dir);if(!set) continue;
    sets++;for(const path of set.files) files.add(path);
    if(!set.database) {
      // Inventory lives beside the encrypted directory in the full media flow.
      for(const name of ['r2-inventory.json','storage-inventory.json']) {
        const path=join(dirname(dir),name);
        if(await exists(path)) {await assertPrivate(path);files.add(path);}
      }
    }
  }
  return {sets,files:[...files].sort(),note:'只列 ciphertext 與必要私人 metadata；不含明文媒體、SQL、設定或憑證。離站前另行驗證解密與還原。'};
}
export async function main() {
  const args=backupOptions('offsite-list');
  const root=args['backup-root']??process.env.BACKUP_ROOT;
  if(!root || !args.output) refuse('--backup-root and private --output required');
  const dest=resolve(args.output),rel=relative(resolve(root),dest);
  if(!rel || rel.startsWith('../') || rel==='..') refuse('Offsite list must be under BACKUP_ROOT');
  // Require an existing private output parent, with no symlink ancestors.
  let current=resolve(root);await assertPrivate(current,{directory:true});
  for(const part of relative(current,dirname(dest)).split('/').filter(Boolean)) {current=join(current,part);await assertPrivate(current,{directory:true});}
  const result=await offsiteList(root);
  if(args['dry-run']) {console.log(JSON.stringify({state:'dry_run_only',sets:result.sets,files:result.files.length}));return;}
  await writeJson(dest,result);
  console.log(JSON.stringify({state:'private_offsite_list_written',sets:result.sets,files:result.files.length}));
}
entry(import.meta,main);
