import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeFileResult } from './test-db-real.mjs';
test('real runner requires successful test exit, nonzero assertions and reviewed metadata evidence',()=>{
 const file='import-adapter.test.mjs',output='# REVIEWED_SQL_PROVEN\n# pass 18\n# fail 0\n';
 assert.deepEqual(summarizeFileResult(file,true,{output,code:0}),{pass:18,fail:0,proofs:1,coverage:'reviewed_group'});
 for(const result of [{output,code:1},{output:'# pass 18\n# fail 0',code:0},{output:'# REVIEWED_SQL_PROVEN\n# pass 0\n# fail 0',code:0},{output:'',code:null}]) assert.ok(summarizeFileResult(file,true,result).fail>0);
 assert.equal(summarizeFileResult(file,true,{output:output.replace('# fail 0','# fail 2'),code:1}).fail,2);
});
test('real runner separates rollback/original and unrelated groups from reviewed assertions',()=>{
 const result={output:'# pass 1\n# fail 0',code:0};
 assert.equal(summarizeFileResult('staging-layers.test.mjs',true,result).fail,0);
 assert.equal(summarizeFileResult('baseline.test.mjs',true,result).coverage,'not_applicable_or_original_by_design');
 assert.equal(summarizeFileResult('import-adapter.test.mjs',false,result).fail,0);
 assert.equal(summarizeFileResult('import-read-perf.test.mjs',true,{...result,output:'# REVIEWED_SQL_PROVEN\n'+result.output}).coverage,'original_apply_rollback_mixed');
});
