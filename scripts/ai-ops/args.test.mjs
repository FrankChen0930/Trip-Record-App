import test from 'node:test';
import assert from 'node:assert/strict';
import { demoArgs } from './args.mjs';
import { exactApi } from './real.mjs';
test('CLI refuses other layers, custom identities, production and extra transport fields before opening a target',()=>{
 assert.equal(demoArgs(['--layer','mock','--as','organizer','flow'],{}).layer,'mock');
 for(const layer of ['b','c','remote','http://127.0.0.1:3000']) assert.throws(()=>demoArgs(['--layer',layer,'--as','organizer','flow'],{}),/AI_OPS_LAYER/);
 for(const role of ['owner@example.test','44000000-0000-4000-8000-000000000001','owner']) assert.throws(()=>demoArgs(['--layer','p','--as',role,'flow'],{}),/NAMED_ROLE/);
 for(const input of ['{"actor":"organizer"}','{"channel":"human"}','{"userId":"fake"}','{"operation":"list_trips"}','[]']) assert.throws(()=>demoArgs(['--layer','p','--as','member','get_itinerary',input],{}),/AI_OPS_ARGUMENTS/);
 for(const env of [{NODE_ENV:'production'},{VERCEL_ENV:'preview'},{TRIP_RECORD_EXPECTED_ENV:'production'}]) assert.throws(()=>demoArgs(['--layer','p','--as','member','flow'],env),/DEVELOPMENT_ONLY/);
 for(const api of ['https://example.test','http://127.0.0.1:3000','http://127.0.0.1:55521','http://localhost:55621']) assert.throws(()=>exactApi({API_URL:api}),/P_API_ONLY/);
 exactApi({API_URL:'http://127.0.0.1:55621'});
});

test('seed-extra accepts only p organizer and no payload',()=>{
 assert.equal(demoArgs(['--layer','p','--as','organizer','seed-extra'],{}).operation,'seed-extra');
 for(const layer of ['mock','pglite']) assert.throws(()=>demoArgs(['--layer',layer,'--as','organizer','seed-extra'],{}),/SEED_P_ORGANIZER/);
 assert.throws(()=>demoArgs(['--layer','p','--as','member','seed-extra'],{}),/SEED_P_ORGANIZER/);
 assert.throws(()=>demoArgs(['--layer','p','--as','organizer','seed-extra','{"day":0}'],{}),/ARGUMENTS/);
});
