import { runLocal } from './local-command.mjs';
try { runLocal('reset'); } catch (error) { console.error(error.message); process.exitCode = 1; }
