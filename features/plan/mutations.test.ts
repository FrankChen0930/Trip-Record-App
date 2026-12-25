import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as boundary from '../auth/sessionBoundary.ts';
import { updateTripWithVersion } from '../trips/updateTrip.ts';
import { requireMutationRows } from '../../lib/mutationResult.ts';

function loadModule(path: string, dependencies: Record<string, unknown>) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports: Record<string, (...args: never[]) => unknown> = {};
  new Function('require', 'exports', outputText)((name: string) => {
    if (name === '@/features/trips/updateTrip') return { updateTripWithVersion };
    if (name === '@/features/auth/sessionBoundary') return boundary;
    if (name === '@/features/auth/useSessionMutation') return { useSessionMutation: (dependencies['@tanstack/react-query'] as { useMutation: unknown }).useMutation };
    if (name === '@/lib/featureFlags') return dependencies[name] ?? { RECYCLE_BIN: false };
    if (name === '@/features/recycle/api') return dependencies[name] ?? { recycleRemove: () => assert.fail('flag-off must retain legacy route') };
    assert.ok(name in dependencies, `Unexpected dependency ${name}`);
    return dependencies[name];
  }, exports);
  return exports;
}

test('R3-8: every plan mutation requests affected IDs from PostgREST', async () => {
  const query = {
    update: () => query, delete: () => query, insert: () => query, eq: () => query,
    select: (columns: string) => { assert.equal(columns, 'id'); return { single: () => ({ data: { id: 'synthetic' }, error: null }), data: [{ id: 'synthetic' }], error: null }; },
  };
  const { planApi } = loadModule('./api.ts', { '@/lib/supabase/client': { supabase: { from: () => query } } }) as unknown as { planApi: Record<string, (...args: unknown[]) => Promise<{ data?: unknown }>> };
  const args: Record<string, unknown[]> = {
    insertItinerary: [{}], updateItinerary: ['item', {}], removeItinerary: ['item'],
    addBucket: [{}], updateBucket: ['bucket', {}], removeBucket: ['bucket'],
    setTripDefaultTransport: ['trip', '步行'], updateAllItineraryTransport: ['trip', '步行'],
    insertAccommodation: [{}], updateAccommodation: ['accommodation', {}],
  };
  for (const [name, values] of Object.entries(args)) {
    assert.ok((await planApi[name](...values)).data, `${name} must return affected IDs`);
  }
});

test('R3-8: plan mutations reject zero affected rows after permission loss', async () => {
  const planApi = new Proxy({}, { get: () => async () => ({ data: [], error: null }) });
  const hooks = loadModule('./hooks/usePlanMutations.ts', {
    '@tanstack/react-query': { useQueryClient: () => ({}), useMutation: (options: unknown) => options },
    '../api': { planApi }, '@/lib/mutationResult': { requireMutationRows },
  });
  const args: Record<string, unknown> = {
    useAssignBucket: { bucketItem: { id: 'bucket' } }, useInsertItinerary: {},
    useSetDefaultTransport: { transport: '步行', applyToExisting: true }, useMoveItinerary: { id: 'item' },
    useUnassignItinerary: { id: 'item' }, useUpdateItineraryItem: { id: 'item', data: {} },
    useUpdateBucketItem: { id: 'bucket', data: {} }, useRemoveBucketItem: 'bucket',
    useRemoveItinerary: 'item', useAddBucket: {}, useAddBucketPlace: {},
    useUpdateBucketPlace: { id: 'bucket' }, useSaveAccommodation: { id: 'accommodation' },
  };
  for (const [hook, vars] of Object.entries(args)) {
    const options = hooks[hook]('trip' as never) as { mutationFn: (vars: unknown) => Promise<unknown> };
    await assert.rejects(options.mutationFn(vars), /權限/, hook);
  }
});

test('R3-8: denied itinerary deletion has a user-visible error handler', () => {
  const page = readFileSync(new URL('../../app/trip/[id]/plan/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /removeItinerary\.mutate\(id,\s*\{\s*onError:[\s\S]*?toast\(/);
});

test('R3-8: transport bulk update cannot report success when the batch returns an error', async () => {
  const hooks = loadModule('./hooks/usePlanMutations.ts', {
    '@tanstack/react-query': { useQueryClient: () => ({}), useMutation: (options: unknown) => options },
    '../api': { planApi: {
      setTripDefaultTransport: async () => ({ data: [{ id: 'trip' }], error: null }),
      updateAllItineraryTransport: async () => ({ data: [], error: { message: '權限不足' } }),
    } }, '@/lib/mutationResult': { requireMutationRows },
  });
  const options = hooks.useSetDefaultTransport('trip' as never) as { mutationFn: (vars: unknown) => Promise<unknown> };
  await assert.rejects(options.mutationFn({ transport: '步行', applyToExisting: true }), /權限/);
  await assert.doesNotReject(options.mutationFn({ transport: '步行', applyToExisting: false }));
});

test('R3-8: failed bucket removal compensates the insert and rejects the assignment', async () => {
  let insertedPresent = false;
  const hooks = loadModule('./hooks/usePlanMutations.ts', {
    '@tanstack/react-query': { useQueryClient: () => ({}), useMutation: (options: unknown) => options },
    '../api': { planApi: {
      insertItinerary: async () => { insertedPresent = true; return { data: { id: 'new-item' }, error: null }; },
      removeBucket: async () => ({ data: [], error: null }),
      removeItinerary: async (id: string) => {
        assert.equal(id, 'new-item'); insertedPresent = false;
        return { data: [{ id }], error: null };
      },
    } }, '@/lib/mutationResult': { requireMutationRows },
  });
  const options = hooks.useAssignBucket('trip' as never) as { mutationFn: (vars: unknown) => Promise<unknown> };
  await assert.rejects(options.mutationFn({ bucketItem: { id: 'bucket', title: '合成景點' }, day: 1, time: '09:00' }), /權限/);
  assert.equal(insertedPresent, false);
});


test('R4-5 transport batch accepts zero or many rows, propagates errors and still rejects a missing trip', async () => {
  let tripResult = { data: [{ id: 'trip' }], error: null as null | { message: string } };
  let batchResult = { data: [] as { id: string }[], error: null as null | { message: string } };
  const hooks = loadModule('./hooks/usePlanMutations.ts', {
    '@tanstack/react-query': { useQueryClient: () => ({}), useMutation: (options: unknown) => options },
    '../api': { planApi: {
      setTripDefaultTransport: async () => tripResult,
      updateAllItineraryTransport: async () => batchResult,
    } }, '@/lib/mutationResult': { requireMutationRows },
  });
  const options = hooks.useSetDefaultTransport('trip' as never) as { mutationFn: (vars: unknown) => Promise<unknown> };
  const vars = { transport: '步行', applyToExisting: true };
  await assert.doesNotReject(options.mutationFn(vars));
  batchResult = { data: [{ id: 'item-a' }, { id: 'item-b' }], error: null };
  await assert.doesNotReject(options.mutationFn(vars));
  batchResult = { data: [], error: { message: 'batch denied' } };
  await assert.rejects(options.mutationFn(vars), /batch denied/);
  tripResult = { data: [], error: null };
  batchResult = { data: [], error: null };
  await assert.rejects(options.mutationFn(vars), /權限/);
});

test('B02 returning a linked placement deletes only that relation and rejects permission loss', async () => {
  const calls: string[] = [];
  let denied = false;
  const hooks = loadModule('./hooks/usePlanMutations.ts', {
    '@tanstack/react-query': { useQueryClient: () => ({}), useMutation: (options: unknown) => options },
    '../api': { planApi: {
      addBucket: () => assert.fail('original candidate must remain; never recreate it'),
      removeItinerary: async (id: string) => { calls.push(id); return {data: denied?[]:[{id}],error:null}; },
    } }, '@/lib/mutationResult': { requireMutationRows },
  });
  const options = hooks.useUnassignItinerary('demo-trip' as never) as { mutationFn: (item: unknown) => Promise<unknown> };
  const item = { id: 'demo-placement', candidate_id: 'demo-candidate', plan_id: 'demo-plan' };
  await options.mutationFn(item);
  assert.deepEqual(calls,['demo-placement']);
  denied=true;
  await assert.rejects(options.mutationFn(item),/權限/);
});


test('R13 flag-off new-trip placement uses the preserving RPC, propagates denial and never deletes the candidate', async () => {
  let denied = false;
  const calls: unknown[][] = [];
  const hooks = loadModule('./hooks/usePlanMutations.ts', {
    '@tanstack/react-query': { useQueryClient: () => ({}), useMutation: (options: unknown) => options },
    '../api': { planApi: {
      insertItinerary: () => assert.fail('new trips must use the atomic RPC'),
      removeBucket: () => assert.fail('candidate and dependent data must survive'),
      placeCandidate: async (...args: unknown[]) => { calls.push(args); return { data: denied ? null : { id: 'demo-placement' }, error: denied ? { message: '合成拒絕' } : null }; },
    } }, '@/lib/mutationResult': { requireMutationRows },
  });
  const options = hooks.useAssignBucket('demo-trip' as never, '步行' as never, { legacy_eligible: false, version: 7 } as never) as { mutationFn: (vars: unknown) => Promise<unknown> };
  const vars = { bucketItem: { id: 'demo-candidate' }, day: 1, time: '09:30' };
  await options.mutationFn(vars);
  assert.deepEqual(calls, [['demo-trip', 'demo-candidate', 1, '09:30', 7]]);
  denied = true;
  await assert.rejects(options.mutationFn(vars), /合成拒絕/);
});


test('R13 placement API calls the versioned RPC without a destructive fallback', async () => {
  const calls: unknown[][] = [];
  const { planApi } = loadModule('./api.ts', { '@/lib/supabase/client': { supabase: {
    from: () => assert.fail('placement must not insert then delete'),
    rpc: async (...args: unknown[]) => { calls.push(args); return { data: { id: 'demo-placement' }, error: null }; },
  } } }) as unknown as { planApi: { placeCandidate: (...args: unknown[]) => Promise<unknown> } };
  await planApi.placeCandidate('demo-trip', 'demo-candidate', 1, '09:30', 7);
  assert.deepEqual(calls, [['app_pretrip_write', { p_trip: 'demo-trip', p_action: 'place', p_data: { candidateId: 'demo-candidate', day: 1, time: '09:30' }, p_expected_version: 7 }]]);
});


test('C08 flag-on plan deletion routes both entities through recycle RPC adapter', async () => {
  const calls: unknown[][] = [];
  const { planApi } = loadModule('./api.ts', {
    '@/lib/featureFlags': { RECYCLE_BIN: true },
    '@/features/recycle/api': { recycleRemove: async (...args: unknown[]) => { calls.push(args); return {data:[{id:args[1]}],error:null}; } },
    '@/lib/supabase/client': { supabase: { from: () => assert.fail('C08 must not issue DELETE with RETURNING') } },
  }) as unknown as {planApi:{removeItinerary:(id:string)=>Promise<unknown>;removeBucket:(id:string)=>Promise<unknown>}};
  await planApi.removeItinerary('item');await planApi.removeBucket('candidate');
  assert.deepEqual(calls,[['itinerary','item'],['candidate','candidate']]);
});
