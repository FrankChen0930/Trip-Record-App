import { main } from './cli.mjs';
process.exitCode = await main('reset', process.argv.slice(2), process.env);
