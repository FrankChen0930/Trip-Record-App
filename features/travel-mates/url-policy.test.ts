import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePublicUrl} from './model.ts';
import {urlCases} from '../../tests/fixtures/shared-booking-urls.ts';
test('reviewed public hotel and map URL policy rejects private paths and parameters',()=>{
 for(const [url,map,expected] of urlCases)if(expected===null)assert.throws(()=>normalizePublicUrl(url,map),undefined,url);else assert.equal(normalizePublicUrl(url,map),expected,url);
});
