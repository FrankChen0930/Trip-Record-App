/** Opt-in read trial. Reuses reviewed transaction/metadata protections. No connection on import. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { functionSnapshotSQL, perfTransaction } from '../local/perf-sql.mjs';
export const manifest = JSON.parse(readFileSync(new URL('../../supabase/phase4b/perf-only.json', import.meta.url)));
export function source(which) {
 assert.ok(['apply','rollback'].includes(which));
 const f=manifest[which];
 assert.match(f.path,/^supabase\/phase4b\/\d+_import_read_ab(?:\.rollback)?\.sql$/);
 const sql=readFileSync(new URL('../../'+f.path,import.meta.url),'utf8');
 assert.equal(createHash('sha256').update(sql).digest('hex'),f.sha256);
 return sql;
}
export const metadata = async db => (await db.query(functionSnapshotSQL)).rows[0].jsonb_agg;
export const switchSQL = (which,baseline) => perfTransaction(source(which),baseline,which);
export function candidateStatements(which,trip) {
 assert.match(trip,/^[0-9a-f-]{36}$/);
 const body=source(which).split('as $$')[1].split('$$;')[0];
 return body.split(';').filter(s=>s.includes('into candidates')||s.includes('into places')).map(s=>s
  .replace(/into candidates, places|into candidates|into places/g,'')
  .replaceAll('p_trip',`'${trip}'::uuid`).replaceAll('trip_currency',"'KRW'::text").trim());
}
export function planCounts(plan) {
 const counts={candidate_scans:0,candidate_rows:0,shared_hit_blocks:plan['Shared Hit Blocks']??null,shared_read_blocks:plan['Shared Read Blocks']??null};
 const walk=p=>{
  if(p['Relation Name']==='trip_bucket_list' && /Scan/.test(p['Node Type'])) {
   counts.candidate_scans+=p['Actual Loops'];counts.candidate_rows+=p['Actual Rows']*p['Actual Loops'];
  }
  for(const c of p.Plans??[])walk(c);
 };
 walk(plan);return counts;
}

// Policies plus table RLS flags; only read, never rewrite policies or roles.
export const rlsSnapshotSQL = `select jsonb_build_object('policies',
 (select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p),
 'flags',(select jsonb_agg(jsonb_build_array(n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity) order by n.nspname,c.relname)
 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','app_import') and c.relkind='r'));`;
