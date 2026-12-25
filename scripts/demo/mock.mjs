import { main } from './launcher.ts';
main().catch(error => { console.error(error.message); process.exitCode = 1; });
