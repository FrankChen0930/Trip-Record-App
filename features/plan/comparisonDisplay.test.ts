import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparisonMoney, differentPlanTime } from './comparisonDisplay.ts';

test('comparison money puts the code first and groups integer digits without losing cents', () => {
  assert.equal(comparisonMoney('KRW', '26000'), 'KRW 26,000');
  assert.equal(comparisonMoney('USD', '12345678901234567890.40'), 'USD 12,345,678,901,234,567,890.40');
  assert.equal(comparisonMoney('TWD', '0.00'), 'TWD 0');
});

test('shared stops show changed times relative to the official plan', () => {
  const before = { plan_id: 'a', candidate_id: 'c', day: 1, start_time: '17:00:00' };
  const after = { ...before, plan_id: 'b', start_time: '16:00:00' };
  assert.equal(differentPlanTime(after, [before, after], 'a'), '時間不同 17:00 → 16:00');
  assert.equal(differentPlanTime(after, [after, { ...before, start_time: '16:00:00' }], 'a'), null);
  assert.equal(differentPlanTime(after, [after], 'a'), null);
  assert.equal(differentPlanTime({ ...after, start_time: null }, [before], 'a'), '時間不同 17:00 → 時間未定');
});
