import { airportCity } from './airports.ts';
const cities: Record<string, string> = {
  'Asia/Taipei': '台北',
  'Asia/Seoul': '首爾',
  'Asia/Tokyo': '東京',
  'Asia/Hong_Kong': '香港',
  'Asia/Shanghai': '上海',
  'Asia/Singapore': '新加坡',
  'Asia/Bangkok': '曼谷',
  'Asia/Macau': '澳門',
  'Asia/Manila': '馬尼拉',
  'Asia/Dubai': '杜拜',
  'Asia/Kuala_Lumpur': '吉隆坡',
  'Asia/Ho_Chi_Minh': '胡志明市',
  'Europe/London': '倫敦',
  'Europe/Paris': '巴黎',
  'Europe/Rome': '羅馬',
  'Europe/Berlin': '柏林',
  'Europe/Amsterdam': '阿姆斯特丹',
  'Europe/Madrid': '馬德里',
  'America/New_York': '紐約',
  'America/Los_Angeles': '洛杉磯',
  'Pacific/Honolulu': '檀香山',
  'Australia/Sydney': '雪梨',
  UTC: '世界標準時間',
};

/** Only for explicit timezone labels, never airport geography. */
export function zoneCity(zone?: string | null): string {
  if (!zone) return '';
  return Object.hasOwn(cities, zone) ? cities[zone] : zone.split('/').at(-1)!.replaceAll('_', ' ');
}

/** Display supplied local clock values without inventing a zone or converting dates. */
export function timeLabel(local?: string | null, zone?: string | null, includeDate = true): string {
  const parts = local?.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!parts || (!includeDate && !parts[4])) return '時間未定';
  const date = includeDate ? `${parts[2]}/${parts[3]}` : '';
  const time = parts[4] ? `${parts[4]}:${parts[5]}` : '';
  return [date, time, zone ? '當地時間' : ''].filter(Boolean).join(' ');
}

export function travelTimeLabel(
  departure: string | null | undefined,
  departureZone?: string | null,
  arrival?: string | null,
  arrivalZone?: string | null,
  airports?: { departure?: string | null; arrival?: string | null },
): string {
  const sameDate = !!departure && !!arrival && departure.slice(0, 10) === arrival.slice(0, 10);
  const label = (local: string | null | undefined, zone: string | null | undefined, code: string | null | undefined, includeDate = true) =>
    [timeLabel(local, airports ? null : zone, includeDate), airports ? airportCity(code) : ''].filter(Boolean).join(' ');
  return `${label(departure, departureZone, airports?.departure)} → ${label(arrival, arrivalZone, airports?.arrival, !sameDate)}`;
}
