import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { QueryClient, MutationObserver } from '@tanstack/react-query';
import * as boundary from './sessionBoundary.ts';
import { requireMutationRows } from '../../lib/mutationResult.ts';

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function load(path: string, dependencies: Record<string, unknown> = {}) {
  const source = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const exports: Record<string, (...args: unknown[]) => unknown> = {};
  new Function('require', 'exports', 'process', source)((name: string) => {
    if (name === 'lucide-react' || name === '@/components/ui') return dependencies[name] ?? {};
    if (name === '@/lib/featureFlags') return { RECYCLE_BIN: false };
    if (name.includes('sessionBoundary')) return boundary;
    if (name === '@/lib/mutationResult') return { requireMutationRows };
    if (name in dependencies) return dependencies[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, exports, { env: { NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS: '1' } });
  return exports;
}
type Options = { mutationFn: (vars: unknown) => Promise<unknown>; onMutate: (vars: unknown) => Promise<unknown> };
const identity = boundary.createIdentityBoundary(() => boundary.resetSessionState());
const stubMutation = { useSessionMutation: (options: unknown) => options };
function hooks(path: string, api: Record<string, unknown>, extras: Record<string, unknown> = {}) {
  return load(path, {
    '@tanstack/react-query': { useQueryClient: () => ({ cancelQueries: async () => {}, invalidateQueries: async () => {} }) },
    '@/features/auth/useSessionMutation': stubMutation,
    react: { useState: () => [null, () => {}], useRef: () => ({ current: false }), useEffect: () => {} },
    '@/components/Toast': { useToast: () => ({ toast: () => assert.fail('no cancellation toast') }) },
    '../api': api, ...extras,
  });
}
const compress = { compressToWebp: async (file: File) => file, makeThumbnail: async () => null, fileExt: () => 'png', isVideoFile: () => false };
const files = [new File(['synthetic'], 'demo-a.png', { type: 'image/png' }), new File(['synthetic'], 'demo-b.png', { type: 'image/png' })];

// Deferred work exercises real hook bodies; no browser, SDK or storage service is contacted.
test('memo DELETE awaiting autosave flush stops on account switch', async () => {
  identity('SIGNED_IN', 'demo-a');
  const flush = deferred(); let deletes = 0;
  const loaded = hooks('features/memo/hooks/useMemoMutations.ts', { memoApi: { remove: () => { deletes++; return { error: null }; } } }, {
    '../draft': { setMemoDraft: () => {} }, '../autosaveState': { getMemoAutosaveQueue: () => ({ flush: () => flush.promise }) },
  });
  const options = loaded.useDeleteMemo('demo-trip') as Options;
  const pending = options.mutationFn('demo-memo');
  identity('SIGNED_IN', 'demo-b'); flush.resolve();
  await assert.rejects(pending, boundary.SessionChangedError);
  assert.equal(deletes, 0);
});

test('delayed compression cannot presign or insert under the next account', async () => {
  identity('SIGNED_IN', 'demo-a');
  const compression = deferred<File>(); let presigns = 0, inserts = 0;
  const loaded = hooks('features/photos/hooks/usePhotoMutations.ts', { photosApi: {
    presign: () => { presigns++; return { key: 'demo-key', uploadUrl: 'demo-upload', contentType: 'image/png' }; },
    uploadToR2: async () => {}, insert: () => { inserts++; return { error: null }; },
  } }, { '../lib/compress': { ...compress, compressToWebp: () => compression.promise } });
  const pending = (loaded.useUploadPhotos('demo-trip') as Options).mutationFn({ files, day: 1 });
  identity('SIGNED_IN', 'demo-b'); compression.resolve(files[0]);
  await assert.rejects(pending, boundary.SessionChangedError);
  assert.equal(presigns, 0); assert.equal(inserts, 0);
});

for (const stage of ['presign', 'main', 'thumbnail', 'second-file'] as const) {
  test(`upload loop stops terminally when switching during ${stage}`, async () => {
    identity('SIGNED_IN', 'demo-a');
    const started = deferred(), release = deferred();
    const calls: string[] = []; let presigns = 0;
    const pause = async () => { started.resolve(); await release.promise; };
    const loaded = hooks('features/photos/hooks/usePhotoMutations.ts', { photosApi: {
      presign: async () => {
        calls.push('presign'); presigns++;
        if (stage === 'presign' || (stage === 'second-file' && presigns === 2)) await pause();
        return { key: 'demo-key', uploadUrl: 'main', thumbUploadUrl: 'thumbnail', contentType: 'image/webp' };
      },
      uploadToR2: async (url: string) => { calls.push(url); if (stage === url) await pause(); },
      insert: () => { calls.push('insert'); return { error: null }; },
    } }, { '../lib/compress': { ...compress, makeThumbnail: async () => new Blob(['synthetic']) } });
    const pending = (loaded.useUploadPhotos('demo-trip') as Options).mutationFn({ files, day: 1 });
    await started.promise;
    const before = [...calls]; identity('SIGNED_IN', 'demo-b'); release.resolve();
    await assert.rejects(pending, boundary.SessionChangedError);
    assert.deepEqual(calls, before); assert.ok(!calls.includes('insert'));
  });
}

for (const [hook, first, second, vars] of [
  ['useAssignBucket', 'insertItinerary', 'removeBucket', { bucketItem: { id: 'demo-bucket' } }],
  ['useUnassignItinerary', 'addBucket', 'removeItinerary', { id: 'demo-item' }],
  ['useSetDefaultTransport', 'setTripDefaultTransport', 'updateAllItineraryTransport', { transport: '步行', applyToExisting: true }],
] as const) {
  test(`${hook} cancels subsequent writes and compensation after a switch`, async () => {
    identity('SIGNED_IN', 'demo-a'); const result = deferred<unknown>(); const calls: string[] = [];
    const planApi = new Proxy({}, { get: (_target, key: string) => () => { calls.push(key); return key === first ? result.promise : { data: [{ id: 'demo-created' }], error: null }; } });
    const loaded = hooks('features/plan/hooks/usePlanMutations.ts', { planApi });
    const pending = (loaded[hook]('demo-trip') as Options).mutationFn(vars);
    identity('SIGNED_IN', 'demo-b'); result.resolve({ data: { id: 'demo-created' }, error: null });
    await assert.rejects(pending, boundary.SessionChangedError);
    assert.deepEqual(calls, [first]); assert.ok(!calls.includes(second));
  });
}

test('cover upload followed by trip UPDATE stops after switch and preserves cancellation type', async () => {
  identity('SIGNED_IN', 'demo-a'); const uploaded = deferred(); const started = deferred(); const calls: string[] = [];
  const loaded = hooks('features/trips/hooks/useTripMutations.ts', { tripsApi: {
    create: () => { calls.push('create'); return { data: { id: 'demo-trip' } }; },
    uploadCover: async () => { calls.push('upload'); started.resolve(); await uploaded.promise; return 'demo-cover'; },
    update: () => { calls.push('update'); },
  } });
  const pending = (loaded.useSaveTrip() as Options).mutationFn({ id: null, payload: {}, coverFile: files[0] });
  await started.promise; identity('SIGNED_IN', 'demo-b'); uploaded.resolve();
  await assert.rejects(pending, boundary.SessionChangedError); assert.deepEqual(calls, ['create', 'upload']);
});

test('member group loop stops after first awaited create', async () => {
  identity('SIGNED_IN', 'demo-a'); const created = deferred<unknown>(); let joins = 0;
  const loaded = hooks('features/members/hooks/useMemberMutations.ts', { membersApi: { create: () => created.promise } }, { '@/features/groups/api': { groupsApi: { addMember: () => { joins++; } } } });
  const pending = (loaded.useAddMember() as Options).mutationFn({ nickname: '虛構成員', real_name: '虛構姓名', groupIds: ['demo-group'] });
  identity('SIGNED_IN', 'demo-b'); created.resolve({ data: { id: 'demo-member' } });
  await assert.rejects(pending, boundary.SessionChangedError); assert.equal(joins, 0);
});

test('wishlist place status cannot update after delayed details under A', async () => {
  identity('SIGNED_IN', 'demo-a'); const status = deferred(); let updates = 0;
  const loaded = hooks('features/wishlist/hooks/useWishMutations.ts', { fetchBusinessStatus: () => status.promise, wishlistApi: { update: () => { updates++; } } }, { './useWishPlaces': { WISHLIST_KEY: ['wishlist'] } });
  const pending = (loaded.useCheckWishStatus() as Options).mutationFn({ id: 'demo-place', place_id: 'demo-provider-place' });
  identity('SIGNED_IN', 'demo-b'); status.resolve();
  await assert.rejects(pending, boundary.SessionChangedError); assert.equal(updates, 0);
});

test('mutation envelope captures identity before onMutate; stale callbacks and network are suppressed', async () => {
  identity('SIGNED_IN', 'demo-a'); const optimistic = deferred(); const started = deferred(); const calls: string[] = [];
  const client = new QueryClient();
  const loaded = load('features/auth/useSessionMutation.ts', {
    '@tanstack/react-query': { useMutation: (options: Record<string, unknown>) => {
      const observer = new MutationObserver(client, options);
      observer.subscribe(() => {});
      return { ...observer.getCurrentResult(), mutateAsync: observer.mutate.bind(observer) };
    } },
  });
  const mutation = loaded.useSessionMutation({
    mutationFn: async () => { calls.push('request'); },
    onMutate: async () => { started.resolve(); await optimistic.promise; },
    onError: () => calls.push('hook-error'), onSettled: () => calls.push('hook-settled'),
  }) as { mutateAsync: (vars: unknown, callbacks: unknown) => Promise<unknown> };
  const pending = mutation.mutateAsync('demo-value', { onError: () => calls.push('local-error'), onSettled: () => calls.push('local-settled') });
  await started.promise; identity('SIGNED_IN', 'demo-b'); optimistic.resolve();
  await assert.rejects(pending, boundary.SessionChangedError); assert.deepEqual(calls, []); client.clear();
});

test('generation prevents A→B→A resurrection; same-user refresh retains operations and aborts transport on reset', async () => {
  identity('SIGNED_IN', 'demo-a'); const operation = boundary.captureSessionOperation();
  assert.equal(operation.userId, 'demo-a'); identity('TOKEN_REFRESHED', 'demo-a'); operation.assert();
  let signal!: AbortSignal;
  const response = deferred();
  const pending = operation.run(() => ({ then: response.promise.then.bind(response.promise), abortSignal: (value: AbortSignal) => { signal = value; } }));
  identity('SIGNED_IN', 'demo-b'); identity('SIGNED_IN', 'demo-a'); response.resolve();
  assert.equal(signal.aborted, true); await assert.rejects(pending, boundary.SessionChangedError);
  assert.throws(operation.assert, boundary.SessionChangedError);
});

test('confirmation cannot authorize a mutation after A→B; same-user refresh can confirm', async () => {
  identity('SIGNED_IN', 'demo-a'); const decision = deferred<boolean>();
  const pending = boundary.confirmInSession(() => decision.promise);
  identity('SIGNED_IN', 'demo-b'); decision.resolve(true);
  assert.equal(await pending, false);
  const sameUser = deferred<boolean>();
  const retained = boundary.confirmInSession(() => sameUser.promise);
  identity('TOKEN_REFRESHED', 'demo-b'); sameUser.resolve(true);
  assert.equal(await retained, true);
});

test('autosave timer captured under A never writes after generation changes, even before queue cleanup', async context => {
  identity('SIGNED_IN', 'demo-a');
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let writes = 0;
  const autosave = load('features/memo/autosave.ts');
  const state = load('features/memo/autosaveState.ts', {
    './api': { memoApi: { update: () => { writes++; return { error: null }; } } },
    './autosave': autosave,
  });
  const client = {};
  const queue = state.getMemoAutosaveQueue(client, 'demo-trip') as { enqueue: (id: string, changes: object) => Promise<void> };
  const saved = queue.enqueue('demo-memo', { content: '虛構草稿' });
  const rejected = assert.rejects(saved, boundary.SessionChangedError);
  identity('SIGNED_IN', 'demo-b'); context.mock.timers.tick(600);
  await rejected; assert.equal(writes, 0);
  state.clearMemoAutosaveQueues(client);
});


test('legacy spreadsheet import suppresses completion and errors after switching accounts', async () => {
  identity('SIGNED_IN', 'demo-a');
  const inserted = deferred<unknown>(); const calls: string[] = [];
  const states: unknown[] = [null, [{ day: 1, location: '虛構景點', start_time: '', end_time: '', transport_type: '步行', item_type: 'activity', note: '', map_url: '' }], 'preview', null];
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  const loaded = load('components/SpreadsheetImport.tsx', {
    react: { useState: () => [states.shift(), () => {}], useCallback: (fn: unknown) => fn },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/features/itinerary/spreadsheet': load('features/itinerary/spreadsheet.ts'),
    '@/lib/supabase': { supabase: { from: () => ({ insert: () => { calls.push('insert'); return inserted.promise; } }) } },
    '@/components/Toast': { useToast: () => ({ toast: () => calls.push('toast') }) },
  });
  type Element = { props?: { children?: unknown; onClick?: () => Promise<void>; disabled?: boolean } };
  const tree = loaded.default({ tripId: 'demo-trip', tripInfo: null, onImportComplete: () => calls.push('complete'), onClose: () => calls.push('close') });
  const find = (node: unknown): Element | undefined => {
    if (Array.isArray(node)) return node.map(find).find(Boolean);
    if (!node || typeof node !== 'object') return;
    const element = node as Element;
    if (element.props?.disabled === false) return element;
    return find(element.props?.children);
  };
  const button = find(tree);
  assert.ok(button?.props?.onClick);
  const pending = button.props.onClick();
  identity('SIGNED_IN', 'demo-b'); inserted.resolve({ error: null });
  await pending; assert.deepEqual(calls, ['insert']);
});


test('Phase 1 lazy membership client never sends an RPC after switching during import', async () => {
  identity('SIGNED_IN', 'demo-a'); let requests = 0;
  const loaded = load('features/invitations/errors.ts', {
    '../../lib/supabase/client': { supabase: { rpc: () => { requests++; return { data: null, error: null }; } } },
  }) as unknown as { defaultMembershipClient: { rpc: (name: string) => Promise<unknown> } };
  const pending = loaded.defaultMembershipClient.rpc('app_set_trip_visibility');
  identity('SIGNED_IN', 'demo-b');
  await assert.rejects(pending, boundary.SessionChangedError);
  assert.equal(requests, 0);
});

for (const mutation of ['saveRate', 'saveBudget'] as const) {
  test(`currency ${mutation} aborts transport and rejects stale completion`, async () => {
    identity('SIGNED_IN', 'demo-a'); const response = deferred<unknown>(); let signal!: AbortSignal;
    const request = { then: response.promise.then.bind(response.promise), abortSignal: (value: AbortSignal) => { signal = value; } };
    const loaded = hooks('features/expenses/hooks/useCurrencySettings.ts', {}, {
      '@tanstack/react-query': { useQueryClient: () => ({}), useQuery: () => ({}) },
      '@/lib/featureFlags': { MULTI_CURRENCY: true },
      '@/lib/supabase/client': { supabase: { from: () => ({ upsert: () => ({ select: () => request }) }) } },
    });
    const settings = loaded.useCurrencySettings('demo-trip') as Record<string, Options>;
    const pending = settings[mutation].mutationFn({ trip_id: 'demo-trip', currency: 'KRW' });
    identity('SIGNED_IN', 'demo-b'); response.resolve({ data: [{ trip_id: 'demo-trip' }], error: null });
    assert.equal(signal.aborted, true);
    await assert.rejects(pending, boundary.SessionChangedError);
  });
}

test('Phase 1 management roster cannot issue its next read after switching accounts', async () => {
  identity('SIGNED_IN', 'demo-a'); const members = deferred<unknown>(); let groups = 0;
  const queries: { queryFn: () => Promise<unknown> }[] = [];
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  const loaded = load('features/management/Management.tsx', {
    '@/features/auth/useSessionMutation': stubMutation,
    '@tanstack/react-query': { useQueryClient: () => ({}), useQuery: (options: { queryFn: () => Promise<unknown> }) => { queries.push(options); return { isPending: true }; } },
    react: { useState: () => [null, () => {}] }, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'next/link': {}, 'next/navigation': { useSearchParams: () => new URLSearchParams('section=members') },
    '@/components/ui': {}, '@/features/memberships/api': {},
    './api': { managementApi: { members: () => members.promise, groups: () => { groups++; } } },
    './hooks': { membershipEnabled: true, useMembership: () => ({ data: { id: 'demo-member', platformRole: 'owner' } }) },
    './model': { canManage: () => true }, './ui': {}, './Invitations': {}, './Approvals': {},
  });
  type Element = { type?: ((props: unknown) => unknown) & { name: string }; props?: { children?: unknown } };
  const findRoster = (node: unknown): Element | undefined => {
    if (Array.isArray(node)) return node.map(findRoster).find(Boolean);
    if (!node || typeof node !== 'object') return;
    const element = node as Element;
    if (element.type?.name === 'Roster') return element;
    return findRoster(element.props?.children);
  };
  const roster = findRoster(loaded.default());
  assert.ok(roster?.type);
  roster.type(roster.props);
  const pending = queries[0].queryFn();
  identity('SIGNED_IN', 'demo-b'); members.resolve([]);
  await assert.rejects(pending, boundary.SessionChangedError); assert.equal(groups, 0);
});

test('travel save stops member linking and completion after account switch', async () => {
  identity('SIGNED_IN', 'demo-a');
  const created = deferred<{ id: string }>();
  let links = 0, completed = 0;
  const loaded = hooks('features/travel/hooks.ts', {}, {
    './api': { travelEnabled: true },
    '@/features/members/hooks/useCurrentMember': { useCurrentMember: () => ({ myId: 'demo-member' }) },
    '@/lib/realtimeConfig': {},
  });
  const options = loaded.useTravelSave(async (_input: unknown, operation: boundary.SessionOperation) => {
    const row = await operation.run(() => created.promise);
    operation.assert(); links++;
    operation.assert(); completed++;
    return row;
  }) as Options;
  const pending = options.mutationFn('demo-booking');
  identity('SIGNED_IN', 'demo-b');
  created.resolve({ id: 'demo-booking' });
  await assert.rejects(pending, boundary.isSessionChangedError);
  assert.equal(links, 0);
  assert.equal(completed, 0);
});

test('travel API mutations abort stale responses and reject follow-up writes', async () => {
  for (const method of ['create', 'update', 'addMembers']) {
    identity('SIGNED_IN', 'demo-a');
    const response = deferred();
    let requests = 0;
    let signal: AbortSignal | undefined;
    const builder = {
      insert: () => builder, update: () => builder, upsert: () => builder,
      select: () => builder, single: () => builder, eq: () => builder,
      abortSignal: (value: AbortSignal) => { signal = value; return builder; },
      then: (resolve: (value: unknown) => void) => response.promise.then(resolve),
    };
    const api = load('features/travel/api.ts', {
      '@/lib/supabase/client': { supabase: { from: () => { requests++; return builder; } } },
    });
    const travel = api.travelApi as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const operation = boundary.captureSessionOperation();
    const args = method === 'create' ? ['flight_segments', {}, operation]
      : method === 'update' ? ['flight_segments', 'demo-booking', 1, {}, operation]
      : ['flight', 'demo-booking', ['demo-member'], operation];
    const pending = travel[method](...args);
    identity('SIGNED_IN', 'demo-b');
    response.resolve({ data: method === 'update' ? [{ id: 'demo-booking' }] : { id: 'demo-booking' }, error: null });
    await assert.rejects(pending, boundary.isSessionChangedError);
    assert.equal(signal?.aborted, true);
    await assert.rejects(travel[method](...args), boundary.isSessionChangedError);
    assert.equal(requests, 1);
  }
});
