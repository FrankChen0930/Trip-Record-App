import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDeployEnv } from './index.ts';
import { localAuthEnabled, assertLocalEnv } from './local.mjs';
const local = { NODE_ENV:'development', TRIP_RECORD_EXPECTED_ENV:'development', NEXT_PUBLIC_LOCAL_AUTH:'1', NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:55421', R2_BUCKET:'trip-photos-local', TRIP_RECORD_FORBIDDEN_SUPABASE_REFS:'demo-prod' };
test('deploy guard permits local synthetic login only for local development', () => {
  assert.equal(validateDeployEnv(local).ok,true);
  for (const patch of [{ NODE_ENV:'production' },{ VERCEL_ENV:'preview' },{ NEXT_PUBLIC_SUPABASE_URL:'https://demo-stage.supabase.co',TRIP_RECORD_ALLOWED_SUPABASE_REFS:'demo-stage' }]) {
    assert.ok(validateDeployEnv({...local,...patch}).invalid.includes('NEXT_PUBLIC_LOCAL_AUTH'));
    assert.throws(()=>assertLocalEnv({...local,...patch}),/NEXT_PUBLIC_LOCAL_AUTH/);
  }
  assert.equal(localAuthEnabled({...local,NEXT_PUBLIC_LOCAL_AUTH:'0'}),false);
});
test('S3 endpoint override cannot redirect a production R2 client or use another local port', () => {
  assertLocalEnv({...local,R2_ENDPOINT_OVERRIDE:'http://127.0.0.1:55421/storage/v1/s3'});
  for (const endpoint of ['https://demo.test/storage/v1/s3','http://127.0.0.1:55521/storage/v1/s3']) assert.throws(()=>assertLocalEnv({...local,R2_ENDPOINT_OVERRIDE:endpoint}),/R2_ENDPOINT_OVERRIDE/);
});
test('cloud deployment refuses mock services even with local auth disabled', () => {
  for (const scope of [{ VERCEL_ENV:'production' },{ VERCEL_ENV:'preview' },{ APP_ENV:'production' },{ TRIP_RECORD_EXPECTED_ENV:'production' }]) {
    for (const name of ['MOCK_EXTERNAL_SERVICES','NEXT_PUBLIC_MOCK_EXTERNAL_SERVICES']) {
      assert.throws(()=>assertLocalEnv({ ...scope,[name]:'true' }),new RegExp(name));
      assertLocalEnv({ ...scope,[name]:'false' });
    }
  }
});
