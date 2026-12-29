import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePublicUrl} from './model.ts';
// Shared with PG17 tests: changing patterns must preserve both implementations.
export const urlCases:[string,boolean,string|null][]=[
 ['https://www.booking.com/hotel/kr/synthetic.html',false,'https://www.booking.com/hotel/kr/synthetic.html'],
 ['https://www.booking.com/hotel/kr/synthetic.html?aid=123&utm_source=demo',false,'https://www.booking.com/hotel/kr/synthetic.html'],
 ['https://www.agoda.com/synthetic/hotel/seoul-kr.html',false,'https://www.agoda.com/synthetic/hotel/seoul-kr.html'],
 ['https://www.hotels.com/ho123.Synthetic.Hotel-Information',false,'https://www.hotels.com/ho123.Synthetic.Hotel-Information'],
 ['https://www.expedia.com/Seoul-Hotels-Synthetic.h123.Hotel-Information',false,'https://www.expedia.com/Seoul-Hotels-Synthetic.h123.Hotel-Information'],
 ['https://synthetic-hotel.test/rooms/suite',false,'https://synthetic-hotel.test/rooms/suite'],
 ['https://www.google.com/maps/place/SyntheticHotel',true,'https://www.google.com/maps/place/SyntheticHotel'],
 ['https://map.naver.com/p/search/SyntheticHotel',true,'https://map.naver.com/p/search/SyntheticHotel'],
 ['https://map.kakao.com/link/map/SyntheticHotel',true,'https://map.kakao.com/link/map/SyntheticHotel'],
 ['https://maps.apple.com/place/SyntheticHotel',true,'https://maps.apple.com/place/SyntheticHotel'],
 ['https://maps.apple.com/?q=SyntheticHotel',true,'https://maps.apple.com/?q=SyntheticHotel'],
 ['https://www.google.com/maps/search/?api=1&query=SyntheticHotel&utm_source=demo',true,'https://www.google.com/maps/search/?api=1&query=SyntheticHotel'],
 ['https://map.naver.com/p/entry/place/12345',true,'https://map.naver.com/p/entry/place/12345'],
 ['https://maps.app.goo.gl/Abc123',true,'https://maps.app.goo.gl/Abc123'],
 ...['manage','mybooking','order','confirmation','checkout','account'].map(p=>[`https://www.booking.com/${p}/synthetic`,false,null] as [string,boolean,null]),
 ...['token','auth','sig','pin','booking_number','order_id','unknown'].map(p=>[`https://www.booking.com/hotel/kr/synthetic.html?${p}=secret`,false,null] as [string,boolean,null]),
 ['http://synthetic-hotel.test/rooms',false,null],['https://user:password@synthetic-hotel.test/rooms',false,null],
 ['https://synthetic-hotel.test:443/rooms',false,null],['https://synthetic-hotel.test/rooms#secret',false,null],
 ['https://www.booking.com.evil.test/hotel/kr/synthetic.html',false,null],
 ['https://synthetic-hotel.test/%6danage',false,null],['https://map.kakao.com/link/map/Hotel?pin=123',true,null],
];
test('reviewed public hotel and map URL policy rejects private paths and parameters',()=>{
 for(const [url,map,expected] of urlCases)if(expected===null)assert.throws(()=>normalizePublicUrl(url,map),undefined,url);else assert.equal(normalizePublicUrl(url,map),expected,url);
});
