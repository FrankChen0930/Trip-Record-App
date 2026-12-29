import { randomUUID } from 'node:crypto';
import { executeRead } from '../ai-ops/service.ts';
import type { ReadPort } from '../ai-ops/port.ts';
import type { RequestContext } from '../server/context.ts';
export interface ConnectionGrant {
 id: string; user_id: string; member_id: string; trip_ids: string[]; version: number; operations?: string[]; unified_activity?: boolean; write_mode?: 'direct'|'propose'|'read_only'; grant_mode?: 'trips'|'created'|'accessible'; excluded_trip_ids?: string[];
}
export interface ReadConnection {
 grant: ConnectionGrant; context: RequestContext; port: ReadPort; client?: import('@supabase/supabase-js').SupabaseClient;
 /** Reload token, grant, client and current membership. Refuse on any change. */
 recheck(options?: {removedTripId?:string}): Promise<void>;
}
export interface ConnectionResolver { resolve(token: string): Promise<ReadConnection>; close?(): Promise<void> }
/** Deployment and test harness use exactly this handler. No runner identity or fallback. */
export function readOnlyHandler(options: { enabled: boolean; hosts: readonly string[]; resolver: ConnectionResolver }) {
 return async (request: Request): Promise<Response> => {
  const requestId = randomUUID();
  const reply = (body: object, status: number) => Response.json({ ...body, requestId }, {
   status, headers: { 'Cache-Control': 'no-store', 'X-Request-ID': requestId },
  });
  const deny = (code: string, status: number) => reply({ ok: false, error: { code, status } }, status);
  if (!options.enabled) return deny('ENTRY_DISABLED', 503);
  const host = new URL(request.url).host;
  if (!options.hosts.includes(host) || (request.headers.has('host') && request.headers.get('host') !== host)) return deny('HOST_REFUSED', 403);
  if (request.headers.has('origin')) return deny('ORIGIN_REFUSED', 403);
  if (request.method !== 'POST') return deny('METHOD_NOT_ALLOWED', 405);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return deny('INVALID_INPUT', 400);
  try {
   const auth = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '');
   if (!auth) return deny('CONNECTION_REQUIRED', 401);
   // Bound the stream itself; Content-Length alone is untrusted.
   const reader = request.body?.getReader();
   if (!reader) return deny('INVALID_INPUT', 400);
   let raw = '', size = 0;
   const decoder = new TextDecoder();
   for (;;) {
    const chunk = await reader.read(); if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 4096) { await reader.cancel(); return deny('INVALID_INPUT', 400); }
    raw += decoder.decode(chunk.value, { stream: true });
   }
   raw += decoder.decode();
   let body;
   try { body = JSON.parse(raw); } catch { return deny('INVALID_INPUT', 400); }
   if (!body || typeof body !== 'object' || Array.isArray(body) ||
    Object.keys(body).some(k => !['operation', 'input'].includes(k)) ||
    body.operation !== 'list_trips' || !body.input || typeof body.input !== 'object' || Array.isArray(body.input) ||
    Object.keys(body.input).some(k => !['cursor', 'limit'].includes(k))) return deny('OPERATION_REFUSED', 400);
   const connection = await options.resolver.resolve(auth[1]);
   // Resolver supplies a caller-RLS port filtered to grant trips BEFORE pagination.
   const result = await executeRead<'list_trips'>(connection.context, connection.port, { operation: 'list_trips', ...body.input });
   if (!result.ok) return reply(result, result.error.status);
   if (result.data.items.some(t => !connection.grant.trip_ids.includes(t.id))) return deny('CONNECTION_REFUSED', 403);
   await connection.recheck();
   return reply({ ok: true, data: { ...result.data, items: result.data.items.map(t => ({
    id: t.id, name: t.name, startDate: t.startDate, endDate: t.endDate,
    timezone: null, availableOperations: ['list_trips'],
   })) } }, 200);
  } catch { return deny('CONNECTION_REFUSED', 403); }
 };
}
