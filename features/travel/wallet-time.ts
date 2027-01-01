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
  return [walletDate(local), walletTime(local), zone ? '當地時間' : ''].filter(Boolean).join(' ');
}

export function walletDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours ? `${hours} 小時` : '', rest || !hours ? `${rest} 分` : ''].filter(Boolean).join(' ');
}
