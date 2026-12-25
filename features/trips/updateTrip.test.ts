import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateTripWithVersion } from './updateTrip.ts';

test('R12: two writers with the same expected version cannot silently overwrite', async () => {
  const row = { id: 'demo-trip', name: '合成原名', version: 3 };
  const client = { from: () => {
    const filters: Record<string, unknown> = {};
    let patch: Record<string, unknown>;
    const q = { update: (value: Record<string, unknown>) => { patch = value; return q; },
      eq: (key: string, value: unknown) => { filters[key] = value; return q; },
      select: async () => {
        if (filters.id !== row.id || filters.version !== row.version) return { data: [], error: null };
        Object.assign(row, patch); row.version++;
        return { data: [{ id: row.id, version: row.version }], error: null };
      } };
    return q;
  } };
  await updateTripWithVersion(client as never, row.id, { name: '合成第一次' }, 3, true);
  await assert.rejects(updateTripWithVersion(client as never, row.id, { name: '禁止覆寫' }, 3, true), /旅程已被其他人更新，請重新整理後再試。/);
  assert.equal(row.name, '合成第一次'); assert.equal(row.version, 4);
  await assert.rejects(updateTripWithVersion(client as never, row.id, {}, undefined, true), /旅程已被其他人更新/);
});
