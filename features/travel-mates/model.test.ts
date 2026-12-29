import test from 'node:test';
import assert from 'node:assert/strict';
import {flightSummary,lodgingSummary,parsePaste,pasteValue,promptFor,type SharedItem} from './model.ts';
import type {Flight,Stay} from '../travel/types.ts';
const item:SharedItem={id:'synthetic-item',trip_id:'synthetic-trip',kind:'lodging',summary:{name:'合成旅店',address:'合成街',check_in:'2035-01-16',check_out:'2035-01-20'},status:'pending',assignee:null,version:3};
test('paste matches current trip items, supports fullwidth and ASCII separators; fullwidth normalization only',()=>{
 const [line]=parsePaste('住宿｜合成旅店｜已預訂｜我負責',[item]);
 assert.equal(line.candidates[0],item);
 assert.deepEqual(pasteValue(line,item,'synthetic-me'),{kind:'lodging',summary:item.summary,status:'booked',assignee:'synthetic-me'});
 assert.equal(parsePaste('住宿 | 合成旅店 | 已取消 | 待指派',[item])[0].status,'cancelled');
 const air={...item,kind:'flight' as const,summary:{name:'ＤＥＭＯ１０１'}};
 assert.equal(parsePaste('航班｜DEMO101｜待確認｜保持負責人',[air])[0].candidates[0],air);
});
test('same names require a caller choice, unknown and different-kind names never create an item',()=>{
 const other={...item,id:'other',summary:{...item.summary,address:'另一合成街'}};
 const [ambiguous]=parsePaste('住宿｜合成旅店｜已預訂｜我負責',[item,other]);
 assert.equal(ambiguous.candidates.length,2);
 assert.equal(pasteValue(ambiguous,other,'me').summary.address,'另一合成街');
 assert.throws(()=>pasteValue(ambiguous,{...other,id:'foreign'},'me'));
 assert.equal(parsePaste('住宿｜不存在｜已預訂｜我負責',[item])[0].candidates.length,0);
 assert.equal(parsePaste('航班｜合成旅店｜已預訂｜我負責',[item])[0].candidates.length,0);
});
test('parser refuses malformed lines, invented states, extra private fields, empty or excessive input',()=>{
 for(const text of ['', '住宿｜合成旅店｜付款成功｜我負責','住宿｜合成旅店｜已預訂｜me@example.test','住宿｜合成旅店｜已預訂｜我負責｜BOOKING-CODE','x'.repeat(6001),Array(21).fill('住宿｜合成旅店｜已預訂｜我負責').join('\n')])assert.throws(()=>parsePaste(text,[item]));
});
test('prompt uses shared names/status only; no IDs, nicknames, private fields or invite codes',()=>{
 const prompt=promptFor([{...item,summary:{...item.summary,description:'DO-NOT-COPY',map_url:'https://example.test',booking_code:'DO-NOT-COPY'}}]);
 assert.match(prompt,/住宿｜合成旅店｜待確認｜保持負責人/);
 assert.doesNotMatch(prompt,/synthetic-item|synthetic-trip|DO-NOT-COPY|https:\/\//);
});
test('legacy share allowlist strips URLs/notes/private fields and uses lodging dates only',()=>{
 const stay={name:'合成旅店',address:'合成街',check_in_local:'2035-01-16T15:00:00',check_out_local:'2035-01-20T11:00:00',map_url:'https://example.test/manage?token=secret',notes:'BOOKING-CODE',total_price_minor:12345} as Stay;
 assert.deepEqual(lodgingSummary(stay),{name:'合成旅店',address:'合成街',check_in:'2035-01-16',check_out:'2035-01-20',description:'',map_url:'',website_url:''});
 const flight={flight_no:'DEMO101',dep_airport:'TPE',arr_airport:'ICN',dep_terminal:'1',arr_terminal:'2',dep_local:'2035-01-16 08:00:00',arr_local:'2035-01-16 11:00:00',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul',notes:'BOOKING-CODE'} as Flight;
 assert.equal(flightSummary(flight).dep_local,'2035-01-16T08:00:00');
 assert.doesNotMatch(JSON.stringify(flightSummary(flight)),/BOOKING-CODE|notes/);
});
test('date-only shared lodging excludes checkout; dateline flights remain on both local dates',async()=>{
 const {itemOnDate}=await import('./model.ts');
 assert.equal(itemOnDate(item,'2035-01-16'),true);assert.equal(itemOnDate(item,'2035-01-20'),false);
 assert.equal(itemOnDate({...item,kind:'flight',summary:{name:'DEMO101',dep_local:'2035-01-17T01:00',arr_local:'2035-01-16T19:00'}},'2035-01-16'),true);
});

test('shared validation rejects separated phones, payments and secret origins; normalizes preview',async()=>{
 const {validateSummary,normalizePublicUrl}=await import('./model.ts');
 for(const description of ['付款 NT$ 5000，訂位 ABCDEF','(02) 1234-5678','confirmation ABCDEF','USD 500','500 TWD','ABC123456789XYZ']) {
  assert.throws(()=>validateSummary('lodging',{name:'合成旅店',description}));
 }
 for(const dep_terminal of ['02 1234 5678','(02)1234','Terminal123'])assert.throws(()=>validateSummary('flight',{name:'DEMO101',dep_terminal}));
 for(const host of ['abcdef123456.example.test','aBcDeFgHiJkLmN.example.test','deadbeef.example.test','123e4567-e89b-12d3-a456-426614174000.example.test','a.b.c.d.example.test','abcdefghijklmnopqrstuvwx.example.test'])assert.throws(()=>normalizePublicUrl('https://'+host));
 assert.equal(normalizePublicUrl('https://WWW.example.test'),'https://www.example.test/');
 assert.equal(validateSummary('flight',{name:'DEMO101',dep_terminal:'T2',dep_airport:'TPE'}).dep_terminal,'T2');
});

test('seven-digit phones are private; structured dates, times and public flight names remain valid',async()=>{
 const {validateSummary}=await import('./model.ts');
 for(const key of ['name','address','description'])for(const text of ['電話 555-1234','555 1234','555.1234','(555)1234','555/1234','555+1234','5551234','12345678']) {
  assert.throws(()=>validateSummary('lodging',{...item.summary,[key]:text}),undefined,`${key}: ${text}`);
 }
 assert.doesNotThrow(()=>validateSummary('lodging',{...item.summary,check_in:'2027-01-15',check_out:'2027-01-16',description:'集合 14:30，步行 500 公尺'}));
 assert.doesNotThrow(()=>validateSummary('flight',{name:'BR 158',flight_no:'BR158',dep_local:'2027-01-15T14:30',arr_local:'2027-01-15T18:30'}));
 const stay={name:'合成旅店',address:'合成街',check_in_local:'2027-01-15T14:30',check_out_local:'2027-01-16T11:00',total_price_minor:123456789} as Stay;
 assert.doesNotThrow(()=>validateSummary('lodging',lodgingSummary(stay)));
});
