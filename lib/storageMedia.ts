// Only recognize this application's Supabase origin; external URLs remain external.
export function storageMediaPath(value: string, bucket: 'trip-covers' | 'trip-photos', supabaseUrl: string): string | null {
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) {
    if (value.includes('://') || value.startsWith('/') || value.includes('..') || /[?#]/.test(value)) return null;
    return value.startsWith(`${bucket}/`) ? value.slice(bucket.length + 1) : value;
  }
  try {
    const url = new URL(value);
    if (url.origin !== new URL(supabaseUrl).origin) return null;
    const prefix = `/storage/v1/object/`;
    for (const mode of ['public', 'sign', 'authenticated']) {
      const start = `${prefix}${mode}/${bucket}/`;
      if (url.pathname.startsWith(start)) return decodeURIComponent(url.pathname.slice(start.length));
    }
  } catch { /* Invalid URLs cannot be signed. */ }
  return null;
}
