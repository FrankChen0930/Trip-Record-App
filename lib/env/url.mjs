/** @param {string | undefined} value @returns {'local' | 'remote' | 'invalid'} */
export function classifySupabaseUrl(value) {
  try {
    const url = new URL(value ?? '');
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return 'invalid';
    return ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ? 'local' : 'remote';
  } catch { return 'invalid'; }
}
