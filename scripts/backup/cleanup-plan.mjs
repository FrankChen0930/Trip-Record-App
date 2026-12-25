import { backupOptions } from './cli-options.mjs';
import { readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { entry, refuse, numberOption, safeKey } from './common.mjs';
import { backupDirectories, encryptedSet, plainFiles, exists, quote } from './backup-files.mjs';
import { hashFile } from './objects.mjs';
export async function cleanupPlan(root,{days,now=new Date(),config=join(homedir(),'.config/trip-record-backup/backup.env')}={}) {
  if(!Number.isFinite(days)||days<0||!Number.isFinite(now.getTime())) refuse('Invalid cleanup age');
  const result={state:'dry_run_only',directories:0,files:0,bytes:0,review_required:0,commands:[]};
  for(const dir of await backupDirectories(root)) {
    if(!/^(r2-objects|storage-objects)$/.test(dir.split('/').at(-1))) {
      // These dirs are intentionally not traversed by the metadata scanner.
      for(const name of ['r2-objects','storage-objects']) {
        const stage=join(dir,name);
        if(!await exists(stage)) continue;
        try {
          const plain=await plainFiles(stage);
          if(plain.newest>now.getTime()-days*86400000) continue;
          let matched;
          for(const sibling of await readdir(dirname(stage),{withFileTypes:true})) {
            if(!sibling.isDirectory() || sibling.name===name || !await exists(join(dir,sibling.name,'archive-manifest.json'))) continue;
            const set=await encryptedSet(join(dir,sibling.name));
            if(!set || set.database) continue;
            const objects=set.manifest.chunks.flatMap(chunk=>chunk.objects),expected=new Map();
            for(const object of objects) {
              safeKey(object.key);
              if(expected.has(object.key) || !Number.isSafeInteger(object.size) || object.size<0 || !/^[a-f0-9]{64}$/.test(object.sha256)) refuse('Invalid archive object');
              expected.set(object.key,object);
            }
            const originals=plain.files.filter(f=>!f.key.endsWith('.receipt.json'));
            if(originals.length!==expected.size || plain.files.some(f=>f.key.endsWith('.receipt.json') && !expected.has(f.key.slice(0,-13)))) continue;
            let same=true;
            for(const file of originals) {
              const object=expected.get(file.key);
              if(!object || object.size!==file.size || await hashFile(file.path)!==object.sha256) {same=false;break;}
            }
            if(same) {matched=set;break;}
          }
          if(!matched) {result.review_required++;continue;}
          result.directories++;result.files+=plain.files.length;result.bytes+=plain.files.reduce((sum,f)=>sum+f.size,0);
          result.commands.push(`bash scripts/backup/media-archive.sh verify --config ${quote(config)} --input ${quote(stage)} --remove-staging ${quote(matched.dir)}`);
        } catch {result.review_required++;}
      }
    }
  }
  return result;
}
export async function main() {
  const args=backupOptions('cleanup-plan');
  if(!args['dry-run']) refuse('Cleanup planner requires --dry-run; it never deletes');
  const result=await cleanupPlan(args['backup-root']??process.env.BACKUP_ROOT,{days:numberOption(args.days,'--days'),config:args.config});
  console.log(JSON.stringify(result));
}
entry(import.meta,main);
