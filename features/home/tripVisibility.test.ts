import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterHomeTrips, homeAvailableGroups } from './tripVisibility.ts';

const trips = [null, 'mine', 'other'].map((group_id, i) => ({ id: `${i}`, name: '旅程', start_date: '2026-11-29', end_date: null, cover_url: null, group_id }));
const groups = ['mine', 'other'].map(id => ({ id, name: id, color: '#123456', icon: '', created_at: '' }));

test('未驗證身分不可透過公開旅程或群組篩選看資料', () => {
  const viewer = { isAdmin: false, myId: null, myGroupIds: ['mine'] };
  assert.deepEqual(filterHomeTrips(trips, viewer, null), []);
  assert.deepEqual(filterHomeTrips(trips, viewer, 'mine'), []);
  assert.deepEqual(homeAvailableGroups(groups, viewer), []);
});

test('一般成員僅看公開與同組，群組篩選不擴大可見範圍', () => {
  const viewer = { isAdmin: false, myId: 'me', myGroupIds: ['mine'] };
  assert.deepEqual(filterHomeTrips(trips, viewer, null).map(trip => trip.id), ['0', '1']);
  assert.deepEqual(filterHomeTrips(trips, viewer, 'mine').map(trip => trip.id), ['1']);
  assert.deepEqual(filterHomeTrips(trips, viewer, 'other'), []);
  assert.deepEqual(homeAvailableGroups(groups, viewer).map(group => group.id), ['mine']);
});

test('管理員保留完整旅程、群組及篩選能力', () => {
  const viewer = { isAdmin: true, myId: null, myGroupIds: [] };
  assert.equal(filterHomeTrips(trips, viewer, null).length, 3);
  assert.deepEqual(filterHomeTrips(trips, viewer, 'other').map(trip => trip.id), ['2']);
  assert.equal(homeAvailableGroups(groups, viewer).length, 2);
});
