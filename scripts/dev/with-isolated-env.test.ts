import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isolatedEnv } from './with-isolated-env.mjs';
test('every catalogued variable overrides parent credentials, including empty optional keys', () => {
  const template = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
  const names = [...template.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(m => m[1]);
  const parent = Object.fromEntries(names.map(name => [name, 'DO-NOT-INHERIT']));
  const env = isolatedEnv({ ...parent, AWS_PROFILE: 'secret', NODE_OPTIONS: '--require=dotenv/config' }, 'test');
  for (const name of names) { assert.ok(Object.hasOwn(env, name), name); assert.notEqual(env[name], parent[name], name); }
  assert.equal(env.GOOGLE_PLACES_API_KEY, '');
  assert.equal(env.R2_SECRET_ACCESS_KEY, '');
  assert.equal(env.NODE_OPTIONS, undefined);
  assert.equal(env.AWS_PROFILE, undefined);
  assert.throws(() => isolatedEnv({}, 'production'));
});
