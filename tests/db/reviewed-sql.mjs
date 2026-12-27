/** Explicit test-only opt-in; never part of an application/upgrade manifest. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { perfManifest, perfTransaction, functionSnapshotSQL, assertPrivileges } from '../../scripts/local/perf-sql.mjs';
export const reviewedMode = () => process.env.DB_TEST_REVIEWED_SQL === '1';
export const reviewedMetadataSQL = `select md5(p.prosrc) digest, r.rolname owner, p.prosecdef secdef,
 p.proconfig config, r.rolsuper, r.rolbypassrls, r.rolcanlogin, r.rolinherit,
 has_function_privilege('authenticated',p.oid,'execute') authenticated,
 has_function_privilege('anon',p.oid,'execute') anon,
 exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) where grantee=0 and privilege_type='EXECUTE') public_execute
 from pg_proc p join pg_roles r on r.oid=p.proowner where p.oid='public.app_import_read(uuid)'::regprocedure`;
export function assertReviewedMetadata(m) {
 assert.deepEqual(m,{digest:'e47f7a2468fab08224dcfaf302bad3af',owner:'app_import_adapter',secdef:true,
  config:['search_path=""'],rolsuper:false,rolbypassrls:false,rolcanlogin:false,rolinherit:false,
  authenticated:true,anon:false,public_execute:false});
}
export async function proveReviewed(db, force = false) {
 if (!force && !reviewedMode()) return;
 assertReviewedMetadata((await db.query(reviewedMetadataSQL)).rows[0]);
 console.log('REVIEWED_SQL_PROVEN md5=e47f7a2468fab08224dcfaf302bad3af owner=app_import_adapter secdef=true search_path=empty authenticated=true anon=false public=false');
}
export async function applyReviewed(db) {
 if (!reviewedMode()) return;
 const before=(await db.query(functionSnapshotSQL)).rows[0].jsonb_agg;
 await db.exec(perfTransaction(await readFile(perfManifest().apply.path,'utf8'),before,'apply'));
 assertPrivileges(before,(await db.query(functionSnapshotSQL)).rows[0].jsonb_agg);
 await proveReviewed(db);
 console.log('REVIEWED_SQL_ACTIVE md5=e47f7a2468fab08224dcfaf302bad3af owner=app_import_adapter secdef=true search_path=empty privileges=unchanged');
}
