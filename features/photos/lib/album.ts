export function localDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function tripEnded(end: string | null | undefined, today: string): boolean {
  return !!end && /^\d{4}-\d{2}-\d{2}$/.test(end) && localDate(new Date(`${end}T12:00:00`)) === end && end < today;
}
export function selectedDay(saved: string | null, days: readonly number[], ended: boolean): number | 'all' {
  if (saved === 'all' && ended) return 'all';
  if (saved !== null && /^\d+$/.test(saved) && days.includes(Number(saved))) return Number(saved);
  return ended ? 'all' : days[0] ?? 1;
}
export function orderAlbum<T extends { day: number; created_at: string }>(photos: readonly T[]): T[] {
  return [...photos].sort((a, b) => a.day - b.day || Date.parse(a.created_at) - Date.parse(b.created_at));
}
