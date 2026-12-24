import { open } from 'node:fs/promises';
import { entry, refuse, required, safeDestination, privateDir, pgConnection } from './common.mjs';
import { guardTestDatabase } from '../guard/test-database.mjs';
/** Extract only our USTAR regular files/directories; reject links, traversal and extensions. */
export async function extractSafeTar(archive,root,maxBytes) {
  const handle=await open(archive,'r');
  let offset=0,total=0;
  const names=new Set();
  try {
    const archiveSize=(await handle.stat()).size;
    while (offset+512 <= archiveSize) {
      const header=Buffer.alloc(512); await handle.read(header,0,512,offset); offset+=512;
      if (header.every(b=>b===0)) return {bytes:total,files:names.size};
      const string=(start,len)=>header.subarray(start,start+len).toString('utf8').replace(/\0.*$/s,'');
      const octal=(start,len)=>{const text=string(start,len).trim(); if (!/^[0-7]+$/.test(text)) refuse('Unsupported tar numeric field'); return parseInt(text,8);};
      const saved=octal(148,8); let sum=0; for(let i=0;i<512;i++) sum+=(i>=148 && i<156)?32:header[i];
      if (saved !== sum || !string(257,6).startsWith('ustar')) refuse('Invalid USTAR header');
      const size=octal(124,12); const type=String.fromCharCode(header[156] || 48);
      if (!['0','5'].includes(type)) refuse('Tar links, special files and extensions refused');
      let name=[string(345,155),string(0,100)].filter(Boolean).join('/').replace(/^\.\//,'').replace(/\/$/,'');
      if (name === '.' || name === '') { if (type !== '5' || size !== 0) refuse('Invalid tar root'); continue; }
      if (names.has(name)) refuse('Duplicate tar entry'); names.add(name);
      total+=size;
      if (!Number.isSafeInteger(total) || total > maxBytes || offset+size > archiveSize) refuse('Tar size exceeds extraction limit');
      const dest=await safeDestination(root,name);
      if (type === '5') { if (size !== 0) refuse('Invalid tar directory'); await privateDir(dest); }
      else {
        const output=await open(dest,'wx',0o600);
        try {
          let remaining=size, position=offset;
          while (remaining) {
            const chunk=Buffer.alloc(Math.min(65536,remaining));
            const {bytesRead}=await handle.read(chunk,0,chunk.length,position);
            if (!bytesRead) refuse('Truncated tar file');
            await output.writeFile(chunk.subarray(0,bytesRead));
            position+=bytesRead; remaining-=bytesRead;
          }
        } finally { await output.close(); }
      }
      offset+=Math.ceil(size/512)*512;
    }
    refuse('Tar end marker missing');
  } finally { await handle.close(); }
}
export function restoreTarget(env,appEnv) {
  required(env,['SUPABASE_DB_URL','BACKUP_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY']);
  guardTestDatabase({APP_ENV:appEnv,NEXT_PUBLIC_SUPABASE_URL:env.BACKUP_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY:env.SUPABASE_SERVICE_ROLE_KEY,SUPABASE_DB_URL:env.SUPABASE_DB_URL}, {localOnly:true});
  return pgConnection(env.SUPABASE_DB_URL);
}
export async function main() {
  if (process.argv.includes('--dry-run')) { console.log('DRY RUN / OFFLINE: retired legacy entrypoint. No credentials loaded, no network or files written.'); return; }
  refuse('Use bash scripts/backup/restore-drill.sh --config FILE --dump-dir DIR --max-bytes BYTES');
}
entry(import.meta,main);
