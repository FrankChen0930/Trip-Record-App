import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDeployEnv, assertDeployEnv } from './index.ts';
const preview = { VERCEL_ENV: 'preview', TRIP_RECORD_EXPECTED_ENV: 'staging', NEXT_PUBLIC_SUPABASE_URL: 'https://demo-stage.supabase.co', R2_BUCKET: 'trip-photos-staging', TRIP_RECORD_ALLOWED_SUPABASE_REFS: 'demo-stage', TRIP_RECORD_FORBIDDEN_SUPABASE_REFS: 'demo-prod' };
test('preview requires staging ref, bucket, deployment expectation and explicit lists', () => {
  assert.equal(validateDeployEnv(preview).ok, true);
  for (const patch of [
    { NEXT_PUBLIC_SUPABASE_URL: 'https://demo-prod.supabase.co', TRIP_RECORD_ALLOWED_SUPABASE_REFS: 'demo-prod' },
    { R2_BUCKET: 'trip-photos' }, { TRIP_RECORD_EXPECTED_ENV: 'production' },
    { TRIP_RECORD_ALLOWED_SUPABASE_REFS: '' }, { TRIP_RECORD_FORBIDDEN_SUPABASE_REFS: '' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://demo-stage.supabase.co/path' },
    { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' },
  ]) assert.equal(validateDeployEnv({ ...preview, ...patch }).ok, false);
});
test('production requires production expectation, bucket and confirmed production ref', () => {
  const production = { ...preview, VERCEL_ENV: 'production', TRIP_RECORD_EXPECTED_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://demo-prod.supabase.co', R2_BUCKET: 'trip-photos', TRIP_RECORD_ALLOWED_SUPABASE_REFS: 'demo-prod' };
  assert.equal(validateDeployEnv(production).ok, true);
  for (const patch of [{ TRIP_RECORD_EXPECTED_ENV: 'staging' }, { R2_BUCKET: 'trip-photos-staging' }, { NEXT_PUBLIC_SUPABASE_URL: preview.NEXT_PUBLIC_SUPABASE_URL, TRIP_RECORD_ALLOWED_SUPABASE_REFS: 'demo-stage' }]) assert.equal(validateDeployEnv({ ...production, ...patch }).ok, false);
});
test('development denies production even when incorrectly allowlisted; local mock allowed', () => {
  const dev = { ...preview, VERCEL_ENV: 'development', TRIP_RECORD_EXPECTED_ENV: 'development', R2_BUCKET: '', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' };
  assert.equal(validateDeployEnv(dev).ok, true);
  assert.equal(validateDeployEnv({ ...dev, NEXT_PUBLIC_SUPABASE_URL: 'https://demo-prod.supabase.co', TRIP_RECORD_ALLOWED_SUPABASE_REFS: 'demo-prod' }).ok, false);
  assert.throws(() => assertDeployEnv({ ...dev, R2_BUCKET: 'trip-photos' }), /^Error: FAIL R2_BUCKET$/);
});
