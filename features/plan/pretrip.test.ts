import {test} from 'node:test';
import assert from 'node:assert/strict';
import {voteTally,placementCount,planComparison} from './pretrip.ts';
test('B03 neutral replies, non-voters, revoked/unbound excluded, change and withdrawal',()=>{
 const eligible=['a','b','c','d','e'];
 let votes=[{candidate_id:'c',member_id:'a',preference:3},{candidate_id:'c',member_id:'b',preference:2},{candidate_id:'c',member_id:'c',preference:-1},{candidate_id:'c',member_id:'d',preference:0},{candidate_id:'c',member_id:'revoked',preference:3}];
 assert.deepEqual(voteTally(votes,'c',eligible),{counts:[1,1,1,1,0],replied:4,total:5,missing:['e'],score:4});
 votes=votes.map(v=>v.member_id==='a'?{...v,preference:-3}:v);
 assert.equal(voteTally(votes,'c',eligible).score,-2);
 votes=votes.filter(v=>v.member_id!=='d');
 assert.equal(voteTally(votes,'c',eligible).replied,3);
});
test('B02 placements isolated by plan, remove last preserves original candidate intent and fields',()=>{
 const candidate={id:'c',intent:'must',price:0,address:'合成分店'};
 const items=[{id:'1',candidate_id:'c',plan_id:'A',day:1},{id:'2',candidate_id:'c',plan_id:'A',day:2},{id:'3',candidate_id:'c',plan_id:'B',day:1}];
 assert.equal(placementCount(items,'c','A'),2);
 assert.equal(placementCount(items.slice(1),'c','A'),1);
 assert.equal(placementCount(items.slice(2),'c','A'),0);
 assert.deepEqual(candidate,{id:'c',intent:'must',price:0,address:'合成分店'});
 assert.equal(planComparison(items,'A',[candidate]).cost,0);
 assert.equal(planComparison(items,'B',[]).cost,null);
 assert.equal(planComparison([],'C',[candidate]).cost,null);
});
