import { backupOptions } from './cli-options.mjs';
import { dryRun, entry, configure, guardedBudget, numberOption } from './common.mjs';
export async function main() {
  const args=backupOptions('preflight');
  if (dryRun(args,'capacity preflight against mounted /mnt/d with 50 GiB reserve')) return;
  await configure(args);
  const bytes=numberOption(args['estimated-bytes'],'--estimated-bytes',{integer:true,min:1});
  await guardedBudget(args,bytes);
  console.log(JSON.stringify({planned_bytes:bytes,status:'capacity sufficient',reserve_gib:50}));
}
entry(import.meta,main);
