import test from 'node:test';
import assert from 'node:assert/strict';
import { traceAccumulator } from './ab-read-trace.mjs';
import { candidateStatements, planCounts } from './ab-read-sql.mjs';
test('nested trace counts SQL helper bodies and candidate aggregate buffers without summing inclusive RPC plans',()=>{
 const a=traceAccumulator([{name:'app_is_active_member()',body:'\n select true;\n'}]);
 a.accept({'Query Text':'SELECT true','Plan':{'Node Type':'Result'}});
 const scan={'Node Type':'Seq Scan','Relation Name':'trip_bucket_list','Actual Loops':1,'Actual Rows':200};
 a.accept({'Query Text':'select jsonb_agg(to_jsonb(c)) from public.trip_bucket_list c','Plan':{'Node Type':'Aggregate','Shared Hit Blocks':10,'Shared Read Blocks':2,Plans:[scan]}});
 a.accept({'Query Text':'select public.app_import_read($1)','Plan':{'Node Type':'Result','Shared Hit Blocks':100,'Shared Read Blocks':50}});
 assert.deepEqual(a.finish(),{statements:3,candidate_scans:1,candidate_rows:200,shared_hit_blocks:10,shared_read_blocks:2,calls:{'app_is_active_member()':1}});
 assert.throws(()=>traceAccumulator([]).finish(),/NO_NESTED_TRACE/);
});
test('plan extraction keeps raw composite c separate from payload and original ordered aggregates',()=>{
 const trip='00000000-0000-4000-8000-000000000080';
 const a=candidateStatements('rollback',trip),b=candidateStatements('apply',trip);
 assert.equal(a.length,2);assert.equal(b.length,1);
 assert.match(b[0],/jsonb_agg\(to_jsonb\(c\) order by c.id\)/);
 assert.match(b[0],/order by c.id\),'\[\]'/);
 assert.ok(!b[0].includes('into candidates'));assert.ok(!b[0].includes('p_trip'));
 assert.throws(()=>candidateStatements('apply',"';select 1"));
 assert.deepEqual(planCounts({'Node Type':'Aggregate',Plans:[{'Node Type':'Index Scan','Relation Name':'trip_bucket_list','Actual Loops':2,'Actual Rows':5}]}),{candidate_scans:2,candidate_rows:10,shared_hit_blocks:null,shared_read_blocks:null});
});
