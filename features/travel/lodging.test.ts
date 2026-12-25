import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lodgingHints,lodgingShares,validateRooms} from './lodging.ts';
import type {Stay} from './types.ts';
const stay=(id:string,start:string,end:string)=>({id,name:id,check_in_local:start+'T15:00',check_out_local:end+'T11:00',total_price_minor:101,currency:'KRW'} as Stay);
test('B11 five days four nights: two records, checkout excluded, change only for same guest',()=>{
 const stays=[stay('A','2027-01-16','2027-01-18'),stay('B','2027-01-18','2027-01-20'),stay('C','2027-01-16','2027-01-20')];
 const guests=[{stay_id:'A',member_id:'a'},{stay_id:'B',member_id:'a'},{stay_id:'C',member_id:'b'}];
 assert.deepEqual(lodgingHints('2027-01-16','2027-01-20',stays,guests,['a','b']),[{key:'a:2027-01-18:change',date:'2027-01-18',memberId:'a',kind:'change',names:['A','B']}]);
 assert.equal(lodgingHints('2027-01-16','2027-01-20',[],[],['a']).length,4);
 assert.deepEqual(lodgingHints(null,null,[],[],['a']),[]);
 assert.deepEqual(lodgingHints('2027-01-16','2027-01-16',[],[],['a']),[]);
});
test('B11 overlaps and gaps are advisory per guest, same-day checkout is no night, leap day included',()=>{
 const stays=[stay('A','2028-02-28','2028-03-01'),stay('B','2028-02-29','2028-03-01'),stay('day','2028-03-01','2028-03-01')];
 const hints=lodgingHints('2028-02-28','2028-03-02',stays,stays.map(s=>({stay_id:s.id,member_id:'a'})),['a']);
 assert.deepEqual(hints.map(h=>[h.date,h.kind]),[['2028-02-29','overlap'],['2028-03-01','gap']]);
});
test('B11 default and per room allocation keep exact minor-unit totals and deterministic remainders',()=>{
 assert.deepEqual(lodgingShares(stay('a','2027-01-16','2027-01-20'),['b','a']).map(s=>[s.memberId,s.money.amountMinor]),[['b','50'],['a','51']]);
 const rooms=[{name:'雙人房',room_type:'雙床',price_minor:101,member_ids:['a','b']},{name:'單人房',room_type:'',price_minor:200,member_ids:['c']}];
 const shares=lodgingShares({rooms,total_price_minor:301,currency:'TWD'},['a','b','c']);
 assert.deepEqual(shares.map(s=>s.money.amountMinor),['51','50','200']);
 assert.equal(shares.reduce((n,s)=>n+BigInt(s.money.amountMinor),BigInt(0)),BigInt(301));
 for(const bad of [[...rooms,{...rooms[0]}],[{...rooms[0],member_ids:['a']}],[{...rooms[0],price_minor:-1}],[{...rooms[0],price_minor:1.5}]])assert.throws(()=>validateRooms(bad,['a','b','c'],301,'TWD'));
 assert.throws(()=>validateRooms(rooms,['a','b','c'],300,'TWD'),/合計/);
 assert.throws(()=>validateRooms(rooms,['a','b','c'],null,null));
 assert.deepEqual(lodgingShares({total_price_minor:null,currency:null},['a']),[]);
});
