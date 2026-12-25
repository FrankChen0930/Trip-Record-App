import { main } from './cli.mjs';
process.exitCode = await main('seed', process.argv.slice(2), process.env);
