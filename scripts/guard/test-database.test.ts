import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardTestDatabase } from './test-database.mjs';
export const fixture = { APP_ENV: 'test', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic', SUPABASE_DB_URL: 'postgresql://postgres:synthetic@127.0.0.1:54322/postgres' };
test('guard accepts only explicit local development/test targets by default', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) for (const APP_ENV of ['test', 'development']) {
    assert.doesNotThrow(() => guardTestDatabase({ ...fixture, APP_ENV, NEXT_PUBLIC_SUPABASE_URL: `http://${host}:54321`, SUPABASE_DB_URL: `postgresql://postgres@${host}:54322/postgres` }));
  }
});
test('guard fails closed for missing inputs and production mode', () => {
  for (const name of Object.keys(fixture)) assert.throws(() => guardTestDatabase({ ...fixture, [name]: '' }));
  assert.throws(() => guardTestDatabase({ ...fixture, APP_ENV: 'production' }));
});
test('remote, Supabase, pooler and deceptive loopback hosts refused unless exactly allowlisted', () => {
  for (const host of ['project.supabase.co', 'project.supabase.com', 'aws.pooler.supabase.com', 'pooler.example.test', 'localhost.example.test', '127.0.0.2']) {
    const env = { ...fixture, SUPABASE_DB_URL: `postgresql://postgres:secret@${host}/postgres` };
    assert.throws(() => guardTestDatabase(env), error => !String(error).includes('secret'));
    assert.doesNotThrow(() => guardTestDatabase({ ...env, ALLOW_REMOTE_TEST_DB_HOSTS: host }));
    assert.throws(() => guardTestDatabase({ ...env, ALLOW_REMOTE_TEST_DB_HOSTS: host }, { localOnly: true }));
    assert.throws(() => guardTestDatabase({ ...env, ALLOW_REMOTE_TEST_DB_HOSTS: '*.supabase.co,example.test' }));
  }
});
test('both URLs must be guarded; unsafe protocols, query options, credentials in API URL refused', () => {
  for (const NEXT_PUBLIC_SUPABASE_URL of ['https://project.supabase.co', 'file:///tmp/test', 'http://secret:secret@localhost', 'http://localhost?host=evil']) assert.throws(() => guardTestDatabase({ ...fixture, NEXT_PUBLIC_SUPABASE_URL }));
  for (const SUPABASE_DB_URL of ['http://localhost', 'postgres://localhost/postgres?host=evil', 'bad']) assert.throws(() => guardTestDatabase({ ...fixture, SUPABASE_DB_URL }));
});
