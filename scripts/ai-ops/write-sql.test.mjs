import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { confirmationManifest, confirmationTransaction, assertConfirmationMetadata } from './write-sql.mjs';
import { stagingDatabase } from '../../tests/db/staging-bootstrap.mjs';
test('test-only manifest pins sources, new functions only and complete rollback',()=>{
 const m=confirmationManifest(),source=readFileSync(m.apply.path,'utf8'),rollback=readFileSync(m.rollback.path,'utf8');
 assert.equal(Object.keys(m.functions).length,3);
 assert.doesNotMatch(source,/create or replace|alter (role|table|function)|create (role|policy)|grant .* on (public\.(trip|app_import)|schema app_import)/i);
 for(const fn of Object.keys(m.functions)) assert.ok(rollback.includes('drop function public.'+fn+'('));
 for(const path of ['supabase/staging/upgrade.json','supabase/staging/provenance.json']) assert.doesNotMatch(readFileSync(path,'utf8'),/phase4b2/);
});
test('migration transaction verifies exact old function and policy snapshots before commit',async()=>{
 const db=await stagingDatabase();
 try {
  // Exercise PL/pgSQL syntax and drift comparison independently of business fixtures.
  const query=confirmationTransaction('begin; select 1; commit;',[],{policies:null,flags:null});
  await assert.rejects(db.exec(query),/P4B2_EXISTING_OBJECT_DRIFT/);
 } finally {await db.close();}
});
test('definer metadata records owner attributes and rejects non-postgres BYPASSRLS',()=>{
 const m=confirmationManifest();
 const rows=Object.keys(m.functions).sort().map(name=>({name,digest:m.functions[name],definer:true,config:['search_path=""'],owner:'postgres',rolsuper:true,rolbypassrls:true,authenticated:true,anon:false,public_execute:false}));
 assertConfirmationMetadata(rows,m);
 assertConfirmationMetadata(rows.map(r=>({...r,owner:'synthetic_owner',rolsuper:false,rolbypassrls:false})),m);
 assert.throws(()=>assertConfirmationMetadata(rows.map(r=>({...r,owner:'synthetic_owner'})),m),/P4B2_UNEXPECTED_OWNER_BYPASSRLS/);
 for(const field of ['owner','rolsuper','rolbypassrls']) assert.throws(()=>assertConfirmationMetadata(rows.map(r=>{const row={...r};delete row[field];return row;}),m));
});
