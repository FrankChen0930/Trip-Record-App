import {test} from 'node:test';
import assert from 'node:assert/strict';
import {unifiedDemoEnv} from './unified-demo-env.mjs';
test('demo opt-in refuses every non-p layer, wrong app port and non-p API before reading credentials',()=>{
 assert.deepEqual(unifiedDemoEnv({layer:'p',port:3200},{},undefined),{});
 for(const layer of ['b','c'])assert.throws(()=>unifiedDemoEnv({layer,port:3200},{API_URL:'http://127.0.0.1:55621'},'1'));
 assert.throws(()=>unifiedDemoEnv({layer:'p',port:3000},{API_URL:'http://127.0.0.1:55621'},'1'));
 for(const API_URL of ['http://127.0.0.1:55521','https://example.test'])assert.throws(()=>unifiedDemoEnv({layer:'p',port:3200},{API_URL},'1'));
});
