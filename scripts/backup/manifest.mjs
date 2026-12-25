import { backupOptions } from './cli-options.mjs';
import { readdir, lstat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { dryRun, entry, writeJson, refuse, configure } from './common.mjs';
import { hashFile } from './objects.mjs';
export async function buildManifest(root, excluded = ['sha256-manifest.json']) {
  const files=[];
  async function walk(path) {
    for (const dirent of (await readdir(path,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
      const full=join(path,dirent.name); const key=relative(root,full).split('\\').join('/');
      if (excluded.includes(key)) continue;
      const s=await lstat(full);
      if (s.isSymbolicLink()) refuse('Manifest refuses symlinks');
      if (s.isDirectory()) await walk(full);
      else if (s.isFile()) {
        if (/\.(part|partial)$/.test(key)) refuse('Incomplete .part file in backup');
        files.push({path:key,size:s.size,sha256:await hashFile(full)});
      } else refuse('Manifest refuses special files');
    }
  }
  await walk(root); return {version:1,algorithm:'sha256',files,count:files.length,bytes:files.reduce((n,f)=>n+f.size,0)};
}
export async function main() {
  const args=backupOptions('manifest'); if (dryRun(args,'SHA-256 manifest of completed backup files; credentials not required')) return;
  await configure(args);
  const root=resolve(args.target); const manifest=await buildManifest(root);
  await writeJson(join(root,'sha256-manifest.json'),manifest);
  console.log(JSON.stringify({state:'manifest created',files:manifest.count,bytes:manifest.bytes}));
}
entry(import.meta,main);
