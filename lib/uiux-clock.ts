/** Calendar-only experience clock. Never use this for auth, receipts or timestamps. */
export function experienceNow(input: { layer?: string; today?: string; nodeEnv?: string; api?: string } = {
  layer: process.env.NEXT_PUBLIC_LOCAL_UIUX_LAYER,
  today: process.env.NEXT_PUBLIC_LOCAL_UIUX_TODAY,
  nodeEnv: process.env.NODE_ENV,
  api: process.env.NEXT_PUBLIC_SUPABASE_URL,
}): Date {
  if (input.nodeEnv !== 'production' && input.layer === 'u' &&
      input.api === 'http://127.0.0.1:55721' && /^\d{4}-\d{2}-\d{2}$/.test(input.today ?? '')) {
    const date = new Date(`${input.today}T01:00:00Z`); // 09:00 Taipei / 10:00 Seoul
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === input.today) return date;
  }
  return new Date();
}
