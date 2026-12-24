import { spawnSync } from 'node:child_process';
import { chmod, rm, lstat, mkdtemp } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { cli, dryRun, entry, refuse, cleanToolEnv, privateDir, limits, diskBudget } from './common.mjs';
import { defaultPassphrase, passphraseFile } from './encrypt.mjs';
import { dumpFile } from './db-dump.mjs';
export async function decryptFile(input,output,passphrase,args) {
  await passphraseFile(passphrase,false);
  const probe=spawnSync('gpg',['--version'],{env:cleanToolEnv(),stdio:'ignore'});
  if (probe.error || probe.status !== 0) refuse('gpg: required');
  try { await lstat(output); refuse('Decryption output already exists'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await privateDir(dirname(output));
  const max=limits(args).maxBytes; await diskBudget({...args,target:dirname(output)},max);
  const work=await mkdtemp(join(dirname(output),'.trip-decrypt-')); await chmod(work,0o700);
  const gnupg=join(work,'gnupg'); await privateDir(gnupg);
  try {
    // Bounded stdout avoids unbounded decompression/disk growth and keeps plaintext mode 600.
    await dumpFile('gpg',['--homedir',gnupg,'--batch','--pinentry-mode','loopback','--passphrase-file',passphrase,'--decrypt',input],output,cleanToolEnv(),max);
    await chmod(output,0o600);
  } catch (error) { await rm(output+'.part',{force:true}); throw error; }
  finally { await rm(work,{recursive:true,force:true}); }
}
export async function main() {
  const args=cli({input:{type:'string'},output:{type:'string'},'passphrase-file':{type:'string'}});
  if (dryRun(args,'decrypt .gpg to a bounded private tar file; never generates a missing passphrase')) return;
  if (!args.input || !args.output) refuse('--input file.gpg and --output private.tar required');
  await decryptFile(args.input,args.output,args['passphrase-file'] ?? defaultPassphrase(),args);
  console.log('Decrypted archive ready; verify checksums in isolated scratch directory.');
}
entry(import.meta,main);
