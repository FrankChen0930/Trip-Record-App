import { classifySupabaseUrl } from './url.mjs';
/** Explicit inputs only; safe for browser and server. */
export function localAuthEnabled(input) {
  if (input.NEXT_PUBLIC_LOCAL_AUTH !== '1' || input.NODE_ENV === 'production' || input.VERCEL_ENV || input.TRIP_RECORD_EXPECTED_ENV === 'production') return false;
  try {
    const url = new URL(input.NEXT_PUBLIC_SUPABASE_URL);
    return classifySupabaseUrl(url.href) === 'local' && ['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname === '/';
  } catch { return false; }
}
export function localEnvInvalid(input) {
  const invalid = [];
  if (input.NEXT_PUBLIC_LOCAL_UIUX_LAYER || input.NEXT_PUBLIC_LOCAL_UIUX_TODAY) {
    if (!localAuthEnabled(input) || input.APP_ENV === 'production' || input.NEXT_PUBLIC_LOCAL_UIUX_LAYER !== 'u' || input.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:55721') invalid.push('NEXT_PUBLIC_LOCAL_UIUX_LAYER');
    const today = input.NEXT_PUBLIC_LOCAL_UIUX_TODAY ?? '';
    const date = new Date(`${today}T01:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== today) invalid.push('NEXT_PUBLIC_LOCAL_UIUX_TODAY');
  }
  if (input.VERCEL_ENV || input.TRIP_RECORD_EXPECTED_ENV === 'production' || input.APP_ENV === 'production') {
    for (const name of ['MOCK_EXTERNAL_SERVICES', 'NEXT_PUBLIC_MOCK_EXTERNAL_SERVICES']) {
      if (input[name] && !['false', '0'].includes(input[name])) invalid.push(name);
    }
  }
  if (input.NEXT_PUBLIC_LOCAL_AUTH === '1' && !localAuthEnabled(input)) invalid.push('NEXT_PUBLIC_LOCAL_AUTH');
  if (input.R2_ENDPOINT_OVERRIDE) {
    let valid = false;
    try {
      const url = new URL(input.R2_ENDPOINT_OVERRIDE);
      const api = new URL(input.NEXT_PUBLIC_SUPABASE_URL);
      valid = localAuthEnabled(input) && classifySupabaseUrl(url.href) === 'local' && url.origin === api.origin && url.pathname === '/storage/v1/s3' && input.R2_BUCKET === 'trip-photos-local';
    } catch { /* names-only refusal */ }
    if (!valid) invalid.push('R2_ENDPOINT_OVERRIDE');
  }
  return invalid;
}
export function assertLocalEnv(input) {
  const invalid = localEnvInvalid(input);
  if (invalid.length) throw new Error(`Invalid environment names: ${invalid.join(', ')}`);
}
