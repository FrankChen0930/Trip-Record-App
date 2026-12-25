import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeMediaWrite } from './mediaWrite.ts';

test('R12: media signing never reaches object work on locked, unknown or unavailable lifecycle', async () => {
  for (const data of [false, null, undefined, 'true', true]) {
    let objects = 0;
    const auth = { client: { rpc: async (name: string, args: unknown) => {
      assert.equal(name, 'app_trip_content_writable');
      assert.deepEqual(args, { p_trip: 'demo-trip', p_kind: 'trip_photos', p_op: 'INSERT' });
      return { data, error: null };
    } } };
    const run = async () => { await authorizeMediaWrite(auth as never, 'demo-trip', true); objects++; };
    if (data === true) await run(); else await assert.rejects(run());
    assert.equal(objects, data === true ? 1 : 0);
  }
  await assert.rejects(authorizeMediaWrite({ client: { rpc: async () => ({ error: {} }) } } as never, 'demo-trip', true));
});
