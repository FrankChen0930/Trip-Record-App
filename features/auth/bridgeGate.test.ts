import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bridgeGate } from './bridgeGate.ts';

test('OAuth consent waits for the bridge initial identity reset', () => {
  assert.equal(bridgeGate({ pathname: '/oauth/authorize', loading: true }), 'loading');
  assert.equal(bridgeGate({ pathname: '/oauth/authorize', loading: false }), 'children');
});

test('login stays accessible while the session loads', () => {
  assert.equal(bridgeGate({ pathname: '/login', loading: true }), 'children');
  assert.equal(bridgeGate({ pathname: '/login', loading: false }), 'children');
});

test('other paths wait for loading and then continue normal authorization', () => {
  assert.equal(bridgeGate({ pathname: '/trips', loading: true }), 'loading');
  assert.equal(bridgeGate({ pathname: '/trips', loading: false }), 'continue');
});
