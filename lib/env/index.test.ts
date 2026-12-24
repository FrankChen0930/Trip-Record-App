import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifySupabaseUrl, validateEnv, parseEnv } from './index.ts';
const local = { APP_ENV: 'test', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic' };
test('URL classification rejects malformed URLs and separates loopback from remote', () => {
  for (const value of ['http://127.0.0.1:54321', 'http://localhost', 'http://[::1]']) assert.equal(classifySupabaseUrl(value), 'local');
  for (const value of ['https://project.supabase.co', 'http://localhost.example.test']) assert.equal(classifySupabaseUrl(value), 'remote');
  for (const value of ['', 'not-url', 'file:///tmp/test', 'https://user:secret@example.test']) assert.equal(classifySupabaseUrl(value), 'invalid');
});
test('validation requires explicit environment, names only, and loopback for tests', () => {
  assert.equal(validateEnv(local, 'test').ok, true);
  assert.equal(validateEnv({ ...local, APP_ENV: 'production' }, 'test').ok, false);
  assert.deepEqual(validateEnv({}, 'test').missing, ['APP_ENV', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY']);
  const result = validateEnv({ ...local, NEXT_PUBLIC_SUPABASE_URL: 'https://secret.example.test' }, 'test');
  assert.equal(result.ok, false);
  assert.ok(!JSON.stringify(result).includes('secret'));
});
test('production requires external service names and permits remote Supabase', () => {
  const result = validateEnv({ ...local, APP_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co' }, 'production');
  assert.ok(result.missing.includes('R2_SECRET_ACCESS_KEY'));
  assert.equal(result.supabase, 'remote');
  assert.deepEqual(result.invalid, []);
});

test('parse normalizes explicit values and errors expose names only', () => {
  assert.equal(parseEnv({ ...local, NEXT_PUBLIC_SUPABASE_ANON_KEY: ' synthetic ' }, 'test').values.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'synthetic');
  assert.throws(() => parseEnv({ ...local, NEXT_PUBLIC_SUPABASE_URL: 'https://secret.example.test' }, 'test'), error => String(error).includes('NEXT_PUBLIC_SUPABASE_URL') && !String(error).includes('secret.example.test'));
});

test('private R2 production needs server credentials but never a public delivery URL',()=>{
  const env={...local,APP_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'https://synthetic.supabase.test',
    R2_ACCOUNT_ID:'synthetic',R2_ACCESS_KEY_ID:'synthetic',R2_SECRET_ACCESS_KEY:'synthetic',GOOGLE_PLACES_API_KEY:'synthetic'};
  assert.equal(validateEnv(env,'production').ok,true);
  assert.ok(!validateEnv(env,'production').missing.includes('NEXT_PUBLIC_R2_PUBLIC_URL'));
  assert.equal(validateEnv({...env,R2_SECRET_ACCESS_KEY:''},'production').ok,false);
});
