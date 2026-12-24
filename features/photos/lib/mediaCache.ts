export type MediaUrl = { url: string; expiresAt: number };
export type MediaUrls = Record<string, MediaUrl>;
export const REFRESH_EARLY_MS = 60_000;
// Per-hook cache: never shared across sessions; the auth boundary also clears React Query.
export class MediaCache {
  private values = new Map<string, MediaUrl>();
  private refreshed = new Set<string>();
  private pending = new Map<string, Promise<MediaUrls>>();
  private fetchBatch: (ids: string[]) => Promise<MediaUrls>;
  private now: () => number;
  constructor(fetchBatch: (ids: string[]) => Promise<MediaUrls>, now = Date.now) { this.fetchBatch = fetchBatch; this.now = now; }
  async load(ids: string[], force = false): Promise<MediaUrls> {
    const unique = [...new Set(ids)];
    const missing = unique.filter(id => force || (this.values.get(id)?.expiresAt ?? 0) <= this.now() + REFRESH_EARLY_MS);
    for (let i = 0; i < missing.length; i += 100) {
      const batch = missing.slice(i, i + 100), key = JSON.stringify(batch);
      let request = this.pending.get(key);
      if (!request) {
        request = this.fetchBatch(batch).finally(() => this.pending.delete(key));
        this.pending.set(key, request);
      }
      const result = await request;
      for (const id of batch) {
        if (result[id]) this.values.set(id, result[id]);
        else this.values.delete(id);
      }
    }
    return Object.fromEntries(unique.flatMap(id => {
      const value = this.values.get(id);
      return value && value.expiresAt > this.now() ? [[id, value]] : [];
    }));
  }
  async refreshOnce(id: string): Promise<MediaUrls> {
    if (this.refreshed.has(id)) throw new Error('MEDIA_LOAD_FAILED');
    this.refreshed.add(id);
    this.values.delete(id);
    return this.load([id], true);
  }
}
