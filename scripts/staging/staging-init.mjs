import { main } from './cli.mjs';
process.exitCode = await main('init', process.argv.slice(2), process.env);
