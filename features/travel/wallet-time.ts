const zoneCities: Record<string, string> = {
  'Asia/Taipei': '台北',
  'Asia/Seoul': '首爾',
  'Asia/Tokyo': '東京',
  'Asia/Hong_Kong': '香港',
  'Asia/Shanghai': '上海',
  'Asia/Singapore': '新加坡',
  'Asia/Bangkok': '曼谷',
  'Asia/Kuala_Lumpur': '吉隆坡',
  'Asia/Ho_Chi_Minh': '胡志明市',
  'Asia/Dubai': '杜拜',
  'Australia/Sydney': '雪梨',
  'Pacific/Auckland': '奧克蘭',
  'Europe/Rome': '羅馬',
  'Europe/Berlin': '柏林',
  'Europe/London': '倫敦',
  'Europe/Paris': '巴黎',
  'America/New_York': '紐約',
  'America/Los_Angeles': '洛杉磯',
  'Pacific/Honolulu': '檀香山',
  UTC: '世界標準時間',
};

export function walletCity(zone: string | null | undefined): string {
  if (!zone) return '';
  return zoneCities[zone] ?? zone.split('/').at(-1)!.replaceAll('_', ' ');
}

export function walletShortDate(local: string): string {
  return local.slice(5, 10).replace('-', '/');
}

/** Read the supplied wall-clock date without applying the device's time zone. */
export function walletDate(local: string): string {
  const date = local.slice(0, 10);
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return '日期待確認';
  return `${walletShortDate(local)}（${'日一二三四五六'[parsed.getUTCDay()]}）`;
}

export function walletTime(local: string | null | undefined): string {
  return local?.slice(11, 16) || '時間未定';
}

export function walletDateTime(local: string | null | undefined, zone?: string | null): string {
  if (!local) return '日期未定';
  return [walletDate(local), walletTime(local), walletCity(zone)].filter(Boolean).join(' ');
}

export function walletDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours ? `${hours} 小時` : '', rest || !hours ? `${rest} 分` : ''].filter(Boolean).join(' ');
}
