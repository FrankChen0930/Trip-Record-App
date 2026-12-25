import { backupOptions } from './cli-options.mjs';
import { fstatSync, writeSync, realpathSync } from 'node:fs';
import { relative, isAbsolute } from 'node:path';
import { credentials, configure, entry, refuse, required, repoRoot } from './common.mjs';
export async function main() {
  const args=backupOptions('config-cli');
  // Internal NUL-delimited private fd into lib.sh. Never invoked as an operator command.
  const fd=fstatSync(3),path=realpathSync('/proc/self/fd/3'),rel=relative(repoRoot,path);
  if (!fd.isFile() || fd.uid!==process.getuid() || (fd.mode & 0o077) || (rel!== '..' && !rel.startsWith('../') && !isAbsolute(rel))) refuse('Internal helper requires private fd 3 outside repository');
  if (!args.shell) refuse('Internal helper requires --shell');
  const env=await credentials(args.config);
  required(env,['BACKUP_ROOT']);
  await configure(args);
  for (const key of ['BACKUP_ROOT','DB_HOST','DB_USER','DB_PORT','DB_NAME','DB_CA_PATH']) writeSync(3,Buffer.from((env[key] || '')+'\0'));
}
entry(import.meta,main);
