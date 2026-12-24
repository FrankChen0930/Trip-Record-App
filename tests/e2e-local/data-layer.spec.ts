import { test, expect } from '@playwright/test';
import { id } from '../e2e/seed';

const endpoint = 'http://127.0.0.1:54321';
let reachable = false;
const originalFetch = globalThis.fetch;
test.beforeAll(async () => {
  globalThis.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('LOCAL SUPABASE: external request denied');
    return originalFetch(input, { ...init, redirect: 'error' });
  };
  try { const res = await fetch(`${endpoint}/auth/v1/health`, { signal: AbortSignal.timeout(1500) }); reachable = res.status < 500; } catch { reachable = false; }
});
test.afterAll(() => { globalThis.fetch = originalFetch; });
test.beforeEach(() => {
  test.skip(!reachable, 'LOCAL SUPABASE SKIPPED: http://127.0.0.1:54321 unreachable; Docker/local stack unavailable');
  test.skip(!process.env.E2E_LOCAL_ANON_KEY, 'LOCAL SUPABASE SKIPPED: supply explicitly local E2E_LOCAL_ANON_KEY; no dotenv files are loaded');
  process.env.NEXT_PUBLIC_SUPABASE_URL = endpoint;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.E2E_LOCAL_ANON_KEY;
});
// Read-only integration tests, no reset, migration, storage or remote calls.
test.describe('LOCAL SUPABASE — seeded feature API integration', () => {
  test('tripsApi.get reads seeded Korea dates', async () => {
    const { tripsApi } = await import('../../features/trips/api');
    const { data, error } = await tripsApi.get(id(41));
    expect(error).toBeNull();
    expect(data).toMatchObject({ id: id(41), name: 'Synthetic Korea January', start_date: '2027-01-15', end_date: '2027-01-18', group_id: id(11) });
  });
  test('planApi filters bucket and accommodations by trip', async () => {
    const { planApi } = await import('../../features/plan/api');
    const bucket = await planApi.listBucket(id(41)), stays = await planApi.listAccommodations(id(41));
    expect(bucket.error).toBeNull(); expect(stays.error).toBeNull();
    expect(bucket.data).toHaveLength(3);
    expect(bucket.data?.every(row => row.trip_id === id(41))).toBe(true);
    expect(stays.data).toEqual([expect.objectContaining({ name: 'Synthetic Korea hotel', check_in: '15:00:00' })]);
  });
  test('expensesApi returns seeded custom split and repayment', async () => {
    const { expensesApi } = await import('../../features/expenses/api');
    const { data, error } = await expensesApi.list(id(41));
    expect(error).toBeNull(); expect(data).toHaveLength(2);
    expect(data).toEqual(expect.arrayContaining([
      expect.objectContaining({ amount: 900, split_details: { FixtureBeta: 300, FixtureShared: 600 } }),
      expect.objectContaining({ amount: 300, is_transfer: true }),
    ]));
  });
});
