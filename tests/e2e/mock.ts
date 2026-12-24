import { readFileSync } from 'node:fs';
import { test as base, expect } from '@playwright/test';
import { seed, id, type Row } from './seed';
export { expect, id };
export const png = readFileSync('tests/e2e/fixtures/photo.png');
export type Write = { table: string; method: string; body: unknown; query: string };
export const test = base.extend<{ mock: { writes: Write[]; blocked: string[]; tables: Record<string, Row[]> }; member: number | null }>({
  member: [22, { option: true }],
  mock: [async ({ page, context, member }, use) => {
    const tables = seed(), writes: Write[] = [], blocked: string[] = [];
    let next = 1000;
    await context.addInitScript(memberId => { if (memberId) localStorage.setItem('my_member_id', memberId); else localStorage.removeItem('my_member_id'); }, member ? id(member) : null);
    await context.routeWebSocket('**/*', ws => ws.close());
    // Context guard covers popups; explicit page guard covers every page request.
    const handler: Parameters<typeof page.route>[1] = async route => {
      const req = route.request(), url = new URL(req.url());
      if (!['127.0.0.1', 'localhost'].includes(url.hostname)) { blocked.push(req.url()); await route.abort('blockedbyclient'); return; }
      const json = (data: unknown, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data), headers });
      if (url.pathname === '/api/photos/presign') {
        writes.push({ table: 'presign', method: req.method(), body: req.postDataJSON(), query: '' });
        const key = `trips/${id(41)}/day1/mock.webp`;
        await json({ key, uploadUrl: 'http://127.0.0.1:54321/mock-put/main', thumbUploadUrl: 'http://127.0.0.1:54321/mock-put/thumb', contentType: 'image/webp' }); return;
      }
      if (url.pathname === '/api/photos/object') { writes.push({ table: 'object-delete', method: req.method(), body: req.postDataJSON(), query: '' }); await json({ ok: true }); return; }
      // Never execute service-proxy handlers in the app server.
      if (url.pathname.startsWith('/api/places/')) { await json({ results: [], weekdayDescriptions: [] }); return; }
      if (url.pathname.startsWith('/mock-put/')) { writes.push({ table: 'object', method: req.method(), body: { bytes: req.postDataBuffer()?.length, contentType: req.headers()['content-type'] }, query: '' }); await route.fulfill({ status: 200 }); return; }
      if (url.pathname.startsWith('/mock-media/')) { await route.fulfill({ contentType: 'image/png', body: png }); return; }
      if (url.pathname.startsWith('/auth/v1/')) { await json({ user: null, session: null }); return; }
      if (url.pathname.startsWith('/storage/v1/')) { await json({ Key: 'mock-cover' }); return; }
      if (url.pathname.startsWith('/realtime/')) { await route.abort(); return; }
      if (url.pathname.startsWith('/rest/v1/')) {
        const table = url.pathname.split('/').at(-1)!;
        if (!tables[table]) { await json({ message: `Unknown mock table ${table}` }, 400); return; }
        let rows = tables[table].filter(row => [...url.searchParams].every(([key, filter]) => {
          if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key)) return true;
          if (filter.startsWith('eq.')) return String(row[key]) === filter.slice(3);
          if (filter.startsWith('in.(')) return filter.slice(4, -1).split(',').map(s => s.replaceAll('"', '')).includes(String(row[key]));
          if (filter === 'not.is.null') return row[key] != null;
          if (filter === 'is.null') return row[key] == null;
          throw new Error(`Unsupported mock filter ${key}=${filter}`);
        }));
        // Match inferred schema: memo's legacy trip_members.trip_id query is invalid.
        if (table === 'trip_members' && url.searchParams.has('trip_id')) { await json({ code: '42703', message: 'column trip_members.trip_id does not exist' }, 400); return; }
        const method = req.method();
        if (['POST', 'PATCH', 'DELETE'].includes(method)) {
          const body = req.postData() ? req.postDataJSON() : null;
          writes.push({ table, method, body, query: url.search });
          if (method === 'POST') { rows = (Array.isArray(body) ? body : [body]).map(row => ({ id: id(next++), created_at: '2026-12-24T00:00:00Z', ...row })); tables[table].push(...rows); }
          if (method === 'PATCH') rows.forEach(row => Object.assign(row, body));
          if (method === 'DELETE') tables[table] = tables[table].filter(row => !rows.includes(row));
          if (!req.headers().prefer?.includes('return=representation')) { await route.fulfill({ status: 204 }); return; }
        }
        const count = rows.length;
        const order = url.searchParams.get('order');
        if (order) rows = [...rows].sort((a, b) => {
          for (const clause of order.split(',')) { const [key, dir] = clause.split('.'); const comparison = String(a[key] ?? '').localeCompare(String(b[key] ?? '')); if (comparison) return comparison * (dir === 'desc' ? -1 : 1); } return 0;
        });
        rows = rows.slice(Number(url.searchParams.get('offset') ?? 0), url.searchParams.has('limit') ? Number(url.searchParams.get('offset') ?? 0) + Number(url.searchParams.get('limit')) : undefined);
        const select = url.searchParams.get('select');
        if (select && select !== '*') rows = rows.map(row => Object.fromEntries(select.split(',').map(key => [key, row[key]])));
        const single = req.headers().accept?.includes('application/vnd.pgrst.object');
        if (single && rows.length !== 1) { await json({ code: 'PGRST116', message: 'Expected one row' }, 406); return; }
        await route.fulfill({ status: method === 'POST' ? 201 : 200, contentType: 'application/json', headers: { 'content-range': `0-${Math.max(0, count - 1)}/${count}`, 'access-control-expose-headers': 'content-range' }, body: method === 'HEAD' ? '' : JSON.stringify(single ? rows[0] : rows) }); return;
      }
      if (url.pathname.startsWith('/api/')) { await route.abort('blockedbyclient'); return; }
      // No unknown loopback Supabase requests can escape to an actual stack.
      if (url.port === '54321') { await route.abort(); return; }
      await route.continue();
    };
    await context.route('**/*', handler);
    await page.route('**/*', handler);
    await use({ writes, blocked, tables });
  }, { auto: true }],
});
