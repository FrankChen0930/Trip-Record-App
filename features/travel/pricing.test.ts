import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingPrice, decimalPrice, displayPrice } from './pricing.ts';
test('original currency precision, zero and unknown amounts remain distinct',()=>{
 assert.deepEqual(bookingPrice('100000','KRW'),{price_minor:100000,currency:'KRW'});
 assert.deepEqual(bookingPrice('12.50','TWD'),{price_minor:1250,currency:'TWD'});
 assert.deepEqual(bookingPrice('0','KRW'),{price_minor:0,currency:'KRW'});
 assert.deepEqual(bookingPrice('','KRW'),{price_minor:null,currency:null});
 assert.equal(decimalPrice(1250,'TWD'),'12.50');
 assert.equal(decimalPrice(0,'TWD'),'0.00');
 assert.equal(decimalPrice(BigInt(-1),'TWD'),'-0.01');
 assert.equal(decimalPrice(BigInt('18014398509481982'),'TWD'),'180143985094819.82');
 assert.throws(()=>bookingPrice('1.2','KRW'));
 assert.throws(()=>bookingPrice('-1','TWD'));
 assert.throws(()=>bookingPrice('9007199254740992','KRW'));
});


test('display prices group thousands without changing editable decimals', () => {
 assert.equal(displayPrice(100000,'KRW'),'100,000');
 assert.equal(displayPrice(123456,'TWD'),'1,234.56');
 assert.equal(displayPrice(-100000,'TWD'),'-1,000.00');
 assert.equal(displayPrice(null,'TWD'),'');
 assert.equal(decimalPrice(100000,'KRW'),'100000');
});
