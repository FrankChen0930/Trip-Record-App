/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePreferences } from './trip.ts';
import type { TravelPreferences } from './trip.ts';
test('B07 current instructions override trip and authorized defaults without mutating personal settings', () => {
  const personal: TravelPreferences = { pace: 'busy', dietaryNeeds: ['範例飲食限制'], shopping: true, walkingMinutes: 60 };
  const before = structuredClone(personal);
  const result = resolvePreferences({ walkingMinutes: 0 }, { pace: 'slow', shopping: false }, personal, true);
  assert.equal(result.pace, 'slow'); assert.equal(result.shopping, false); assert.equal(result.walkingMinutes, 0);
  result.dietaryNeeds = [];
  assert.deepEqual(personal, before);
});
test('B07 unauthorized private defaults absent and unspecified preferences create no constraints', () => {
  assert.deepEqual(resolvePreferences({}, {}, { dietaryNeeds: ['範例私密限制'] }, false), {});
  assert.deepEqual(resolvePreferences({}, {}, undefined, true), {});
});
