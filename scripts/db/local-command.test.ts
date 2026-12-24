import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runLocal } from './local-command.mjs';
const fixture={APP_ENV:'test',NEXT_PUBLIC_SUPABASE_URL:'http://localhost:54321',NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic',SUPABASE_DB_URL:'postgres://postgres:synthetic@localhost:54322/postgres'};
test('reset and seed entrypoint guard rejects missing/remote/mismatched targets before any command', () => {
  for (const action of ['reset','seed']) {
    assert.throws(()=>runLocal(action,{}),/APP_ENV/);
    assert.throws(()=>runLocal(action,{...fixture,APP_ENV:'production'}),/APP_ENV/);
    assert.throws(()=>runLocal(action,{...fixture,SUPABASE_DB_URL:'postgres://postgres@project.supabase.co/postgres',ALLOW_REMOTE_TEST_DB_HOSTS:'project.supabase.co'}),/host refused/);
    assert.throws(()=>runLocal(action,{...fixture,SUPABASE_DB_URL:'postgres://postgres@localhost:6543/other'}),/Target must match/);
    assert.throws(()=>runLocal(action,{...fixture,NEXT_PUBLIC_SUPABASE_URL:'http://localhost:9999'}),/Target must match/);
  }
});
