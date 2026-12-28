import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

test('ai-connect scripts do not shadow Node process or built-in globals (no p required)', async () => {
 const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [{
   files: ['**/*.mjs'],
   languageOptions: { globals: { process: 'readonly' } },
   rules: { 'no-shadow': ['error', { builtinGlobals: true }] },
  }],
 });
 const results = await eslint.lintFiles(fileURLToPath(new URL('./*.mjs', import.meta.url)));
 const diagnostics = results.flatMap(result => result.messages.map(message => ({
  file: result.filePath,
  line: message.line,
  rule: message.ruleId,
  message: message.message,
 })));
 assert.deepEqual(diagnostics, []);
});
