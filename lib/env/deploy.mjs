import { localEnvInvalid } from './local.mjs';
import { classifySupabaseUrl } from './url.mjs';
/** Deployment boundary. Allowlist is scoped to this deployment; forbidden refs identify production. */
/** @param {Readonly<Record<string, string | undefined>>} input */
export function validateDeployEnv(input) {
  const invalid = new Set(localEnvInvalid(input));
  for (const name of ['LOCAL_UIUX_TODAY', 'NEXT_PUBLIC_LOCAL_UIUX_TODAY', 'NEXT_PUBLIC_LOCAL_UIUX_LAYER']) {
    if (input[name]) invalid.add(name);
  }
  /** @param {string} name */
  const split = (name) => (input[name] ?? '').split(/[\s,]+/).filter(Boolean).map(ref => ref.toLowerCase());
  const allowed = split('TRIP_RECORD_ALLOWED_SUPABASE_REFS');
  const forbidden = split('TRIP_RECORD_FORBIDDEN_SUPABASE_REFS');
  const stage = input.VERCEL_ENV === 'production' ? 'production' : input.VERCEL_ENV === 'preview' ? 'staging' : 'development';
  if (input.VERCEL_ENV && !['production', 'preview', 'development'].includes(input.VERCEL_ENV)) invalid.add('VERCEL_ENV');
  if (input.TRIP_RECORD_EXPECTED_ENV !== stage) invalid.add('TRIP_RECORD_EXPECTED_ENV');
  if (!forbidden.length || forbidden.some(ref => !/^[a-z0-9-]+$/.test(ref))) invalid.add('TRIP_RECORD_FORBIDDEN_SUPABASE_REFS');
  let ref = '';
  const kind = classifySupabaseUrl(input.NEXT_PUBLIC_SUPABASE_URL);
  if (kind === 'remote') {
    const url = new URL(input.NEXT_PUBLIC_SUPABASE_URL);
    ref = url.hostname.match(/^([a-z0-9-]+)\.supabase\.co$/)?.[1] ?? '';
    if (!ref || url.protocol !== 'https:' || url.port || url.pathname !== '/') invalid.add('NEXT_PUBLIC_SUPABASE_URL');
    if (!allowed.includes(ref)) invalid.add('TRIP_RECORD_ALLOWED_SUPABASE_REFS');
    if (stage === 'production' ? !forbidden.includes(ref) : forbidden.includes(ref)) invalid.add('NEXT_PUBLIC_SUPABASE_URL');
  } else if (kind !== 'local' || stage !== 'development') invalid.add('NEXT_PUBLIC_SUPABASE_URL');
  const bucket = input.R2_BUCKET?.trim();
  if (stage === 'production' ? bucket !== 'trip-photos' : bucket === 'trip-photos' || (stage === 'staging' && bucket !== 'trip-photos-staging')) invalid.add('R2_BUCKET');
  return { ok: invalid.size === 0, invalid: [...invalid], stage };
}

/** @param {Readonly<Record<string, string | undefined>>} input */
export function assertDeployEnv(input) {
  const result = validateDeployEnv(input);
  if (!result.ok) throw new Error(`FAIL ${result.invalid.join(', ')}`);
  return result;
}
