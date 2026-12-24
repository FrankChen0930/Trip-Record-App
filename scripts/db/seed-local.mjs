import { runLocal } from './local-command.mjs';
try { runLocal('seed'); } catch (error) { console.error(error.message); process.exitCode = 1; }
