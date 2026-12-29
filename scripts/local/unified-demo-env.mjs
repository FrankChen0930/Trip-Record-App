// Explicit disposable-p opt-in; credentials stay in the ignored p directory.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {instance} from './common.mjs';
export function unifiedDemoEnv(o, s, enabled=process.env.LOCAL_UNIFIED_DEMO) {
 if(enabled!=='1') return {};
 assert.equal(o.layer,'p');assert.equal(o.port,3200);
 assert.equal(s.API_URL,'http://127.0.0.1:55621');
 const {broker}=JSON.parse(readFileSync(join(instance('p').directory,'unified-demo-app.json'),'utf8'));
 const db=new URL(broker);
 assert.equal(db.protocol,'postgresql:');assert.equal(db.hostname,'127.0.0.1');
 assert.equal(db.port,'55622');assert.equal(db.pathname,'/postgres');
 assert.equal(db.username,'ai_connect_unified_demo');assert.equal(db.search,'');assert.equal(db.hash,'');
 return {AI_CONNECT_ENABLED:'true',AI_CONNECT_WRITES_ENABLED:'true',AI_CONNECT_ORIGIN:'http://127.0.0.1:3200',
  AI_CONNECT_ALLOWED_REDIRECT_URIS:'http://127.0.0.1:3200/synthetic-callback',AI_CONNECT_BROKER_DATABASE_URL:broker,
  AI_CONNECT_SUPABASE_URL:s.API_URL,AI_CONNECT_SUPABASE_ANON_KEY:s.ANON_KEY,AI_CONNECT_SUPABASE_JWT_SECRET:s.JWT_SECRET};
}
