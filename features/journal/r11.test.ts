import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as boundary from '../auth/sessionBoundary.ts';

type Element = { type: unknown; props: Record<string, unknown> };
const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
function load(path: string, dependencies: Record<string, unknown> = {}) {
  const exports = {} as Record<string, unknown> & {
    default: () => Element;
    useSaveJournal: (trip: string) => { mutationFn: (vars: { day: number; content: string }) => Promise<void> };
    enqueueJournalSave: (trip: string, day: number, content: string, write: (content: string) => Promise<void>) => Promise<void>;
    getJournalDraft: (trip: string, day: number) => { content: string } | undefined;
    setJournalDraft: (trip: string, day: number, content: string) => { content: string };
    clearJournalDraft: (trip: string, day: number, expected: { content: string } | undefined) => void;
  };
  const compiled = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  new Function('require', 'exports', 'requestAnimationFrame', 'cancelAnimationFrame', 'localStorage', 'window', compiled)((name: string) => {
    if (name.endsWith('.css')) return {};
    if (name==='@/components/ui' || name==='lucide-react') return {};
    if (name==='@/lib/scene') return {sceneFor:()=> 'coast'};
    if (name==='@/lib/featureFlags') return {DESTINATIONS:false,PREFERENCES:false};
    if (name==='@/features/preferences/PreferencesPanel') return {PreferencesPanel:()=>null};
    if (name==='@/features/destinations/hooks') return {useDestinations:()=>({query:{data:undefined}})};
    if (name.includes('sessionBoundary')) return boundary;
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name in dependencies) return dependencies[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, exports, (callback: () => void) => setTimeout(callback, 0), clearTimeout, { getItem: () => null }, { location: { hash: '' }, addEventListener() {}, removeEventListener() {} });
  return exports;
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const identity = boundary.createIdentityBoundary(() => boundary.resetSessionState());

// A small stateful hook host runs the real page handlers/effects without SDK/network.
function renderPage(fn: () => Element) {
  let tree = fn();
  while (typeof tree.type === 'function') tree = tree.type(tree.props);
  return tree;
}
function host(assertRenderIsPure = false) {
  let rendering = false;
  const slots: unknown[] = [];
  const effects = new Map<number, { deps?: unknown[]; cleanup?: () => void }>();
  let index = 0;
  const pending: (() => void)[] = [];
  const react = {
    useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
    useState(value: unknown) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = value;
      return [slots[slot], (next: unknown) => { if (assertRenderIsPure) assert.equal(rendering, false, 'PlanPage must not update state while rendering'); slots[slot] = typeof next === "function" ? next(slots[slot]) : next; }];
    },
    useRef(value: unknown) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = { current: value };
      return slots[slot];
    },
    useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn,
    useEffect(fn: () => void | (() => void), deps?: unknown[]) {
      const slot = index++;
      const previous = effects.get(slot);
      if (previous && deps && previous.deps?.length === deps.length && deps.every((v, i) => Object.is(v, previous.deps![i]))) return;
      pending.push(() => { previous?.cleanup?.(); effects.set(slot, { deps, cleanup: fn() || undefined }); });
    },
  };
  return {
    react,
    render(fn: () => Element) {
      const renderOnce = () => {
        index = 0;
        rendering = true;
        try { return renderPage(fn); }
        finally { rendering = false; }
      };
      renderOnce(); pending.splice(0).forEach(effect => effect());
      const tree = renderOnce(); pending.splice(0).forEach(effect => effect()); return tree;
    },
    unmount() { effects.forEach(effect => effect.cleanup?.()); },
  };
}
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object') return [];
  const el = node as Element;
  return [el, ...elements(el.props?.children)];
}
function journalPage(drafts: ReturnType<typeof load>) {
  const state = host();
  const saves: { vars: { day: number; content: string }; callbacks: { onSuccess: () => void; onError: () => void } }[] = [];
  const journals = [{ day: 1, content: 'Demo server one' }, { day: 2, content: 'Demo server two' }];
  const page = load('app/trip/[id]/journal/page.tsx', {
    react: state.react,
    'next/navigation': { useParams: () => ({ id: 'demo-trip' }) },
    '@/features/journal/drafts': drafts,
    '@/features/trips/hooks/useTrip': { useTrip: () => ({ data: { start_date: '2026-12-25', end_date: '2026-12-26' } }) },
    '@/features/journal/hooks/useJournals': { useJournals: () => ({ data: journals }) },
    '@/features/journal/hooks/useSaveJournal': { useSaveJournal: () => ({ isPending: false, mutate: (vars: typeof saves[number]['vars'], callbacks: typeof saves[number]['callbacks']) => saves.push({ vars, callbacks }) }) },
    '@/components/Toast': { useToast: () => ({ toast: () => {} }) },
    '@/components/Sidebar': {}, '@/components/BottomTabs': {},
  });
  const render = () => elements(state.render(page.default));
  const editor = () => render().find(el => el.type === 'textarea')!;
  const type = (text: string) => (editor().props.onChange as (e: unknown) => void)({ target: { value: text } });
  const day = (n: number) => (render().find(el => el.type === 'button' && el.props['aria-label'] === `第 ${n} 天`)!.props.onClick as () => void)();
  return { ...state, render, editor, type, day, saves };
}

test('R11 journal same-account unmount restores draft; day-switch failure keeps original with retry; successful save clears it', () => {
  identity('SIGNED_IN', 'demo-a');
  const drafts = load('features/journal/drafts.ts');
  const first = journalPage(drafts); first.type('Demo unsaved before navigation'); first.unmount();
  const returned = journalPage(drafts);
  assert.equal(returned.editor().props.value, 'Demo unsaved before navigation');
  returned.day(2);
  assert.equal(returned.saves[0].vars.content, 'Demo unsaved before navigation');
  returned.saves[0].callbacks.onError();
  assert.equal(returned.editor().props.value, 'Demo server two');
  returned.day(1);
  assert.equal(returned.editor().props.value, 'Demo unsaved before navigation');
  const retry = returned.render().find(el => el.type === 'button' && el.props.children === '重試儲存');
  assert.ok(retry); (retry.props.onClick as () => void)();
  returned.saves[1].callbacks.onSuccess();
  returned.unmount();
  const clean = journalPage(drafts);
  assert.equal(clean.editor().props.value, 'Demo server one'); clean.unmount();
});

test('R11 logout/reset clears drafts, stale callbacks cannot restore them, A→B→A has no leakage', () => {
  identity('SIGNED_IN', 'demo-a');
  const drafts = load('features/journal/drafts.ts');
  const first = journalPage(drafts); first.type('Demo private A'); first.day(2); first.unmount();
  assert.equal(drafts.getJournalDraft('demo-trip', 1)?.content, 'Demo private A');
  identity('SIGNED_OUT', null);
  assert.equal(drafts.getJournalDraft('demo-trip', 1), undefined);
  first.saves[0].callbacks.onError();
  identity('SIGNED_IN', 'demo-b');
  const other = journalPage(drafts); assert.equal(other.editor().props.value, 'Demo server one'); other.unmount();
  identity('SIGNED_IN', 'demo-a');
  const original = journalPage(drafts); assert.equal(original.editor().props.value, 'Demo server one'); original.unmount();
});

test('R11 actual save hook serializes delayed v1 and coalesces pending v2/v3; older completion cannot overwrite latest', async () => {
  identity('SIGNED_IN', 'demo-a');
  const queue = load('features/journal/saveQueue.ts');
  const first = deferred(); const applied: string[] = []; const started: string[] = [];
  const hook = load('features/journal/hooks/useSaveJournal.ts', {
    '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries() {} }) },
    '@/features/auth/useSessionMutation': { useSessionMutation: (options: unknown) => options },
    '../saveQueue': queue,
    '../drafts': load('features/journal/drafts.ts'),
    '../api': { journalApi: { upsert: async ({ content }: { content: string }) => {
      started.push(content); if (content === 'v1') await first.promise;
      applied.push(content); return { error: null };
    } } },
  });
  const a = hook.useSaveJournal('demo-trip'); const b = hook.useSaveJournal('demo-trip');
  const v1 = a.mutationFn({ day: 1, content: 'v1' }); await tick();
  const v2 = b.mutationFn({ day: 1, content: 'v2' });
  const v3 = b.mutationFn({ day: 1, content: 'v3' }); await tick();
  // The adversarial backend would finish v2/v3 before v1 if overlapping calls escaped.
  assert.deepEqual(started, ['v1']); assert.deepEqual(applied, []);
  first.resolve(); await Promise.all([v1, v2, v3]);
  assert.deepEqual(applied, ['v1', 'v3']);
});

test('R11 queue allows independent days; failure remains retryable; reset cancels queued writes', async () => {
  identity('SIGNED_IN', 'demo-a');
  const queue = load('features/journal/saveQueue.ts');
  const first = deferred(); const started: string[] = [];
  const save = (content: string, day = 1) => queue.enqueueJournalSave('demo-trip', day, content, async (text: string) => {
    started.push(text); if (text === 'held') await first.promise;
    if (text === 'fail') throw new Error('Synthetic failure');
  });
  await assert.rejects(save('fail'), /Synthetic failure/); await save('retry');
  const held = save('held'); await tick();
  const pending = save('must cancel');
  await save('other day', 2);
  const rejectedHeld = assert.rejects(held, boundary.SessionChangedError);
  const rejectedPending = assert.rejects(pending, boundary.SessionChangedError);
  identity('SIGNED_OUT', null); first.resolve(); await Promise.all([rejectedHeld, rejectedPending]);
  assert.deepEqual(started, ['fail', 'retry', 'held', 'other day']);
});

test('R11 actual PlanPage keeps cached accommodation editors mounted and disables writes on background error', async () => {
  const state = host(true);
  let cellState = host();
  let activeHost = state;
  const react = {
    ...state.react,
    useState: (value: unknown) => activeHost.react.useState(value),
    useRef: (value: unknown) => activeHost.react.useRef(value),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => activeHost.react.useEffect(fn, deps),
  };
  const cached = { itinerary: [], accommodations: [{ id: 'demo-stay', day: 1, name: 'Demo stay' }], bucketList: [] };
  let data: typeof cached | undefined = cached;
  let failed = false;
  const noop = () => {};
  const mutations = new Proxy({}, { get: () => () => ({ mutate: () => assert.fail('writes disabled'), mutateAsync: () => assert.fail('writes disabled') }) });
  const page = load('app/trip/[id]/plan/page.tsx', {
    '@/features/plan/plan.css': {},
    '@/components/scene/PlaceArt': {},
    '@/lib/scene': {},
    '@/components/ui/Button': {},
    react,
    'next/navigation': { useParams: () => ({ id: 'demo-trip' }), useRouter: () => ({ push: noop }) },
    '@/features/plan/hooks/usePlanData': { usePlanData: () => ({ data, error: failed ? new Error("Synthetic failure") : null, isError: failed, isPending: false, refetch: noop }) },
    '@/features/plan/hooks/usePlanMutations': mutations,
    '@/features/plan/PretripPanel': {},
    '@/features/destinations/DestinationPanel': {},
    '@/features/plan/pretripApi': { pretripEnabled: false },
    '@/features/travel/api': { travelEnabled: false },
    '@/features/trips/hooks/useTrip': { useTrip: () => ({ data: {} }) },
    '@/features/wishlist/hooks/useWishPlaces': { useWishPlaces: () => ({ data: [] }) },
    '@/features/plan/hooks/usePanelSizes': { usePanelSizes: () => ({ values: { map: 0.4, mobile: 40, bucket: 300 }, limits: { map: {}, mobile: {}, bucket: {} }, style: {}, change: noop, reset: noop }) },
    '@dnd-kit/core': { useSensor: noop, useSensors: noop },
    'lucide-react': {}, '@/lib/authFetch': {},
    '@/components/Toast': { useToast: () => ({ toast: noop }) },
    '@/components/ConfirmDialog': { useConfirm: () => ({ confirm: noop }) },
    ...Object.fromEntries(['Sidebar', 'BottomTabs', 'Modal', 'QueryError', 'ui/ResizeHandle'].map(name => [`@/components/${name}`, {}])),
    '@/features/suggestions/components/PlaceLocateField': {}, '@/features/map/components/PlanMapPanel': {},
  });
  const render = () => { activeHost = state; return elements(state.render(page.default)); };
  const stay = (tree: Element[]) => tree.find(el => typeof el.type === 'function' && el.type.name === 'AccommodationCell');
  const initialTree = render();
  const dragEnd = initialTree.find(el => el.props.onDragEnd)!.props.onDragEnd as (event: unknown) => void;
  const before = stay(initialTree); assert.ok(before);
  const renderCell = (element: Element) => {
    activeHost = cellState;
    return elements(cellState.render(() => (element.type as (props: Element['props']) => Element)(element.props)));
  };
  const cellBefore = renderCell(before);
  (cellBefore.find(el => el.type === 'button')!.props.onClick as () => void)();
  const editorBefore = renderCell(before).find(el => el.type === 'input' && el.props.placeholder === '住宿名稱')!;
  (editorBefore.props.onChange as (event: unknown) => void)({ target: { value: 'Demo dirty stay' } });
  failed = true;
  const errorTree = render();
  assert.ok(stay(errorTree), 'cached editor must stay mounted during error');
  assert.equal(stay(errorTree)!.type, before.type);
  assert.ok(errorTree.some(el => el.type === 'fieldset' && el.props.disabled === true));
  assert.ok(errorTree.some(el => el.props.role === 'alert'));
  dragEnd({ active: { data: { current: { type: 'ItineraryCard', item: { id: 'demo-itinerary' } } } }, over: { id: 'bucket-pool' } });
  const failedCell = renderCell(stay(errorTree)!);
  assert.equal(failedCell.find(el => el.props.placeholder === '住宿名稱')!.props.value, 'Demo dirty stay');
  await (failedCell.find(el => el.type === 'button' && el.props.children === '儲存')!.props.onClick as () => Promise<void>)();
  cached.accommodations[0].name = 'Demo remote stay';
  failed = false;
  const retried = stay(render()); assert.ok(retried);
  assert.equal(renderCell(retried).find(el => el.props.placeholder === '住宿名稱')!.props.value, 'Demo dirty stay');
  cellState.unmount(); cellState = host();
  cached.accommodations = [];
  const blank = stay(render()); assert.ok(blank);
  const blankEditor = renderCell(blank).find(el => el.props.placeholder === '住宿名稱')!;
  (blankEditor.props.onChange as (event: unknown) => void)({ target: { value: 'Demo new stay draft' } });
  cached.accommodations.push({ id: 'demo-remote-new', day: 1, name: 'Demo remotely created stay' });
  assert.equal(renderCell(stay(render())!).find(el => el.props.placeholder === '住宿名稱')!.props.value, 'Demo new stay draft');
  data = undefined; failed = true;
  assert.equal(stay(render()), undefined); state.unmount(); cellState.unmount();
});

test('R11 memory drafts isolate trip/day, retain empty edits and refresh, and ignore an older successful snapshot', () => {
  identity('SIGNED_IN', 'demo-a');
  const drafts = load('features/journal/drafts.ts');
  const old = drafts.setJournalDraft('demo-trip', 1, 'Demo identical text');
  const latest = drafts.setJournalDraft('demo-trip', 1, 'Demo identical text');
  drafts.setJournalDraft('demo-trip', 2, '');
  drafts.setJournalDraft('demo-other-trip', 1, 'Demo other trip');
  drafts.clearJournalDraft('demo-trip', 1, old);
  assert.equal(drafts.getJournalDraft('demo-trip', 1), latest);
  assert.equal(drafts.getJournalDraft('demo-trip', 2)?.content, '');
  assert.equal(drafts.getJournalDraft('demo-other-trip', 1)?.content, 'Demo other trip');
  identity('TOKEN_REFRESHED', 'demo-a');
  assert.equal(drafts.getJournalDraft('demo-trip', 1), latest);
  boundary.resetSessionState();
  assert.equal(drafts.getJournalDraft('demo-trip', 1), undefined);
  assert.equal(drafts.getJournalDraft('demo-trip', 2), undefined);
  assert.equal(drafts.getJournalDraft('demo-other-trip', 1), undefined);
});

test('R11 actual hook clears an unmounted draft only after success, retains failure and newer edits', async () => {
  identity('SIGNED_IN', 'demo-a');
  const drafts = load('features/journal/drafts.ts');
  const queue = load('features/journal/saveQueue.ts');
  let response = deferred(); let fail = false;
  const hook = load('features/journal/hooks/useSaveJournal.ts', {
    '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries() {} }) },
    '@/features/auth/useSessionMutation': { useSessionMutation: (options: unknown) => options },
    '../saveQueue': queue, '../drafts': drafts,
    '../api': { journalApi: { upsert: async () => { await response.promise; return { error: fail ? new Error('Synthetic failure') : null }; } } },
  });
  const save = hook.useSaveJournal('demo-trip').mutationFn;
  drafts.setJournalDraft('demo-trip', 1, 'Demo pending draft');
  const pending = save({ day: 1, content: 'Demo pending draft' });
  assert.equal(drafts.getJournalDraft('demo-trip', 1)?.content, 'Demo pending draft');
  // No mounted observer/local callback exists in this hook test.
  response.resolve(); await pending;
  assert.equal(drafts.getJournalDraft('demo-trip', 1), undefined);
  response = deferred(); fail = true;
  drafts.setJournalDraft('demo-trip', 1, 'Demo failed draft');
  const failed = save({ day: 1, content: 'Demo failed draft' });
  response.resolve(); await assert.rejects(failed, /Synthetic failure/);
  assert.equal(drafts.getJournalDraft('demo-trip', 1)?.content, 'Demo failed draft');
  response = deferred(); fail = false;
  const retried = save({ day: 1, content: 'Demo failed draft' });
  drafts.setJournalDraft('demo-trip', 1, 'Demo newer draft');
  response.resolve(); await retried;
  assert.equal(drafts.getJournalDraft('demo-trip', 1)?.content, 'Demo newer draft');
});
