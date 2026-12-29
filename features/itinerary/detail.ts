import { experienceNow } from '../../lib/uiux-clock.ts';
import { localDate } from '../travel/selection.ts';
// 以本地曆日計算，避免 UTC 轉換與日光節約時間影響天數。
function calendarDate(value: string) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
}
function dayNumber(date: Date) {
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}
export function dateForDay(start: string, day: number, dayZero: boolean) {
    const date = calendarDate(start);
    date.setDate(date.getDate() + day - (dayZero ? 0 : 1));
    return date;
}
export function dayDate(start: string | undefined, day: number, dayZero: boolean) {
    if (!start)
        return '';
    const date = dateForDay(start, day, dayZero);
    return `${date.getMonth() + 1}/${date.getDate()}（${'日一二三四五六'[date.getDay()]}）`;
}
export function isToday(start: string | undefined, day: number, dayZero: boolean, now = experienceNow(), timeZone?: string) {
    return !!start && dayNumber(dateForDay(start, day, dayZero)) === (timeZone ? Date.parse(`${localDate(now, timeZone)}T00:00:00Z`) / 86400000 : dayNumber(now));
}
export function tripProgress(start: string, end: string | null, now = experienceNow(), timeZone?: string) {
    const total = Math.max(1, dayNumber(calendarDate(end || start)) - dayNumber(calendarDate(start)) + 1);
    const elapsed = (timeZone ? Date.parse(`${localDate(now, timeZone)}T00:00:00Z`) / 86400000 : dayNumber(now)) - dayNumber(calendarDate(start));
    const label = elapsed < 0 ? `${-elapsed} 天後出發` : end && elapsed >= total ? '已結束' : end ? `旅行中・Day ${elapsed + 1} / ${total}` : `旅行中・Day ${elapsed + 1}`;
    return { label, total, percent: Math.min(100, Math.max(0, (elapsed + 1) / total * 100)) };
}
export const transportColors: Record<string, string> = { '機車': 'var(--tint-a-ink)', '汽車': 'var(--tint-c-ink)', '火車': 'var(--tint-b-ink)', '高鐵': 'var(--tint-d-ink)', '步行': 'var(--color-ink-muted)' };
export const transportEmoji: Record<string, string> = { '機車': '🛵', '汽車': '🚗', '火車': '🚆', '高鐵': '🚄', '步行': '🚶' };
export function classifyStop(item: {
    location: string;
    item_type: string;
}) {
    if (item.item_type === 'ticket')
        return { label: '票券', color: 'var(--tint-e-ink)' };
    if (/(食|餐廳|晚餐|午餐|早餐|夜市)/.test(item.location))
        return { label: '美食', color: 'var(--tint-b-ink)' };
    if (/(宿|飯店|民宿|酒店|旅店|營地)/.test(item.location))
        return { label: '住宿', color: 'var(--tint-d-ink)' };
    if (/(隨興|\/)/.test(item.location))
        return { label: '彈性', color: 'var(--tint-a-ink)' };
    return { label: '景點', color: 'var(--tint-c-ink)' };
}
export function summarizeDay(items: {
    id: string;
    start_time: string | null;
}[], legs?: Record<string, {
    transport: string;
    durationMin: number;
}>) {
    return { count: items.length, drivingMinutes: items.reduce((sum, item) => {
            const leg = legs?.[item.id];
            return sum + (leg && ['機車', '汽車'].includes(leg.transport) ? leg.durationMin : 0);
        }, 0), firstTime: items.find(item => item.start_time)?.start_time?.slice(0, 5) ?? null };
}
export function numberedPoints<T extends {
    id: string;
    location: string;
    lat?: number | null;
    lng?: number | null;
    start_time?: string | null;
}>(items: T[]) {
    return items.flatMap((item, index) => typeof item.lat === 'number' && typeof item.lng === 'number' && Number.isFinite(item.lat) && Number.isFinite(item.lng) && Math.abs(item.lat) <= 90 && Math.abs(item.lng) <= 180
        ? [{ id: item.id, name: item.location, lat: item.lat, lng: item.lng, number: index + 1, sub: item.start_time?.slice(0, 5) }] : []);
}
export function currentStopId(items: {
    id: string;
    start_time: string | null;
    end_time: string | null;
}[], now: Date, timeZone?: string) {
    const time = timeZone ? new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now) : `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return items.filter(item => item.start_time && item.start_time.slice(0, 5) <= time && (!item.end_time || item.end_time.slice(0, 5) >= time)).at(-1)?.id ?? null;
}
export function mapLinks(value: string | null | undefined): {
    name: string;
    url: string;
}[] {
    if (!value)
        return [];
    if (!value.startsWith('['))
        return [{ name: '地圖導航', url: value }];
    try {
        const parsed: unknown = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.filter((link): link is {
            name: string;
            url: string;
        } => !!link && typeof link.name === 'string' && typeof link.url === 'string' && !!link.url) : [];
    }
    catch {
        return [];
    }
}

/** Only known neighbour times may seed an inserted stop. */
export function midpointTime(before: string | null, after: string | null) {
    if (!before || !after) return '';
    const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const a = minutes(before), b = minutes(after);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '';
    const middle = Math.floor((a + b) / 2);
    return `${String(Math.floor(middle / 60)).padStart(2, '0')}:${String(middle % 60).padStart(2, '0')}`;
}

/** A generic itinerary row has no reliable category; names only choose its artwork. */
export function stopCategory(category: string | null | undefined, itemType: string): string | null {
    if (itemType === 'ticket') return '票券';
    const labels: Record<string, string> = {
        cafe: '咖啡', restaurant: '餐廳', shopping: '購物', accommodation: '住宿', lodging: '住宿',
        entertainment: '娛樂', nightlife: '夜生活', transport: '交通', amenity: '生活機能',
        medical: '醫療', flight: '航班', ticket: '票券',
    };
    return category ? labels[category] ?? null : null;
}
