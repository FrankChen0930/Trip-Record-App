import { main } from './cli.mjs';
process.exitCode = await main('health', process.argv.slice(2), process.env);
