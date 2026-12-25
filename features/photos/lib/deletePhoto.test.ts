import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deletePhoto } from './deletePhoto.ts';

const photoId = '00000000-0000-4000-8000-000000000001';
const original = 'trips/trip-a/day1/photo.JPG';
const thumbnail = 'trips/trip-a/day1/photo_thumb.webp';

function fake(options: { shared?: unknown; rpcError?: unknown; r2Error?: boolean; deleteError?: boolean; removedCount?: number } = {}) {
  const { rpcError = null, r2Error = false, deleteError = false, removedCount = 1 } = options;
  const shared = Object.hasOwn(options, 'shared') ? options.shared : false;
  const state = { rowPresent: true, objects: new Set([original, thumbnail]), rpcCalls: [] as unknown[] };
  const client = {
    rpc: async (name: string, args: unknown) => {
      state.rpcCalls.push([name, args]);
      return { data: shared, error: rpcError };
    },
    from: () => {
      let deleting = false;
      const query = {
        delete: () => { deleting = true; return query; },
        eq: () => deleting ? query : Promise.resolve({ data: [{ id: photoId }], error: null }),
        select: () => {
          if (!deleting) return query;
          if (!deleteError && removedCount === 1) state.rowPresent = false;
          return Promise.resolve({ data: Array.from({ length: removedCount }, () => ({ id: photoId })), error: deleteError ? {} : null });
        },
      };
      return query;
    },
  };
  const run = (keys = [original, thumbnail]) => deletePhoto(client as never, photoId, keys, async key => {
    if (r2Error) throw new Error('synthetic R2 failure');
    state.objects.delete(key);
  });
  return { state, run };
}

test('R3-6: hidden original or thumbnail references preserve all objects and remove the authorized row', async () => {
  for (const reference of ['hidden cross-group original', 'thumbnail alias']) {
    const { state, run } = fake({ shared: true });
    assert.equal(await run(), null, reference);
    assert.equal(state.rowPresent, false, reference);
    assert.deepEqual([...state.objects], [original, thumbnail], reference);
    assert.deepEqual(state.rpcCalls, [['app_photo_object_shared', { p_photo: photoId }]], reference);
  }
});

test('R3-6: only an explicit unshared RPC result permits deleting original and thumbnail', async () => {
  const { state, run } = fake();
  assert.equal(await run(), null);
  assert.equal(state.rowPresent, false);
  assert.equal(state.objects.size, 0);
  assert.deepEqual(state.rpcCalls, [['app_photo_object_shared', { p_photo: photoId }]]);
});

test('R3-6: RPC errors, missing RPC and malformed results fail closed without deleting objects or row', async () => {
  for (const options of [
    { rpcError: { code: 'PGRST202' } },
    { rpcError: { code: '42501' } },
    ...[null, undefined, 0, 'false', [], {}].map(shared => ({ shared })),
  ]) {
    const { state, run } = fake(options);
    assert.deepEqual(await run(), { code: 'PHOTO_REFERENCE_CHECK_FAILED', status: 503 });
    assert.equal(state.rowPresent, true);
    assert.deepEqual([...state.objects], [original, thumbnail]);
  }
});

test('R12: R2 cleanup failure retains objects after the authorized DB deletion', async () => {
  const { state, run } = fake({ r2Error: true });
  await assert.rejects(run(), /synthetic R2 failure/);
  assert.equal(state.rowPresent, false);
  assert.deepEqual([...state.objects], [original, thumbnail]);
});

test('R3-6: row deletion errors and zero affected rows never report success', async () => {
  for (const options of [{ deleteError: true }, { removedCount: 0 }]) {
    const { state, run } = fake({ ...options, shared: true });
    assert.deepEqual(await run(), { code: 'PHOTO_DELETE_FAILED', status: 409 });
    assert.equal(state.rowPresent, true);
    assert.deepEqual([...state.objects], [original, thumbnail]);
  }
});

test('R3-6: external photo deletion removes only its row', async () => {
  const { state, run } = fake({ rpcError: {} });
  assert.equal(await run([]), null);
  assert.equal(state.rowPresent, false);
  assert.deepEqual(state.rpcCalls, []);
  assert.deepEqual([...state.objects], [original, thumbnail]);
});


test('R12: DB denial never removes unshared objects', async () => {
  for (const options of [{ deleteError: true }, { removedCount: 0 }]) {
    const { state, run } = fake(options);
    assert.deepEqual(await run(), { code: 'PHOTO_DELETE_FAILED', status: 409 });
    assert.deepEqual([...state.objects], [original, thumbnail]);
  }
});
