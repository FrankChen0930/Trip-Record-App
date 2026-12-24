import { randomBytes } from 'node:crypto';
import { lstat, open, rm, readdir, mkdtemp, chmod } from 'node:fs/promises';
import { join, resolve, dirname, basename } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { cli, dryRun, entry, privateDir, cleanToolEnv, refuse, atomicReplace, limits, diskBudget } from './common.mjs';
export const defaultPassphrase=()=>join(homedir(),'.config/trip-record-backup/passphrase');
export async function passphraseFile(path, create = false) {
  if (create) {
    await privateDir(dirname(path));
    try {
      const handle=await open(path,'wx',0o600);
      try { await handle.writeFile(randomBytes(32).toString('base64')+'\n'); } finally { await handle.close(); }
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const s=await lstat(path);
  if (!s.isFile() || s.isSymbolicLink() || (s.mode & 0o077) || s.size < 32 || s.size > 1024) refuse('Passphrase file must be a private regular file (mode 600)');
  return path;
}
export async function encryptDirectory(input, output, passphrase, args) {
  const root=resolve(input); const out=resolve(output);
  if (out === root || out.startsWith(root+'/')) refuse('Encrypted output must be outside input directory');
  for (const command of ['gpg','tar']) {
    const probe=spawnSync(command,['--version'],{env:cleanToolEnv(),stdio:'ignore'});
    if (probe.error || probe.status !== 0) refuse(`${command}: required`);
  }
  const {buildManifest}=await import('./manifest.mjs');
  const manifest=await buildManifest(root,[]); // Includes sha256-manifest.json; refuses symlinks and partial files.
  const max=limits(args).maxBytes;
  const estimate=manifest.bytes + manifest.count*2048 + 1024*1024;
  if (estimate*2 > max) refuse('Encryption needs capacity for tar + ciphertext (increase --max-bytes)');
  await privateDir(dirname(out));
  const budgetArgs={...args,target:dirname(out)}; await diskBudget(budgetArgs,estimate*2);
  if ((await readdir(dirname(out))).includes(basename(out))) refuse('Encrypted output already exists');
  const work=await mkdtemp(join(dirname(out),'.trip-encrypt-')); await chmod(work,0o700);
  const archive=join(work,'archive.tar'); const part=join(work,'encrypted.gpg');
  const archiveHandle=await open(archive,'wx',0o600); await archiveHandle.close();
  const gnupg=join(work,'gnupg'); await privateDir(gnupg);
  // Backup directories must contain only normal files. --format=ustar helps safe extraction.
  try {
    const tar=spawnSync('tar',['--format=ustar','-cf',archive,'-C',root,'.'],{env:cleanToolEnv(),stdio:'ignore'});
    if (tar.error || tar.status !== 0) refuse('Archive creation failed');
    const result=spawnSync('gpg',['--homedir',gnupg,'--batch','--yes','--pinentry-mode','loopback','--passphrase-file',passphrase,'--symmetric','--cipher-algo','AES256','--output',part,archive],{env:cleanToolEnv(),stdio:'ignore'});
    if (result.error || result.status !== 0) refuse('Encryption failed');
    await chmod(part,0o600); await atomicReplace(part,out);
  } finally { await rm(work,{recursive:true,force:true}); }
}
export async function main() {
  const args=cli({input:{type:'string'},output:{type:'string'},'passphrase-file':{type:'string'}});
  if (dryRun(args,'gpg AES256 symmetric encryption; generates a 32-byte base64 passphrase only for live invocation')) return;
  if (!args.input || !args.output) refuse('--input directory and --output file.gpg required');
  const passphrase=await passphraseFile(args['passphrase-file'] ?? defaultPassphrase(),true);
  console.log(`Passphrase file: ${passphrase}. Store a separate copy in your password manager before relying on this backup.`);
  await encryptDirectory(args.input,args.output,passphrase,args);
  console.log('Encryption completed; recoverability still requires a restore drill.');
}
entry(import.meta,main);
