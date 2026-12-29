import type { ItemValue } from './model.ts';

/** These values are wall-clock times at the source, never instants in the viewer's zone. */
export function localDate(value: string) {
 const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
 return match ? `${Number(match[2])}/${Number(match[3])}` : '日期待確認';
}
export function localTime(value: string, withDate = true) {
 const time = /[T ](\d{2}:\d{2})/.exec(value)?.[1];
 return [withDate ? localDate(value) : '', time ?? '時間待確認'].filter(Boolean).join(' ');
}
const cities: Record<string, string> = {
 'Asia/Taipei': '台北', 'Asia/Seoul': '首爾', 'Asia/Tokyo': '東京',
 'Asia/Hong_Kong': '香港', 'Asia/Shanghai': '上海', 'Asia/Singapore': '新加坡',
 'Europe/London': '倫敦', 'Europe/Paris': '巴黎', 'America/Los_Angeles': '洛杉磯',
 'America/New_York': '紐約', 'UTC': 'UTC',
};
export function zoneCity(zone: string) { return cities[zone] ?? zone.split('/').at(-1)?.replaceAll('_', ' ') ?? ''; }
export function sharedTitle(item: Pick<ItemValue, 'kind' | 'summary'>) {
 const s = item.summary;
 return item.kind === 'flight' ? `${s.flight_no || s.name} ${s.dep_airport}→${s.arr_airport}` : s.name;
}
export function sharedWhen(item: Pick<ItemValue, 'kind' | 'summary'>, compact = false) {
 const s = item.summary;
 if (item.kind === 'lodging') return `${localDate(s.check_in)}–${localDate(s.check_out)}`;
 const sameDate = s.dep_local.slice(0, 10) === s.arr_local.slice(0, 10);
 return `${localTime(s.dep_local, !compact)}→${localTime(s.arr_local, !sameDate)}`;
}
export function sharedZoneTitle(item: Pick<ItemValue, 'kind' | 'summary'>) {
 return item.kind === 'flight' ? `${item.summary.dep_tz} → ${item.summary.arr_tz}（當地時間）` : undefined;
}
