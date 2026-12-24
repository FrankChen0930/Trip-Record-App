import { cli, dryRun, entry, privateDir, diskBudget, numberOption } from './common.mjs';
export async function main() {
  const args = cli({ 'estimated-bytes': { type:'string', default:'0' } });
  if (dryRun(args,'capacity preflight; supply --max-bytes and --host-drive-free-gb if PowerShell unavailable')) return;
  await privateDir(args.target);
  const result = await diskBudget(args, numberOption(args['estimated-bytes'],'--estimated-bytes',{ integer:true }));
  console.log(JSON.stringify({state:'tool ready',...result},null,2));
}
entry(import.meta,main);
