import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeFileResult } from './test-db-real.mjs';
test('real runner retains compact snapshot differences and rejects private or unknown keys',()=>{
 const marker='RESTORE_SNAPSHOT_DIFFER keys=catalog.publication,table_rows:1,sequences:2';
 const output=`# ${marker}\n# RESTORE_SNAPSHOT_DIFFER keys=private-table\n# RESTORE_SNAPSHOT_DIFFER keys=catalog.publication private-data\n# pass 0\n# fail 1\n`;
 assert.deepEqual(summarizeFileResult('production-restore.test.mjs',false,{output,code:1}).markers,[marker]);
});
test('real runner requires successful test exit, nonzero assertions and reviewed metadata evidence',()=>{
 const file='import-adapter.test.mjs',output='# REVIEWED_SQL_PROVEN\n# pass 18\n# fail 0\n';
 assert.deepEqual(summarizeFileResult(file,true,{output,code:0}),{pass:18,fail:0,skip:0,markers:[],proofs:1,coverage:'reviewed_group'});
 for(const result of [{output,code:1},{output:'# pass 18\n# fail 0',code:0},{output:'# REVIEWED_SQL_PROVEN\n# pass 0\n# fail 0',code:0},{output:'',code:null}]) assert.ok(summarizeFileResult(file,true,result).fail>0);
 assert.equal(summarizeFileResult(file,true,{output:output.replace('# fail 0','# fail 2'),code:1}).fail,2);
});
test('real runner reports skipped tests and the exact PG17 contention diagnostic',()=>{
 const marker='PG17_TWO_BACKENDS_BLOCKED_LAST_SLOT_AND_EXACT_REPLAY';
 const result=summarizeFileResult('ai-ops-draft.test.mjs',true,{output:`# ${marker}\n# pass 10\n# fail 0\n# skipped 0\n`,code:0});
 assert.equal(result.skip,0);assert.deepEqual(result.markers,[marker]);
 const skipped=summarizeFileResult('ai-ops-draft.test.mjs',true,{output:'# pass 9\n# fail 0\n# skipped 1\n',code:0});
 assert.equal(skipped.skip,1);assert.deepEqual(skipped.markers,[]);
});
test('real runner separates rollback/original and unrelated groups from reviewed assertions',()=>{
 const result={output:'# pass 1\n# fail 0',code:0};
 assert.equal(summarizeFileResult('staging-layers.test.mjs',true,result).fail,0);
 assert.equal(summarizeFileResult('baseline.test.mjs',true,result).coverage,'not_applicable_or_original_by_design');
 assert.equal(summarizeFileResult('import-adapter.test.mjs',false,result).fail,0);
 assert.equal(summarizeFileResult('import-read-perf.test.mjs',true,{...result,output:'# REVIEWED_SQL_PROVEN\n'+result.output}).coverage,'original_apply_rollback_mixed');
});
test('ai-create suite requires real multi-backend execution evidence and zero skips',()=>{
 const file='ai-create.test.mjs',proof='# PG17_AI_CREATE_TWO_BACKENDS_ONE_EXECUTION\n',counts='# pass 16\n# fail 0\n# skipped 0\n';
 assert.equal(summarizeFileResult(file,false,{output:proof+counts,code:0}).fail,0);
 assert.equal(summarizeFileResult(file,false,{output:counts,code:0}).fail,1);
 assert.equal(summarizeFileResult(file,false,{output:proof+counts.replace('# skipped 0','# skipped 1'),code:0}).fail,1);
});
test('travel-mates suite requires PG17 independent backend CAS proof and zero skips',()=>{
 const file='travel-mates.test.mjs',proof=['PG17_MATES_TWO_BACKENDS_ONE_VERSION_CONFLICT','PG17_MATES_SUSPENSION_THEN_ACCEPT_REFUSED','PG17_MATES_AI_PROPOSALS_ONE_VERSION_CONFLICT','PG17_MATES_REMOTE_ONE_VERSION_CONFLICT'].map(m=>'# '+m+'\n').join(''),counts='# pass 9\n# fail 0\n# skipped 0\n';
 assert.equal(summarizeFileResult(file,false,{output:proof+counts,code:0}).fail,0);
 assert.equal(summarizeFileResult(file,false,{output:counts,code:0}).fail,1);
 assert.equal(summarizeFileResult(file,false,{output:proof+counts.replace('# skipped 0','# skipped 1'),code:0}).fail,1);
});

test('unified suite requires both independent-backend general and linked-item CAS proofs and zero skips',()=>{
 const file='unified-ai.test.mjs',markers=['PG17_UNIFIED_TWO_BACKENDS_ONE_VERSION_CONFLICT','PG17_UNIFIED_LINKED_TWO_BACKENDS_ONE_VERSION_CONFLICT'];
 const counts='# pass 31\n# fail 0\n# skipped 0\n';
 const proof=markers.map(m=>'# '+m+'\n').join('');
 assert.equal(summarizeFileResult(file,false,{output:proof+counts,code:0}).fail,0);
 for(const marker of markers)assert.equal(summarizeFileResult(file,false,{output:proof.replace('# '+marker+'\n','')+counts,code:0}).fail,1);
 assert.equal(summarizeFileResult(file,false,{output:proof+counts.replace('# skipped 0','# skipped 1'),code:0}).fail,1);
});
