import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { REALTIME_ENABLED, canOpenRealtime, travelRefreshOptions, visibleRefreshInterval } from './realtimeConfig.ts';

test('hotfix realtime flag disables channels for every caller, including bound members', () => {
  assert.equal(REALTIME_ENABLED, false);
  for (const member of [undefined, 'demo-member']) for (const trip of [undefined, 'demo-trip'])
    assert.equal(canOpenRealtime(member, trip), false);
});
test('travel refresh polls visible pages every 20s, never hidden or server pages; focus forces refresh', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Reflect.deleteProperty(globalThis, 'document');
    assert.equal(visibleRefreshInterval(), false);
    for (const visibilityState of ['visible', 'hidden']) {
      Object.defineProperty(globalThis, 'document', { value: { visibilityState }, configurable: true });
      assert.equal(visibleRefreshInterval(), visibilityState === 'visible' ? 20_000 : false);
    }
    assert.equal(travelRefreshOptions.refetchOnWindowFocus, 'always');
    assert.equal(travelRefreshOptions.refetchIntervalInBackground, false);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
for (const feature of ['itinerary', 'expenses']) {
  for (const enabled of [false, true]) for (const memberId of [undefined, 'demo-member']) {
    test(`${feature}: flag=${enabled}, member=${memberId ?? 'unbound'} gates actual subscription and refresh query`, async () => {
      let channels = 0, removed = 0, reads = 0;
      const subscriptions: unknown[] = [];
      const effects: (() => void)[] = [];
      let options: { enabled: boolean; queryFn: () => Promise<unknown> } & typeof travelRefreshOptions;
      const channel = { on: (_event: string, filter: unknown) => { subscriptions.push(filter); return channel; }, subscribe: () => channel };
      const list = async () => { reads++; return { data: [], error: null }; };
      const exports: Record<string, (trip?: string) => unknown> = {};
      const file = `features/${feature}/hooks/use${feature === 'itinerary' ? 'Itinerary' : 'Expenses'}.ts`;
      const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
      runInNewContext(code, { exports, require: (name: string) => {
        if (name === 'react') return { useEffect: (effect: () => (() => void) | undefined) => { const cleanup = effect(); if (cleanup) effects.push(cleanup); } };
        if (name === '@tanstack/react-query') return { useQuery: (value: typeof options) => { options = value; return value; }, useQueryClient: () => ({}) };
        if (name === '@/stores/session') return { useSessionStore: (select: (state: unknown) => unknown) => select({ member: memberId ? { id: memberId } : null }) };
        if (name === '@/lib/realtimeConfig') return { travelRefreshOptions, canOpenRealtime: (member?: string, trip?: string) => enabled && !!member && !!trip };
        if (name === '@/lib/supabase/client') return { supabase: { channel: () => { channels++; return channel; }, removeChannel: () => { removed++; } } };
        if (name === '../api') return { itineraryApi: { list, listTicketStatuses: list, listAccommodations: list }, expensesApi: { list } };
        throw new Error(`Unexpected import ${name}`);
      } });
      Object.values(exports)[0]('demo-trip');
      assert.equal(channels, enabled && memberId ? 1 : 0);
      assert.equal(options!.enabled, !!memberId);
      assert.equal(options!.refetchInterval, visibleRefreshInterval);
      assert.equal(options!.refetchOnWindowFocus, 'always');
      assert.equal(options!.refetchIntervalInBackground, false);
      if (memberId) {
        await options!.queryFn(); // Poll/focus uses the actual authorized API read, not stale cache.
        assert.equal(reads, feature === 'itinerary' ? 3 : 1);
      } else assert.equal(reads, 0);
      if (!enabled) assert.equal(subscriptions.length, 0);
      for (const cleanup of effects) cleanup();
      assert.equal(removed, channels);
    });
  }
}

test('travel public and private queries use shared refresh policy with identity and flag gates', () => {
  for (const travelEnabled of [false, true]) for (const myId of [undefined, 'demo-member']) {
    const exports: Record<string, (...args: unknown[]) => unknown> = {};
    const queries: Array<{ enabled: boolean; queryKey: unknown[] } & typeof travelRefreshOptions> = [];
    const code = ts.transpileModule(readFileSync('features/travel/hooks.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    runInNewContext(code, { exports, require: (name: string) => {
      if (name === '@tanstack/react-query') return { useQuery: (options: typeof queries[number]) => queries.push(options) };
      if (name === '@/features/members/hooks/useCurrentMember') return { useCurrentMember: () => ({ myId }) };
      if (name === '@/lib/featureFlags') return { RECYCLE_BIN: false };
      if (name === '@/lib/realtimeConfig') return { travelRefreshOptions };
      if (name === './api') return { travelEnabled };
      if (name === '@/features/auth/useSessionMutation' || name === '@/features/auth/sessionBoundary') return {};
      throw new Error(`Unexpected import ${name}`);
    } });
    exports.useTravel('demo-trip');
    exports.useTravelPrivate('wallet_item', 'demo-booking');
    exports.useTravelPrivate('wallet_item', null);
    assert.equal(queries[0].enabled, travelEnabled && !!myId);
    assert.equal(queries[1].enabled, travelEnabled && !!myId);
    assert.equal(queries[2].enabled, false);
    for (const options of queries) {
      assert.equal(options.queryKey[1], myId);
      assert.equal(options.refetchInterval, visibleRefreshInterval);
      assert.equal(options.refetchOnWindowFocus, 'always');
      assert.equal(options.refetchIntervalInBackground, false);
    }
  }
});
