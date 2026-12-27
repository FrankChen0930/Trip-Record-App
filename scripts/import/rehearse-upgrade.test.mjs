import test from 'node:test';
import assert from 'node:assert/strict';
import { digest, tableDigest, summarizeFunctions, assertPreserved } from './rehearse-upgrade.mjs';
test('rehearsal digest ignores row/key order but preserves duplicates, nested array order and null versus missing',()=>{
 const rows=[{id:'a',payload:{z:0,a:null}},{id:'b',items:[1,2]}];
 assert.equal(tableDigest(rows),tableDigest([{items:[1,2],id:'b'},{payload:{a:null,z:0},id:'a'}]));
 assert.notEqual(tableDigest(rows),tableDigest([...rows,rows[0]]));
 assert.notEqual(digest({items:[1,2]}),digest({items:[2,1]}));
 assert.notEqual(digest({a:null}),digest({}));assert.notEqual(digest(0),digest(null));
});
test('rehearsal catches data, receipts, undo visibility, permissions and helper drift separately',()=>{
 const before={data:'d',receipts:'r',receiptChecks:[{visible:true,undo:'u'}],functions:summarizeFunctions([{signature:'app_import_read(uuid)',definition:'old',owner:'adapter'},{signature:'helper()',definition:'helper',owner:'postgres'}])};
 const after=structuredClone(before);after.functions.find(f=>f.signature==='app_import_read(uuid)').definitionSha256='reviewed';
 assert.doesNotThrow(()=>assertPreserved(before,after));
 for(const [key,value,reason] of [['data','changed','DATA'],['receipts','changed','RECEIPT'],['receiptChecks',[],'UNDO_VISIBILITY']]) assert.throws(()=>assertPreserved(before,{...after,[key]:value}),new RegExp(`LOCAL_REHEARSE_${reason}_DRIFT`));
 const acl=structuredClone(after);acl.functions[0].owner='other';assert.throws(()=>assertPreserved(before,acl),/PRIVILEGE_DRIFT/);
 const helper=structuredClone(after);helper.functions[1].definitionSha256='other';assert.throws(()=>assertPreserved(before,helper),/HELPER_DRIFT/);
});
