import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupLodgingHints } from './lodging-groups.ts';
import type { LodgingHint } from './lodging.ts';

const hint = (date: string, memberId = 'a', kind: LodgingHint['kind'] = 'gap', names: string[] = []): LodgingHint => ({ key: `${date}:${memberId}`, date, memberId, kind, names });

test('consecutive warnings merge by the full set of people without changing source hints', () => {
  const rows = ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'].flatMap(date => [hint(date, 'b'), hint(date, 'a')]);
  const snapshot = JSON.stringify(rows);
  const groups = groupLodgingHints(rows.toReversed());
  assert.equal(groups.length, 1);
  assert.deepEqual([groups[0].start, groups[0].end, groups[0].nights, groups[0].memberIds], ['2026-12-26', '2026-12-29', 4, ['a', 'b']]);
  assert.equal(JSON.stringify(rows), snapshot);
});

test('gaps, changed people, changed hotels and change-of-stay events remain separate', () => {
  assert.equal(groupLodgingHints([hint('2026-12-26'), hint('2026-12-28')]).length, 2);
  assert.equal(groupLodgingHints([hint('2026-12-26'), hint('2026-12-27', 'b')]).length, 2);
  assert.equal(groupLodgingHints([hint('2026-12-26', 'a', 'overlap', ['A', 'B']), hint('2026-12-27', 'a', 'overlap', ['A', 'C'])]).length, 2);
  assert.equal(groupLodgingHints([hint('2026-12-26', 'a', 'change', ['A', 'B']), hint('2026-12-27', 'a', 'change', ['A', 'B'])]).length, 2);
  assert.equal(groupLodgingHints([hint('2028-02-29'), hint('2028-03-01')])[0].nights, 2);
  assert.deepEqual(groupLodgingHints([]), []);
});
