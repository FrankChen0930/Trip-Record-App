import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sanitizeDemoError} from './demo-errors.mjs';
test('demo diagnostics preserve failure detail and redact database/OAuth secrets',()=>{
 const secrets=['postgresql://user:secret@localhost/db','postgres://user:secret@host/db','short-code','short-token','short-refresh','a'.repeat(40),'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signature'];
 const result=sanitizeDemoError(new Error(`HTTP 403\n${secrets[0]} ${secrets[1]} code=${secrets[2]} token: ${secrets[3]} refresh_token=${secrets[4]} ${secrets[5]} ${secrets[6]} https://local/callback?code=private&state=hidden`));
 for(const secret of [...secrets,'private','hidden']) assert.ok(!result.includes(secret));
 assert.match(result,/HTTP 403/);assert.ok(!result.includes('\n'));
 assert.equal(sanitizeDemoError(null),'Unknown demo failure');
});

test('actual short codes and tokens are removed even from assertion diffs',()=>{
 const result=sanitizeDemoError(new Error('Expected actual s3cr3t to equal c0de'),new Set(['s3cr3t','c0de']));
 assert.equal(result,'Expected actual [REDACTED_SECRET] to equal [REDACTED_SECRET]');
});
