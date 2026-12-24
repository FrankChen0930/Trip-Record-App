import { entry, refuse } from './common.mjs';
export async function main() {
  if (process.argv.includes('--dry-run')) { console.log('DRY RUN / OFFLINE: retired legacy entrypoint. No credentials loaded, no network or files written.'); return; }
  refuse('Use the streaming verify/reconcile/drill shell commands with tty passphrase');
}
entry(import.meta,main);
