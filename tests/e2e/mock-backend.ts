import {lodgingRpc} from './lodging-rpc.ts';
import {transportRpc} from './transport-rpc.ts';
import {preferencesRpc} from './preferences-rpc.ts';
import { recycleRpc } from './recycle-rpc.ts';
import {recordsRpc} from './records-rpc.ts';
import { travelRpc } from './travel-rpc.ts';
import { readFileSync } from 'node:fs';
import type { Page, BrowserContext } from '@playwright/test';
import { seed, id, type Row } from './seed.ts';
import { phase1Rpc, seedPhase1 } from './phase1-rpc.ts';
export const png = readFileSync('tests/e2e/fixtures/photo.png');
export type Write = { table: string; method: string; body: unknown; query: string };
type AuthRequest = { url: string; authorization: string | undefined };
export type MockOptions = { page: Page; context: BrowserContext; baseURL: string; member?: number | null; phase1?: boolean; rpcAvailable?: boolean; clockTime?: string | null; projectName?: string };
export async function installMockBackend({ page, context, baseURL, member = 22, phase1 = false, rpcAvailable = true, clockTime = null, projectName = '' }: MockOptions) {
    if (clockTime) await page.clock.install({ time: new Date(clockTime) });
    const tables = seed(), writes: Write[] = [], blocked: string[] = [];
    if (['currency-mobile','travel-mobile','travel-desktop'].includes(projectName)) {
      for (const trip of tables.trips) trip.base_currency = 'TWD';
      for (const exp of tables.trip_expenses) Object.assign(exp, { currency: 'TWD', amount_minor: String(Math.round(Number(exp.amount) * 100)), fx_rate_to_base: null, fx_source: 'none', fx_recorded_at: null, kind: 'actual', category: 'other', custom_label: '' });
      tables.trip_fx_rates = [];
      tables.trip_category_budgets = [];
    }
    for (const table of ['preference_defaults','preference_trips','trip_destination_settings','actual_visits','activity_participation','trip_lifecycle_events','trip_plans','candidate_votes','candidate_private_notes','candidate_lists','candidate_list_items','trip_plan_snapshots','flight_segments','flight_segment_passengers','lodging_stays','lodging_stay_members','transport_segments','wallet_items','wallet_item_holders','booking_private_details','travel_preparation_status','booking_payment_events','travel_timeline_refs']) tables[table] = [];
    // Private media fixtures: exercise actual client signed-URL paths, never r2.dev.
    for (const photo of tables.trip_photos) {
      photo.is_storage = true;
      photo.storage_path = `trips/${photo.trip_id}/day${photo.day}/synthetic-${photo.id}.jpg`;
      photo.url = '';
    }
    for (const trip of tables.trips) trip.version ??= 1;
    for (const [index, trip] of tables.trips.entries()) trip.cover_url = index === 0
      ? `http://127.0.0.1:54321/storage/v1/object/public/trip-covers/covers/${trip.id}/legacy.jpg`
      : `covers/${trip.id}/synthetic.jpg`;
    if (phase1) seedPhase1(tables);
    for (const trip of tables.trips) trip.version ??= 1;
    let signedSequence = 0;
    let next = 1000;
    // Synthetic auth session, no PIN/local identity. 99 represents signed-in unbound.
    let userId = member === null ? null : id(member === 20 ? 1 : member === 21 ? 2 : member);
    for (const m of tables.trip_members) if (m.id === id(22) || m.id === id(23)) m.user_id = m.id;
    let user = { id: userId, email: 'session@example.test', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'google' } };
    let token = `mock-session-${member}`;
    let session = { access_token: token, refresh_token: 'synthetic-refresh', token_type: 'bearer', expires_at: Math.floor((clockTime ? Date.parse(clockTime) : Date.now())/1000)+3600, expires_in: 3600, user };
    await context.addInitScript(({ session, signedIn }) => {
      localStorage.removeItem('my_member_id');
      const stored = localStorage.getItem('mock-auth-session-state');
      if (stored) ({ session, signedIn } = JSON.parse(stored));
      if (signedIn) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
      else localStorage.removeItem('sb-127-auth-token');
    }, { session, signedIn: member !== null });
    let me = tables.trip_members.find(m => m.user_id === userId);
    let myGroups = tables.group_members.filter(g => g.member_id === me?.id).map(g => g.group_id);
    const phaseRpc = phase1Rpc(tables, () => tables.trip_members.find(m => m.user_id === userId), () => userId, () => id(next++));
    const switchActor = async (actor: number) => {
      await changeSession(actor);
    };
    const canTrip = (tripId: unknown) => {
      const actor = me;
      return !!actor && tables.trips.some(t => t.id === tripId && (phase1
      ? actor.status === 'active' && (t.organizer_member_id === actor.id || tables.trip_participants.some(p => p.trip_id === tripId && p.member_id === actor.id))
      : actor.role === 'admin' || myGroups.includes(t.group_id)));
    };
    const canRead = (table: string, row: Row): boolean => {
      const actor = me;
      if (!actor || row.deleted_at || ['preference_defaults','preference_trips'].includes(table)) return false;
      const refTrip = (kind: unknown, ref: unknown) => tables[kind === 'flight_segment' ? 'flight_segments' : kind === 'lodging_stay' ? 'lodging_stays' : kind === 'transport_segment' ? 'transport_segments' : 'wallet_items'].find(r => r.id === ref)?.trip_id;
      if (table === 'actual_visits')return canTrip(row.trip_id)&&row.member_id===actor.id;
      if (table === 'candidate_private_notes') return canTrip(row.trip_id) && row.member_id === actor.id;
      if (table === 'booking_private_details') return canTrip(refTrip(row.ref_type,row.ref_id)) && (row.owner_member_id === actor.id || (row.shared_with as string[] | undefined)?.includes(String(actor.id)) === true);
      if (table === 'wallet_items') return canTrip(row.trip_id) && (row.created_by === actor.id || tables.wallet_item_holders.some(h => h.wallet_item_id === row.id && h.member_id === actor.id));
      if (table === 'wallet_item_holders') { const parent=tables.wallet_items.find(w=>w.id===row.wallet_item_id); return !!parent && canRead('wallet_items',parent); }
      if (table === 'flight_segments') return canTrip(row.trip_id)&&tables.flight_segment_passengers.some(p=>p.segment_id===row.id&&p.member_id===actor.id);
      if (table === 'flight_segment_passengers') return canTrip(refTrip('flight_segment',row.segment_id))&&row.member_id===actor.id;
      if (table === 'lodging_stay_members') return canTrip(refTrip('lodging_stay',row.stay_id));
      if (table === 'travel_preparation_status') return false; // baseline has no organizer field
      if (table === 'trips') return canTrip(row.id);
      if (table === 'trip_members' && phase1 && tables.trip_participants.some(p => p.member_id === row.id && canTrip(p.trip_id))) return true;
      if (table === 'trip_members') return actor.role === 'admin' || row.id === actor.id || tables.group_members.some(g => g.member_id === row.id && myGroups.includes(g.group_id));
      if (table === 'groups' || table === 'group_members') return actor.role === 'admin' || myGroups.includes(table === 'groups' ? row.id : row.group_id);
      if (table === 'wish_places') return actor.role === 'admin' || row.found_by === actor.id;
      if (table === 'trip_member_ticket_status') return canTrip(tables.trip_itinerary.find(i => i.id === row.itinerary_id)?.trip_id);
      return canTrip(row.trip_id);
    };
    const requests: AuthRequest[] = [];
    const changeSession = async (nextMember: number | null, event: 'SIGNED_IN' | 'TOKEN_REFRESHED' = 'SIGNED_IN') => {
      userId = nextMember === null ? null : id(nextMember === 20 ? 1 : nextMember === 21 ? 2 : nextMember);
      token = `mock-session-${nextMember}${event === 'TOKEN_REFRESHED' ? '-refreshed' : ''}`;
      user = { ...user, id: userId, email: event === 'TOKEN_REFRESHED' ? 'refreshed@example.test' : 'session@example.test' };
      session = { ...session, user, access_token: token };
      me = tables.trip_members.find(m => m.user_id === userId);
      myGroups = tables.group_members.filter(g => g.member_id === me?.id).map(g => g.group_id);
      await page.evaluate(({ session, event, signedIn }) => {
        localStorage.setItem('mock-auth-session-state', JSON.stringify({ session, signedIn }));
        if (signedIn) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
        else localStorage.removeItem('sb-127-auth-token');
        const channel = new BroadcastChannel('sb-127-auth-token');
        channel.postMessage({ event: signedIn ? event : 'SIGNED_OUT', session: signedIn ? session : null });
        channel.close();
      }, { session, event, signedIn: nextMember !== null });
    };
    // Next 16.5 uses loopback HMR for its React debug channel; closing it stalls hydration.
    await context.routeWebSocket('**/*', ws => {
      const url = new URL(ws.url());
      if (url.origin.replace(/^ws/, 'http') === new URL(baseURL!).origin && ['/_next/webpack-hmr', '/_next/hmr'].includes(url.pathname)) ws.connectToServer();
      else ws.close();
    });
    const canWrite = (table: string, row: Row): boolean => table === 'booking_private_details'
      ? row.owner_member_id === me?.id && canRead(table,row)
      : table === 'wallet_item_holders' ? tables.wallet_items.some(w=>w.id===row.wallet_item_id && w.created_by===me?.id && canTrip(w.trip_id))
      : table === 'trips'
      ? !!me && (me.role === 'admin' || myGroups.includes(row.group_id)) : canRead(table,row);
    // Context guard covers popups; explicit page guard covers every page request.
    const handler: Parameters<typeof page.route>[1] = async route => {
      const req = route.request(), url = new URL(req.url());
      if (phase1) {
        me = tables.trip_members.find(m => m.user_id === userId);
        myGroups.splice(0, myGroups.length, ...tables.group_members.filter(g => g.member_id === me?.id).map(g => g.group_id));
      }
      requests.push({ url: req.url(), authorization: req.headers().authorization });
      if (!['127.0.0.1', 'localhost'].includes(url.hostname)) { blocked.push(req.url()); await route.abort('blockedbyclient'); return; }
      const json = (data: unknown, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data), headers });
      if (url.pathname.startsWith('/api/') && (req.headers().authorization !== `Bearer ${token}` || !me)) { await json({ error: 'MEMBER_REQUIRED' }, 403); return; }
      if (url.pathname === '/api/photos/urls') {
        const body = req.postDataJSON();
        if (!canTrip(body.tripId)) { await json({ error: 'TRIP_FORBIDDEN' }, 403); return; }
        writes.push({ table: 'media-urls', method: req.method(), body, query: '' });
        const visible = tables.trip_photos.filter(p => p.trip_id === body.tripId && body.photoIds.includes(p.id) && canTrip(p.trip_id) && p.is_storage);
        signedSequence++;
        const result = Object.fromEntries(visible.map(p => {
          const original = String(p.storage_path);
          const key = body.variant === 'thumb' && !/\.(mp4|mov)$/i.test(original) ? original.replace(/\.[^/.]+$/, '') + '_thumb.webp' : original;
          return [String(p.id), { url: `http://127.0.0.1:54321/mock-media/signed/${key}?signature=synthetic-${signedSequence}`, expiresAt: Date.now()+900000 }];
        }));
        await json(result, 200, { 'cache-control': 'no-store' }); return;
      }
      if (url.pathname === '/api/photos/presign') {
        if (!canTrip(req.postDataJSON().tripId)) { await json({ error: 'TRIP_FORBIDDEN' }, 403); return; }
        writes.push({ table: 'presign', method: req.method(), body: req.postDataJSON(), query: '' });
        const key = `trips/${id(41)}/day1/mock.webp`;
        await json({ key, uploadUrl: 'http://127.0.0.1:54321/mock-put/main', thumbUploadUrl: 'http://127.0.0.1:54321/mock-put/thumb', contentType: 'image/webp' }); return;
      }
      if (url.pathname === '/api/photos/object') { writes.push({ table: 'object-delete', method: req.method(), body: req.postDataJSON(), query: '' }); await json({ ok: true }); return; }
      // Never execute service-proxy handlers in the app server.
      if (url.pathname.startsWith('/api/places/')) { writes.push({table:'places',method:req.method(),body:req.postDataJSON(),query:url.pathname}); await json({ places:[], results: [], weekdayDescriptions: [] }); return; }
      if (url.pathname.startsWith('/mock-put/')) { writes.push({ table: 'object', method: req.method(), body: { bytes: req.postDataBuffer()?.length, contentType: req.headers()['content-type'] }, query: '' }); await route.fulfill({ status: 200 }); return; }
      if (url.pathname.startsWith('/mock-media/') || url.pathname.startsWith('/storage/v1/mock-media/')) { await route.fulfill({ contentType: 'image/png', body: png }); return; }
      if (url.pathname === '/auth/v1/logout') { await route.fulfill({ status: 204 }); return; }
      if (url.pathname.startsWith('/auth/v1/')) { await json(userId ? user : { user: null, session: null }); return; }
      if (url.pathname.startsWith('/storage/v1/')) {
        if (url.pathname.startsWith('/storage/v1/object/sign/')) {
          const parts = url.pathname.slice('/storage/v1/object/sign/'.length).split('/');
          const bucket = parts.shift(), path = parts.join('/');
          const tripId = /^covers\/([0-9a-f-]{36})\//.exec(path)?.[1];
          const referenced = bucket === 'trip-covers' && tripId && canTrip(tripId);
          const legacy = bucket === 'trip-photos' && tables.trip_photos.some(p => canTrip(p.trip_id) && String(p.url).includes('/trip-photos/'+path));
          if (!referenced && !legacy) { await json({ message: 'RLS_DENIED' },403); return; }
          writes.push({ table: 'storage-sign', method: req.method(), body: req.postDataJSON(), query: url.pathname });
          await json({ signedURL: `/mock-media/storage/${bucket}/${path}?token=synthetic` }); return;
        }

        if (['POST', 'PUT', 'DELETE'].includes(req.method())) {
          const match = url.pathname.match(/\/trip-covers\/covers\/([0-9a-f-]{36})\//);
          if (!match || !canTrip(match[1])) { await json({ message: 'RLS_DENIED' }, 403); return; }
          writes.push({ table: 'cover-storage', method: req.method(), body: { bytes: req.postDataBuffer()?.length }, query: url.pathname });
        }
        await json({ Key: 'mock-cover' }); return;
      }
      if (url.pathname.startsWith('/realtime/')) { await route.abort(); return; }
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        const rpcName = url.pathname.split('/').at(-1)!;
        const travelArgs=req.postDataJSON()??{};
        const lodgingResult=lodgingRpc(rpcName,travelArgs,tables,me,canTrip,()=>id(next++));
        if(lodgingResult){if(lodgingResult.error)await json({message:lodgingResult.error,code:lodgingResult.code??'42501'},400);else await json(lodgingResult.data);return;}
        const transportResult=transportRpc(rpcName,travelArgs,tables,me,canTrip,()=>id(next++));
        if(transportResult){if(transportResult.error)await json({message:transportResult.error,code:transportResult.code??'42501'},400);else await json(transportResult.data);return;}
        const preferenceResult=preferencesRpc(rpcName,travelArgs,tables,me,canTrip);
        if(preferenceResult){if(preferenceResult.error)await json({message:preferenceResult.error,code:'42501'},400);else await json(preferenceResult.data);return;}
        if(['app_destinations_read','app_destinations_write','app_destination_candidate'].includes(rpcName)) {
          const trip=tables.trips.find(t=>t.id===travelArgs.p_trip);
          const fail=async(message:string)=>json({message,code:'42501'},400);
          if(!me||!trip||!canTrip(trip.id)) {await fail('DESTINATIONS_FORBIDDEN');return;}
          let setting=tables.trip_destination_settings.find(s=>s.trip_id===trip.id);
          if(rpcName!=='app_destinations_read') {
            writes.push({table:rpcName,method:req.method(),body:travelArgs,query:''});
            if(['completed','archived'].includes(String(trip.manual_lifecycle??trip.lifecycle))){await fail('DESTINATIONS_FORBIDDEN');return;}
            if(travelArgs.p_version!==trip.version){await fail('TRIP_VERSION_CONFLICT');return;}
            if(rpcName==='app_destination_candidate') {
              const response=phaseRpc('app_pretrip_write',{p_trip:trip.id,p_expected_version:travelArgs.p_version,p_action:'candidate',p_data:travelArgs.p_data});
              if(response?.error){await json(response.error,400);return;}
              const row=tables.trip_bucket_list.find(c=>c.id===(response?.data as Row)?.id);if(row)row.price_currency=travelArgs.p_currency;
              await json(response?.data);return;
            }
            const rows=travelArgs.p_segments as Row[];
            if(!Array.isArray(rows)||rows.length>50||rows.some((s,i)=>!s.country||!s.city||!s.timezone||Number(s.lat)<-90||Number(s.lat)>90||Number(s.lng)<-180||Number(s.lng)>180||String(s.start_date)<String(trip.start_date)||String(s.end_date)>String(trip.end_date)||String(s.end_date)<String(s.start_date)||(i>0&&String(s.start_date)<String(rows[i-1].start_date)))){await fail('DESTINATIONS_INVALID');return;}
            if(!setting){setting={trip_id:trip.id};tables.trip_destination_settings.push(setting);}
            Object.assign(setting,{day_zero:travelArgs.p_day_zero,segments:structuredClone(rows)});trip.version=Number(trip.version)+1;
          }
          await json({day_zero:setting?.day_zero??false,segments:setting?.segments??[],version:trip.version});return;
        }
        const recycleResponse=recycleRpc(tables,me,canTrip,()=>id(next++),rpcName,travelArgs);
        if(recycleResponse){writes.push({table:rpcName,method:req.method(),body:travelArgs,query:''});if('error' in recycleResponse)await json(recycleResponse.error,400);else await json(recycleResponse.data);return;}
        const recordResponse=recordsRpc(tables,me,canTrip,()=>id(next++),rpcName,travelArgs);
        if(recordResponse){writes.push({table:rpcName,method:req.method(),body:travelArgs,query:''});if ('error' in recordResponse) await json(recordResponse.error, 400); else await json(recordResponse.data);return;}
        const travelResponse=travelRpc(tables,me,canTrip,()=>id(next++),rpcName,travelArgs);
        if(travelResponse){writes.push({table:rpcName,method:req.method(),body:travelArgs,query:''});if ('error' in travelResponse) await json(travelResponse.error, 400); else await json(travelResponse.data);return;}
        if (phase1) {
          const args = req.postDataJSON() ?? {};
          writes.push({ table: rpcName, method: req.method(), body: args, query: '' });
          const response = phaseRpc(rpcName, args);
          if (response) { await json(response.error ?? response.data, response.error ? 400 : 200); return; }
        }
        if (!rpcAvailable) { await json({code:'PGRST202'},404); return; }
        if (url.pathname.endsWith('/app_claim_member_by_verified_email')) { await json(me ? 'ALREADY_BOUND' : 'EMAIL_MISMATCH'); return; }
        if (url.pathname.endsWith('/app_list_members')) {
          await json(tables.trip_members.filter(m=>canRead('trip_members',m)).map(m=>({id:m.id,nickname:m.nickname,real_name:m.real_name,role:m.role,user_id:m.user_id,created_at:m.created_at,email:me?.role==='admin'||m.id===me?.id?m.email:null}))); return;
        }
        await json({code:'PGRST202'},404); return;
      }
      if (url.pathname.startsWith('/rest/v1/')) {
        if (req.headers().authorization !== `Bearer ${token}`) { await json({error:'AUTH_REQUIRED'},401); return; }
        const table = url.pathname.split('/').at(-1)!;
        if (!tables[table]) { await json({ message: `Unknown mock table ${table}` }, 400); return; }
        let rows = tables[table].filter(row => canRead(table,row)).filter(row => [...url.searchParams].every(([key, filter]) => {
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
        // Production legacy shape: no ticket pair UNIQUE exists until owner applies 00600.
        if (table === 'trip_member_ticket_status' && method === 'POST' && url.searchParams.has('on_conflict')) {
          await json({ code: '42P10', message: 'Synthetic legacy schema has no matching unique constraint' }, 400); return;
        }
        if (['POST', 'PATCH', 'DELETE'].includes(method)) {
          const body = req.postData() ? req.postDataJSON() : null;
          writes.push({ table, method, body, query: url.search });
          const proposed = Array.isArray(body) ? body : [body];
          if (method !== 'DELETE' && (['groups','group_members','trip_members'].includes(table) ? me?.role !== 'admin' :
            (method === 'POST' ? proposed.some(r=>!canWrite(table,r)) : rows.some(r=>!canWrite(table,{...r,...body}))))) { await json({error:'RLS_DENIED'},403); return; }
          if (method === 'POST') {
            rows = proposed.map(row => {
              const keys = url.searchParams.get('on_conflict')?.split(',');
              const existing = req.headers().prefer?.includes('resolution=merge-duplicates') && keys ? tables[table].find(r => keys.every(k => r[k] === row[k])) : undefined;
              if (existing) { Object.assign(existing, row); return existing; }
              const created = { id: id(next++), created_at: '2026-12-24T00:00:00Z', ...(['trips','flight_segments','lodging_stays','transport_segments','wallet_items','booking_private_details'].includes(table) ? { version: 1 } : {}), ...row };
              tables[table].push(created); return created;
            });
          }
          if (method === 'PATCH') rows.forEach(row => { Object.assign(row, body); if (phase1 && table === 'trips') row.version = Number(row.version) + 1; });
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
        if (select && select !== '*') rows = rows.map(row => Object.fromEntries(select.split(',').map(expression => { const key = expression.split('::')[0]; return [key, row[key]]; })));
        const single = req.headers().accept?.includes('application/vnd.pgrst.object');
        if (single && rows.length !== 1) { await json({ code: 'PGRST116', message: 'Expected one row' }, 406); return; }
        await route.fulfill({ status: method === 'POST' ? 201 : 200, contentType: 'application/json', headers: { 'content-range': `0-${Math.max(0, count - 1)}/${count}`, 'access-control-expose-headers': 'content-range' }, body: method === 'HEAD' ? '' : JSON.stringify(single ? rows[0] : rows) }); return;
      }
      if (url.pathname.startsWith('/api/')) { await route.abort('blockedbyclient'); return; }
      // No unknown loopback Supabase requests can escape to an actual stack.
      if (url.origin !== new URL(baseURL).origin) { blocked.push(req.url()); await route.abort(); return; }
      await route.continue();
    };
    await context.route('**/*', handler);
    await page.route('**/*', handler);
    return { writes, blocked, tables, switchActor, requests, changeSession };
}
