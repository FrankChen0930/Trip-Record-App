import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { detectFormat, parseHorizontal, parseVertical, type SheetCell } from './spreadsheet.ts';

for (const bookType of ['xlsx', 'biff8', 'csv'] as const) {
  test(`${bookType} binary input preserves browser import fields`, () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['天數', '時間', '地點', '交通', '備註'],
      [1, '08:30', '合成博物館 Synthetic museum', '步行', '合成備註'],
      [2, '12:15', 'Synthetic cafe', '火車', ''],
    ]), 'Synthetic');
    const buffer = XLSX.write(workbook, { type: 'array', bookType });
    const read = XLSX.read(buffer, { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<SheetCell[]>(read.Sheets[read.SheetNames[0]], { header: 1, defval: '' });
    assert.equal(detectFormat(rows), 'vertical');
    const parsed = parseVertical(rows);
    assert.equal(parsed.length, 2);
    assert.deepEqual(parsed.map(r => [r.day, r.start_time, r.location, r.transport_type, r.note]), [
      [1, '08:30', '合成博物館 Synthetic museum', '步行', '合成備註'],
      [2, '12:15', 'Synthetic cafe', '火車', ''],
    ]);
  });
}
test('horizontal import preserves day columns and Excel serial time', () => {
  const rows = [
    ['第一天', '', '', '第二天', '', ''],
    ['時間', '行程', '備註', '時間', '行程', '備註'],
    [0.5, 'Synthetic museum', '步行', '1330', 'Synthetic cafe', '火車'],
  ];
  assert.equal(detectFormat(rows), 'horizontal');
  assert.deepEqual(parseHorizontal(rows).map(r => [r.day, r.start_time, r.location]), [
    [1, '12:00', 'Synthetic museum'], [2, '13:30', 'Synthetic cafe'],
  ]);
});
