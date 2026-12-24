/** Fail closed. Inputs are explicit; no dotenv, file reads, or production fallback. */
export function guardTestDatabase(env, { localOnly = false } = {}) {
  if (!['development', 'test'].includes(env.APP_ENV)) throw new Error('APP_ENV: development or test required');
  for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_DB_URL']) {
    if (!env[name]?.trim()) throw new Error(`${name}: required`);
  }
  const allowed = (env.ALLOW_REMOTE_TEST_DB_HOSTS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  const urls = {};
  for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_DB_URL']) {
    let url;
    try { url = new URL(env[name]); } catch { throw new Error(`${name}: invalid`); }
    const protocols = name === 'SUPABASE_DB_URL' ? ['postgres:', 'postgresql:'] : ['http:', 'https:'];
    if (!protocols.includes(url.protocol) || !url.hostname || url.search || url.hash || (name !== 'SUPABASE_DB_URL' && (url.username || url.password))) throw new Error(`${name}: invalid`);
    // Exact host matching only. No suffixes, globs, URL strings, CIDRs or DNS resolution.
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const local = ['127.0.0.1', 'localhost', '::1'].includes(host);
    if (!local && (localOnly || !allowed.includes(host))) throw new Error(`${name}: host refused`);
    urls[name] = url;
  }
  return urls;
}
