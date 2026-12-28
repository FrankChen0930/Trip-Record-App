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

test('AI previews preserve their login return path and wait for the initial session reset',()=>{
 for(const pathname of ['/ai-confirm/44000000-0000-4000-8000-000000000001','/trip/44000000-0000-4000-8000-000000000002/ai-confirm/44000000-0000-4000-8000-000000000001']) {
  assert.equal(bridgeGate({pathname,loading:true}),'loading');
  assert.equal(bridgeGate({pathname,loading:false}),'children');
 }
});
