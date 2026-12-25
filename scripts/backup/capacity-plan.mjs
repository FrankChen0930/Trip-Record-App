import { backupOptions } from './cli-options.mjs';
import { configure, entry, readJson, planCapacity, guardedBudget, dryRun } from './common.mjs';
import { inventory } from './objects.mjs';
export async function main() {
  const args=backupOptions('capacity-plan');
  if (dryRun(args,'aggregate capacity planning')) return;
  await configure(args);
  const m=await readJson(args.manifest); const checked=inventory(m.objects,m.provider,m.bucket);
  const plan=planCapacity(checked.bytes,checked.count);
  await guardedBudget(args,plan.total_bytes);
  console.log(JSON.stringify({...plan,status:'capacity sufficient'}));
}
entry(import.meta,main);
