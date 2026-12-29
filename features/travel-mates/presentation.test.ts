import test from 'node:test';
import assert from 'node:assert/strict';
import { localDate, localTime, zoneCity, sharedTitle, sharedWhen, sharedZoneTitle } from './presentation.ts';
const flight = {kind:'flight' as const, summary:{name:'航班',flight_no:'ZZ303',dep_airport:'TPE',arr_airport:'ICN',dep_local:'2035-01-16 09:00:00',arr_local:'2035-01-16T12:00:00',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul'}};
test('shared display preserves source local wall time, omits seconds, and retains IANA metadata',()=>{
 assert.equal(sharedTitle(flight),'ZZ303 TPE→ICN');
 assert.equal(sharedWhen(flight),'1/16 09:00→12:00');
 assert.equal(sharedWhen(flight,true),'09:00→12:00');
 assert.equal(sharedZoneTitle(flight),'Asia/Taipei → Asia/Seoul（當地時間）');
 assert.equal(zoneCity(flight.summary.dep_tz),'台北');
 assert.equal(zoneCity('Australia/Sydney'),'Sydney');
 assert.equal(localTime(flight.summary.dep_local),'1/16 09:00');
});
test('overnight and date-line flights retain both distinct local dates',()=>{
 assert.equal(sharedWhen({...flight,summary:{...flight.summary,arr_local:'2035-01-17T01:00:00'}}),'1/16 09:00→1/17 01:00');
 assert.equal(sharedWhen({...flight,summary:{...flight.summary,arr_local:'2035-01-15T22:00:00'}},true),'09:00→1/15 22:00');
});
test('lodging preview is a short date range and partial values have readable fallbacks',()=>{
 const lodging={kind:'lodging' as const,summary:{name:'合成歷史旅店',check_in:'2035-01-16',check_out:'2035-01-20'}};
 assert.equal(sharedTitle(lodging),'合成歷史旅店');
 assert.equal(sharedWhen(lodging),'1/16–1/20');
 assert.equal(sharedZoneTitle(lodging),undefined);
 assert.equal(localDate(''),'日期待確認');
 assert.equal(localTime(''),'日期待確認 時間待確認');
});
