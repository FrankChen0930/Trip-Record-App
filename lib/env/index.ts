import { localEnvInvalid } from './local.mjs';
import { classifySupabaseUrl } from './url.mjs';
export { classifySupabaseUrl } from './url.mjs';
export { validateDeployEnv, assertDeployEnv } from './deploy.mjs';
/** Pure validation: never reads files, process.env, or includes values in diagnostics. */
export type AppEnv = 'development' | 'test' | 'production';
export type EnvInput = Readonly<Record<string, string | undefined>>;
export const appRequired = ['APP_ENV', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'] as const;
export const productionRequired = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'GOOGLE_PLACES_API_KEY'] as const;
export function validateEnv(input: EnvInput, appEnv: AppEnv) {
  const required: readonly string[] = appEnv === 'production' ? [...appRequired, ...productionRequired] : appRequired;
  const missing = required.filter(name => !input[name]?.trim());
  const invalid: string[] = localEnvInvalid(input);
  if (!['development', 'test', 'production'].includes(appEnv) || input.APP_ENV !== appEnv) invalid.push('APP_ENV');
  const supabase = classifySupabaseUrl(input.NEXT_PUBLIC_SUPABASE_URL);
  if (supabase === 'invalid' || (appEnv !== 'production' && supabase !== 'local')) invalid.push('NEXT_PUBLIC_SUPABASE_URL');
  return { ok: !missing.length && !invalid.length, appEnv, supabase, missing, invalid };
}

/** Return normalized explicit inputs only after validation; errors expose names, never values. */
export function parseEnv(input: EnvInput, appEnv: AppEnv) {
  const report = validateEnv(input, appEnv);
  if (!report.ok) throw new Error(`Invalid environment names: ${[...new Set([...report.missing, ...report.invalid])].join(', ')}`);
  return { appEnv, values: Object.fromEntries(Object.entries(input).map(([name, value]) => [name, value?.trim() ?? ''])) };
}
