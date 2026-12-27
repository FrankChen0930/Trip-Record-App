import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewSelection, toggleSelection } from './selection.ts';

test('conversation previews always start empty; file JSON keeps all confirmable refs', () => {
  const refs = ['one', 'two', 'three'];
  assert.deepEqual(previewSelection('conversation', refs), []);
  const selected = previewSelection('advanced', refs);
  assert.deepEqual(selected, refs);
  assert.notEqual(selected, refs);
  assert.deepEqual(previewSelection('conversation', []), []);
});

test('only confirmable rows can be ticked, repeated ticks never duplicate, clear does not mutate prior selection', () => {
  const refs = ['one', 'two'];
  let selected = toggleSelection([], refs, 'one', true);
  selected = toggleSelection(selected, refs, 'one', true);
  assert.deepEqual(selected, ['one']);
  assert.deepEqual(toggleSelection(selected, refs, 'duplicate', true), ['one']);
  assert.deepEqual(toggleSelection(selected, refs, 'rejected', true), ['one']);
  assert.deepEqual(toggleSelection(selected, refs, 'one', false), []);
  assert.deepEqual(selected, ['one']);
});

test('new preview resets previous ticks even for unchanged refs; changed version cannot retain old refs', () => {
  const refs = ['one', 'two'];
  const selected = toggleSelection(previewSelection('conversation', refs), refs, 'one', true);
  assert.deepEqual(selected, ['one']);
  assert.deepEqual(previewSelection('conversation', refs), []);
  assert.deepEqual(previewSelection('conversation', ['two', 'three']), []);
  assert.deepEqual(toggleSelection(selected, ['two', 'three'], 'three', true), ['three']);
});
