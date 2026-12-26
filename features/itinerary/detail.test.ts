import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayDate, isToday, tripProgress, classifyStop, summarizeDay, numberedPoints, currentStopId, mapLinks, midpointTime, stopCategory } from './detail.ts';
test('首頁進度、今天標記與目前站點共用固定旅程時區', () => {
    const now = new Date('2026-12-25T23:30Z');
    assert.equal(isToday('2026-12-26', 1, false, now, 'Asia/Seoul'), true);
    assert.equal(isToday('2026-12-26', 2, false, now, 'Asia/Seoul'), false);
    assert.equal(tripProgress('2026-12-26', '2026-12-30', now, 'Asia/Seoul').label, '旅行中・Day 1 / 5');
    assert.equal(currentStopId([{ id: 'seoul', start_time: '08:00', end_time: '09:00' }], now, 'Asia/Seoul'), 'seoul');
    assert.equal(currentStopId([{ id: 'seoul', start_time: '08:00', end_time: '09:00' }], now, 'America/Los_Angeles'), null);
});
test('Day 0 偏好以出發日為第零天，日期跨月與閏年正確', () => {
    assert.equal(dayDate('2024-02-28', 2, false), '2/29（四）');
    assert.equal(dayDate('2024-02-28', 2, true), '3/1（五）');
    assert.equal(isToday('2026-11-30', 0, true, new Date(2026, 10, 30, 23)), true);
    assert.equal(isToday('2026-11-30', 1, false, new Date(2026, 11, 1)), false);
});
test('旅程進度含首尾日，區分未出發、旅行中與已結束', () => {
    assert.deepEqual(tripProgress('2026-11-30', '2026-12-02', new Date(2026, 10, 29)), { label: '1 天後出發', percent: 0, total: 3 });
    assert.equal(tripProgress('2026-11-30', '2026-12-02', new Date(2026, 11, 1)).label, '旅行中・Day 2 / 3');
    assert.equal(tripProgress('2026-11-30', '2026-12-02', new Date(2026, 11, 3)).label, '已結束');
    assert.equal(tripProgress('2026-11-30', null, new Date(2026, 10, 30)).total, 1);
    assert.equal(tripProgress('2026-11-30', null, new Date(2026, 11, 2)).label, '旅行中・Day 3');
});
test('票券優先，沿用美食、住宿、彈性關鍵字', () => {
    assert.equal(classifyStop({ location: '高鐵 / 早餐', item_type: 'ticket' }).label, '票券');
    assert.equal(classifyStop({ location: '夜市', item_type: 'activity' }).label, '美食');
    assert.equal(classifyStop({ location: '民宿', item_type: 'activity' }).label, '住宿');
    assert.equal(classifyStop({ location: '車站 / 隨興', item_type: 'activity' }).label, '彈性');
    assert.equal(classifyStop({ location: '森林', item_type: 'activity' }).label, '景點');
});
test('摘要只加總本日車程，未取得路段與步行不誤算', () => {
    const items = [{ id: 'a', start_time: '08:30:00' }, { id: 'b', start_time: '10:00:00' }];
    assert.deepEqual(summarizeDay(items, { a: { transport: '汽車', durationMin: 25 }, b: { transport: '步行', durationMin: 12 }, other: { transport: '汽車', durationMin: 99 } }), { count: 2, drivingMinutes: 25, firstTime: '08:30' });
    assert.deepEqual(summarizeDay([], undefined), { count: 0, drivingMinutes: 0, firstTime: null });
});
test('無座標站仍佔編號，零度有效，無效座標排除', () => {
    assert.deepEqual(numberedPoints([{ id: 'a', location: 'A', lat: null, lng: null }, { id: 'b', location: 'B', lat: 0, lng: 0 }, { id: 'c', location: 'C', lat: NaN, lng: 121 }]).map(p => [p.id, p.number]), [['b', 2]]);
});
test('今日定位目前行程，未出發與空白時間不任意捲動', () => {
    const items = [{ id: 'a', start_time: '09:00', end_time: null }, { id: 'b', start_time: '11:00', end_time: null }];
    assert.equal(currentStopId(items, new Date(2026, 10, 30, 10)), 'a');
    assert.equal(currentStopId(items, new Date(2026, 10, 30, 8)), null);
    assert.equal(currentStopId([{ id: 'c', start_time: null, end_time: null }], new Date()), null);
});
test('保留多網址名稱並容錯無效 JSON', () => {
    assert.deepEqual(mapLinks('[{"name":"入口","url":"https://maps.example"}]'), [{ name: '入口', url: 'https://maps.example' }]);
    assert.deepEqual(mapLinks('[broken'), []);
    assert.deepEqual(mapLinks(null), []);
});

test('插入一站只以已知且依序的鄰站時間取中點', () => {
    assert.equal(midpointTime('09:00:00', '12:01:00'), '10:30');
    assert.equal(midpointTime('23:00', '23:50'), '23:25');
    assert.equal(midpointTime('09:00', '09:00'), '09:00');
    assert.equal(midpointTime(null, '12:00'), '');
    assert.equal(midpointTime('09:00', null), '');
    assert.equal(midpointTime('12:00', '09:00'), '');
});

test('站點分類只採已存分類，不從名稱推定', () => {
    assert.equal(stopCategory('cafe', 'activity'), '咖啡');
    assert.equal(stopCategory('restaurant', 'activity'), '餐廳');
    assert.equal(stopCategory('spot', 'activity'), null);
    assert.equal(stopCategory('景點', 'activity'), null);
    assert.equal(stopCategory(null, 'activity'), null);
    assert.equal(stopCategory(null, 'ticket'), '票券');
});
