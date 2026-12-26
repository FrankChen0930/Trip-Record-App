import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupWallet, localDate, todayWallet, tonightStays, segmentHints, safeTravelUrl, nextItinerary } from './selection.ts';
import { stayNights, flightMinutes } from '../../lib/domain/travel.ts';
import type { Wallet, Stay } from './types.ts';
const ticket=(id:string,time:string,tz='Asia/Seoul')=>({id,use_local:time,tz,reservation_status:'reserved',ticket_status:'received'} as Wallet);
test('today uses each ticket timezone and instant ordering, excludes non-holder / cancelled / used',()=>{
 const items=[ticket('later','2027-01-16T10:00'),ticket('first','2027-01-16T08:30'),ticket('taipei','2027-01-15T23:00','Asia/Taipei'),ticket('other','2027-01-16T08:00'),{...ticket('used','2027-01-16T09:00'),ticket_status:'used'} as Wallet];
 const holders=items.filter(w=>w.id!=='other').map(w=>({wallet_item_id:w.id,member_id:'demo-me'}));
 assert.deepEqual(todayWallet(items,holders,'demo-me',new Date('2027-01-16T00:00:00Z')).map(w=>w.id),['first','later']);
 assert.equal(localDate(new Date('2027-01-15T15:30:00Z'),'Asia/Seoul'),'2027-01-16');
 assert.equal(localDate(new Date('2027-01-15T15:30:00Z'),'Asia/Taipei'),'2027-01-15');
});
test('tonight includes check-in and excludes checkout date; multi-night remains one stay',()=>{
 const stays=[{id:'demo-stay',check_in_local:'2027-01-16T15:00',check_out_local:'2027-01-18T11:00',tz:'Asia/Seoul'} as Stay];
 assert.equal(tonightStays(stays,new Date('2027-01-16T00:00:00Z')).length,1);
 assert.equal(tonightStays(stays,new Date('2027-01-18T00:00:00Z')).length,0);
 assert.equal(stayNights({checkIn:{date:'2027-01-16'},checkOut:{date:'2027-01-18'}} as Parameters<typeof stayNights>[0]),2);
});
test('overnight flight duration and short connections use actual instants',()=>{
 const departure={date:'2027-01-16',time:'23:30',timeZone:'Asia/Taipei'},arrival={date:'2027-01-17',time:'03:00',timeZone:'Asia/Seoul'};
 assert.equal(flightMinutes({departure,arrival} as Parameters<typeof flightMinutes>[0]),150);
 assert.deepEqual(segmentHints(departure,arrival,{...arrival,time:'04:00'}),['跨日抵達','轉乘僅 60 分鐘，請確認緩衝時間']);
 assert.throws(()=>segmentHints(arrival,departure));
});
test('links accept only web schemes and malformed zones fail explicitly',()=>{
 assert.equal(safeTravelUrl('javascript:alert(1)'),null);
 assert.equal(safeTravelUrl('https://example.test/demo'),'https://example.test/demo');
 assert.throws(()=>localDate(new Date(),'invalid-zone'));
});

test('ordering across zones follows instants rather than lexical wall clocks',()=>{
 const items=[ticket('taipei','2027-01-16T09:00','Asia/Taipei'),ticket('seoul','2027-01-16T09:30','Asia/Seoul')];
 const holders=items.map(w=>({wallet_item_id:w.id,member_id:'demo-me'}));
 assert.deepEqual(todayWallet(items,holders,'demo-me',new Date('2027-01-16T00:00:00Z')).map(w=>w.id),['seoul','taipei']);
});

test('international date line arrival on the previous local day still gives a cross-day hint',()=>{
 const departure={date:'2027-01-17',time:'00:30',timeZone:'Asia/Seoul'};
 const arrival={date:'2027-01-16',time:'18:00',timeZone:'America/Los_Angeles'};
 assert.deepEqual(segmentHints(departure,arrival),['跨日抵達']);
});
test('next itinerary respects local date, Day 0, timed ordering and untimed fallback',()=>{
 const items=[{id:'untimed',day:0,start_time:null},{id:'past',day:0,start_time:'00:10:00'},{id:'next',day:0,start_time:'01:00:00'},{id:'tomorrow',day:1,start_time:'01:00:00'}];
 const now=new Date('2027-01-15T15:30:00Z');
 assert.equal(nextItinerary(items,'2027-01-17','Asia/Seoul',now)?.id,'next');
 assert.equal(nextItinerary(items,'2027-01-17','Asia/Taipei',now),undefined);
 assert.equal(nextItinerary(items,'2027-01-17','Asia/Seoul',new Date('2027-01-15T17:00:00Z'))?.start_time,null);
});

test('B06 shared Day 0 selects the same local date, including untimed activities',()=>{
 const now=new Date('2027-01-15T15:30:00Z');
 const items=[{id:'undated',day:0,start_time:null},{id:'fixed',day:0,start_time:'10:00'},{id:'next-day',day:1,start_time:'08:00'}];
 assert.equal(nextItinerary(items,'2027-01-16','Asia/Seoul',now,true)?.id,'fixed');
 assert.equal(nextItinerary([items[0]],'2027-01-16','Asia/Seoul',now,true)?.start_time,null);
 assert.equal(nextItinerary(items,'2027-01-16','Asia/Seoul',now,false)?.id,'next-day');
});

test('wallet buckets use ticket local calendars at midnight and retain untimed, used and cancelled tickets', () => {
  const items = [ticket('seoul', '2027-01-16T08:00'), ticket('taipei', '2027-01-16T08:00', 'Asia/Taipei'), ticket('past', '2027-01-14T08:00'), { ...ticket('used', '2027-01-16T09:00'), ticket_status: 'used' } as Wallet, { ...ticket('cancelled', '2027-01-16T09:00'), reservation_status: 'cancelled' } as Wallet, { ...ticket('unknown', ''), use_local: null, tz: null }];
  assert.deepEqual(groupWallet(items, new Date('2027-01-15T15:30:00Z')).map(g => [g.label, g.items.map(w => w.id)]), [
    ['今天', ['seoul', 'used', 'cancelled']], ['之後', ['taipei', 'unknown']], ['已過', ['past']],
  ]);
});
