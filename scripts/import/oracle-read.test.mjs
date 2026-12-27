import test from 'node:test';
import assert from 'node:assert/strict';
import { seedOracle, diffCounts } from './oracle-read.mjs';
test('known synthetic seed oracle sorts IDs, maps currency fallback, zero and unknown independently',()=>{
 const rows=[{id:'b',title:'合成既有候選 3'},{id:'a',title:'合成既有候選 5'},{id:'c',title:'合成既有候選 4'},{id:'d',title:'合成既有候選 9'}];
 const result=seedOracle({rows,version:'raw-version',excluded:['d'],unknown:['c']});
 assert.deepEqual(result.places.map(r=>r.id),['a','b','c']);
 assert.deepEqual(result.places[0].fields.estimated_cost,{value:{amount_minor:'0',currency:'KRW'},state:'value',locked:false});
 assert.deepEqual(result.places[1].fields.estimated_cost.value,{amount_minor:'3000',currency:'TWD'});
 assert.deepEqual(result.places[2].fields.estimated_cost,{value:null,state:'cleared',locked:null});
 assert.equal(result.places[0].fields.address.locked,false);assert.equal(result.places[0].fields.hours.locked,null);
 assert.equal(result.places[0].fields.intent.value,'discuss');
 assert.deepEqual(seedOracle({rows:[{id:'x',title:'合成既有候選 4'}],version:'v'}).places[0].fields.estimated_cost.value,{amount_minor:'40',currency:'KRW'});
 assert.equal(seedOracle({rows:[{id:'x',title:'合成既有候選 2'}],version:'v'}).places[0].fields.estimated_cost.value.currency,'JPY');
});
test('oracle detects missing/extra/reordered rows, version, private records and forbidden text without printing content',()=>{
 const expected=seedOracle({rows:[{id:'a',title:'合成既有候選 1'},{id:'b',title:'合成既有候選 2'}],version:'v',records:[{id:'mine-2'},{id:'mine-1'}]});
 assert.ok(Object.values(diffCounts(structuredClone(expected),expected)).every(v=>v===0));
 for(const mutate of [r=>r.places.pop(),r=>r.places.reverse(),r=>r.places.push({id:'extra'}),r=>r.places[0].fields.estimated_cost.value.amount_minor='999']) {
  const actual=structuredClone(expected);mutate(actual);assert.equal(diffCounts(actual,expected).places,1);
 }
 const reordered=structuredClone(expected);reordered.records.reverse();assert.equal(diffCounts(reordered,expected).records,1);
 const bad={...expected,version:'wrong',records:[{id:'foreign',payload:'private-marker'}]};
 assert.deepEqual(diffCounts(bad,expected,{forbiddenIds:['foreign'],forbiddenText:['private-marker']}),{shape:0,version:1,places:0,records:1,forbidden:2});
 assert.throws(()=>seedOracle({rows:[{id:'a',title:'real content'}],version:'v'}),/ORACLE_SEED_TITLE/);
});
