import test from 'node:test';
import assert from 'node:assert/strict';
import { avatarTone, initial, placeFor, sceneFor } from './scene.ts';

test('the selected destination wins over the trip name', () => {
  assert.equal(sceneFor('釜山', '韓國行'), 'busan');
  assert.equal(sceneFor(undefined, '合成韓國行・試用'), 'seoul');
  assert.equal(sceneFor('Unknown', null), 'coast');
});
test('a specific category decides and sights are refined by name', () => {
  assert.equal(placeFor('cafe', '海景店'), 'cafe');
  assert.equal(placeFor('attraction', '合成海雲台'), 'sea');
  assert.equal(placeFor('attraction', '無名'), 'palace');
  assert.equal(placeFor('constructor', ''), 'place');
  assert.equal(placeFor(null, '廣藏市場'), 'food');
});
test('avatars are stable and handle non-BMP names', () => {
  assert.equal(avatarTone('member-a'), avatarTone('member-a'));
  assert.ok(avatarTone('任何人') < 6);
  assert.equal(initial(' beta'), 'B');
  assert.equal(initial('FixtureAlpha'), 'FA');
  assert.equal(initial('alpha beta'), 'AB');
  assert.equal(initial('合成小明'), '合');
  assert.equal(initial('🙂x'), '🙂');
  assert.equal(initial(' '), '?');
});
