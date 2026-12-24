import { resolve, join } from 'node:path';
import { lstat, realpath } from 'node:fs/promises';
import { cli, dryRun, entry, readJson, safeKey, refuse } from './common.mjs';
import { buildManifest } from './manifest.mjs';
import { hashFile, inventory } from './objects.mjs';
export async function verifyManifest(root, manifest) {
  if (manifest.version !== 1 || manifest.algorithm !== 'sha256' || !Array.isArray(manifest.files)) refuse('Checksum manifest invalid');
  const actual=await buildManifest(root);
  const expected=new Map(); let bytes=0;
  for (const file of manifest.files) {
    safeKey(file.path);
    if (expected.has(file.path) || !Number.isSafeInteger(file.size) || file.size < 0 || !/^[a-f0-9]{64}$/.test(file.sha256)) refuse('Checksum manifest entry invalid');
    expected.set(file.path,file); bytes+=file.size;
  }
  if (manifest.count !== expected.size || manifest.bytes !== bytes || actual.files.length !== expected.size) refuse('Checksum manifest count/size mismatch');
  for (const file of actual.files) {
    const wanted=expected.get(file.path);
    if (!wanted || file.size !== wanted.size || file.sha256 !== wanted.sha256) refuse('Backup checksum mismatch');
  }
  return {files:actual.count,bytes:actual.bytes};
}
export function compareRowCounts(expected, actual) {
  if (!expected || !actual || Object.keys(expected).length !== Object.keys(actual).length) refuse('Row count tables mismatch');
  for (const table of Object.keys(expected)) if (String(expected[table]) !== String(actual[table])) refuse('Row count mismatch');
  return Object.keys(expected).length;
}
export async function compareObjects(root, manifest) {
  const checked=inventory(manifest.objects,manifest.provider,manifest.bucket);
  if (checked.count !== manifest.count || checked.bytes !== manifest.bytes) refuse('Object inventory totals mismatch');
  for (const object of manifest.objects) {
    const path=resolve(root,safeKey(object.key));
    const actual=await realpath(path); const base=await realpath(root);
    if (!actual.startsWith(base+'/') || (await lstat(path)).isSymbolicLink()) refuse('Object escaped backup root');
    const s=await lstat(path); if (!s.isFile() || s.size !== object.size) refuse('Object count/size mismatch');
    const md5=(await import('./objects.mjs')).singlePartMd5(object.etag);
    if (md5 && await hashFile(path,'md5') !== md5) refuse('Object MD5 mismatch');
  }
  return {count:checked.count,bytes:checked.bytes};
}
export async function main() {
  const args=cli({'objects-manifest':{type:'string'},'objects-root':{type:'string'},'expected-rows':{type:'string'},'actual-rows':{type:'string'}});
  if (dryRun(args,'verify SHA-256 set + optional inventory counts/object sizes/MD5 + optional row count comparison')) return;
  const result=await verifyManifest(args.target,await readJson(join(args.target,'sha256-manifest.json')));
  if (args['objects-manifest']) {
    if (!args['objects-root']) refuse('--objects-root required');
    result.objects=await compareObjects(args['objects-root'],await readJson(args['objects-manifest']));
  }
  if (args['expected-rows'] || args['actual-rows']) {
    if (!args['expected-rows'] || !args['actual-rows']) refuse('Both row count files required');
    const expected=await readJson(args['expected-rows']); const actual=await readJson(args['actual-rows']);
    result.tables=compareRowCounts(expected.tables,actual.tables);
  }
  console.log(JSON.stringify({state:'integrity verified',...result,restore_verified:false}));
}
entry(import.meta,main);
