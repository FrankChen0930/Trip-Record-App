import { entry, refuse } from './common.mjs';
export async function main() {
  if (process.argv.includes('--dry-run')) { console.log('DRY RUN / OFFLINE: retired legacy entrypoint. No credentials loaded, no network or files written.'); return; }
  refuse('Use bash scripts/backup/db-public-backup.sh backup --config FILE --max-bytes BYTES');
}
entry(import.meta,main);
