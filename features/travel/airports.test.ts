import test from 'node:test';
import assert from 'node:assert/strict';
import { airportCity, normalizeAirportCode } from './airports.ts';

for (const [code, city] of [['TPE', '台北／桃園'], ['CJU', '濟州'], ['ICN', '首爾／仁川'], ['PUS', '釜山'], ['GMP', '首爾／金浦'], [' cju ', '濟州'], ['ZZZ', ''], ['', '']] as const) {
  test(`airport ${JSON.stringify(code)} → ${city}`, () => assert.equal(airportCity(code), city));
}
test('only exactly three ASCII letters are accepted; missing and malformed codes have no city', () => {
  assert.equal(normalizeAirportCode(' tpe '), 'TPE');
  for (const code of [null, undefined, 'TP', 'TPEE', 'T1E', '台北', 'constructor']) {
    assert.equal(normalizeAirportCode(code), '');
    assert.equal(airportCity(code), '');
  }
});
