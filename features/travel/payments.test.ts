import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentTotals,hotelChanges,type PaymentEvent } from './payments.ts';
import { instant,tonightStays } from './selection.ts';
import { nights } from '../../lib/domain/time.ts';
import type { Stay } from './types.ts';
const event=(decision:PaymentEvent['decision'],currency:PaymentEvent['currency']='KRW')=>({id:'demo-payment',decision,currency,total_minor:100000,amount_minor:30000} as PaymentEvent);
test('B09 paid/pending independent of accounting decision; currencies remain separate',()=>{
 for(const decision of ['reject','later','accept'] as const) {
  const t=paymentTotals([event(decision)])[0];assert.equal(t.paid,BigInt(30000));assert.equal(t.pending,BigInt(70000));assert.equal(t.actual,BigInt(decision==='accept'?30000:0));
 }
 assert.equal(paymentTotals([event('accept'),event('reject','TWD')]).length,2);
 assert.equal(paymentTotals([{...event('accept'),amount_minor:0}])[0].actual,BigInt(0));
 assert.deepEqual(paymentTotals([]),[]);
});
test('B10 actual elapsed time across Taipei and Seoul is 2h30',()=>{
 assert.equal((instant('2027-01-16T11:30','Asia/Seoul')-instant('2027-01-16T08:00','Asia/Taipei'))/60000,150);
});
test('B11 5D4N is two stays; checkout excluded and change needs common guests',()=>{
 const stays=[{id:'demo-a',name:'合成旅店甲',check_in_local:'2027-01-16T15:00',check_out_local:'2027-01-18T11:00',tz:'Asia/Seoul'},{id:'demo-b',name:'合成旅店乙',check_in_local:'2027-01-18T15:00',check_out_local:'2027-01-20T11:00',tz:'Asia/Seoul'}] as Stay[];
 assert.equal(stays.reduce((n,s)=>n+nights(s.check_in_local.slice(0,10),s.check_out_local.slice(0,10)),0),4);
 assert.deepEqual(tonightStays(stays,new Date('2027-01-18T00:00:00Z')).map(s=>s.id),['demo-b']);
 assert.equal(hotelChanges(stays,stays.map(s=>({stay_id:s.id,member_id:'demo-me'}))).length,1);
 assert.equal(hotelChanges(stays,[{stay_id:'demo-a',member_id:'demo-me'},{stay_id:'demo-b',member_id:'demo-other'}]).length,0);
});
