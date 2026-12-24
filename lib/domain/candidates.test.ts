/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addToList, removeFromList, candidateState, schedule, unschedule } from './candidates.ts';
import type { Candidate, ScheduleLink } from './candidates.ts';
test('B02 three lists remove one keeps two; schedule twice undo one stays scheduled; last restores intent', () => {
  const original: Candidate = { id: 'c', placeId: 'p', intent: 'must', listIds: [], note: '範例備註', sourceIds: ['source'], ticketIds: ['ticket'] };
  const candidate = removeFromList(['a', 'b', 'c'].reduce(addToList, original), 'b');
  assert.deepEqual(candidate.listIds, ['a', 'c']);
  assert.equal(addToList(candidate, 'a').listIds.length, 2);
  let links: ScheduleLink[] = [];
  links = schedule(links, { itemId: 'day1', candidateId: 'c', planId: 'A' });
  links = schedule(links, { itemId: 'day2', candidateId: 'c', planId: 'A' });
  links = schedule(links, { itemId: 'other-plan', candidateId: 'c', planId: 'B' });
  assert.equal(candidateState(candidate, links, 'A'), 'scheduled');
  links = unschedule(links, 'day1');
  assert.equal(candidateState(candidate, links, 'A'), 'scheduled');
  links = unschedule(links, 'day2');
  assert.equal(candidateState(candidate, links, 'A'), 'must');
  assert.equal(candidateState(candidate, links, 'B'), 'scheduled');
  assert.equal(candidate.note, original.note); assert.deepEqual(candidate.sourceIds, original.sourceIds);
  assert.deepEqual(original.listIds, []);
});
test('B02 scheduling retries idempotent and conflicting item identity rejected', () => {
  const link = { itemId: 'i', candidateId: 'c', planId: 'A' };
  assert.equal(schedule(schedule([], link), link).length, 1);
  assert.throws(() => schedule([link], { ...link, candidateId: 'other' }));
});
