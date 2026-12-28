import { authorizeTripAction } from '../server/authorization.ts';
import type { RequestContext } from '../server/context.ts';
import { ServerDataError, uuid, boundedInteger } from '../server/errors.ts';
import { platformAccess } from '../authz/policy.ts';
import type { AuthzContext, Trip } from '../authz/types.ts';
import { voteTally } from '../../features/plan/pretrip.ts';
import { readOperations, futureOperations, errorCodes, type ErrorCode, type ReadInput, type ReadOutputs, type ReadOperation, type Result, type TripSummary, type Page } from './contracts.ts';
import type { ReadPort, ItemRow } from './port.ts';
const fail = (code: ErrorCode, status: 400 | 401 | 403 | 404 | 503): never => { throw new ServerDataError(code, status); };
function object(input: unknown): Record<string, unknown> {
 if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('INVALID_INPUT', 400);
 return input as Record<string, unknown>;
}
function keys(input: Record<string, unknown>, allowed: string[]) {
 if (Object.keys(input).some(k => !allowed.includes(k))) fail('INVALID_INPUT', 400);
}
export function parseInput(value: unknown): ReadInput {
 const i = object(value), op = i.operation;
 if (futureOperations.includes(op as typeof futureOperations[number])) return fail('WRITE_TOOLS_DISABLED', 403);
 if (!readOperations.includes(op as ReadOperation)) return fail('INVALID_INPUT', 400);
 keys(i, op === 'get_itinerary' ? ['operation', 'tripId', 'day', 'date', 'draft'] : op === 'list_trips' ? ['operation', 'limit', 'cursor'] : ['operation', 'tripId', 'limit', 'cursor']);
 if (op !== 'list_trips') uuid(i.tripId);
 if (op === 'get_itinerary') {
  if ((i.day === undefined) === (i.date === undefined)) fail('INVALID_INPUT', 400);
  if (i.day !== undefined) boundedInteger(i.day, 0, 3660);
  if (i.date !== undefined && (typeof i.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(i.date))) fail('INVALID_INPUT', 400);
  if (i.draft !== undefined) {
   const draft = object(i.draft); keys(draft, ['id', 'name']); uuid(draft.id);
   if (typeof draft.name !== 'string' || !draft.name.trim() || draft.name.length > 200) fail('INVALID_INPUT', 400);
  }
 } else {
  if (i.limit !== undefined) boundedInteger(i.limit, 1, 50);
  if (i.cursor !== undefined && (typeof i.cursor !== 'string' || !i.cursor.length || i.cursor.length > 1000)) fail('INVALID_CURSOR', 400);
 }
 return i as unknown as ReadInput;
}
/** Date is a calendar date in the trip timezone, never the host timezone or a UTC instant. Day numbering follows the caller-readable destination setting. */
export function resolveDay(trip: Trip, input: { day?: number; date?: string }, dayZero = false) {
 try { new Intl.DateTimeFormat('en', { timeZone: trip.startTimezone }).format(0); } catch { return fail('DATA_UNAVAILABLE', 503); }
 const parse = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return fail('DATA_UNAVAILABLE', 503);
  const ms = Date.parse(s + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== s) return fail('DATE_OUT_OF_RANGE', 400);
  return ms;
 };
 const start = parse(trip.startLocalDate), end = parse(trip.endLocalDate);
 const first = dayZero ? 0 : 1;
 const ms = input.date !== undefined ? parse(input.date) : start + ((input.day ?? first) - first) * 86400000;
 const day = (ms - start) / 86400000 + first;
 if (end < start || ms < start || ms > end) return fail('DATE_OUT_OF_RANGE', 400);
 return { date: new Date(ms).toISOString().slice(0, 10), day, timezone: trip.startTimezone };
}
function scope(ctx: RequestContext, i: ReadInput) { return [1, ctx.userId, ctx.memberId, i.operation, 'tripId' in i ? i.tripId : '']; }
function after(ctx: RequestContext, i: ReadInput & { cursor?: string }): string | null {
 if (!i.cursor) return null;
 try {
  const decoded = JSON.parse(Buffer.from(i.cursor, 'base64url').toString('utf8'));
  if (!Array.isArray(decoded) || decoded.length !== 6 || JSON.stringify(decoded.slice(0, 5)) !== JSON.stringify(scope(ctx, i))) return fail('INVALID_CURSOR', 400);
  return uuid(decoded[5]);
 } catch { return fail('INVALID_CURSOR', 400); }
}
function page<T extends { id: string }>(ctx: RequestContext, i: ReadInput, rows: T[], limit: number): Page<T> {
 const items = rows.slice(0, limit);
 return { items, nextCursor: rows.length > limit ? Buffer.from(JSON.stringify([...scope(ctx, i), items.at(-1)!.id])).toString('base64url') : null };
}
async function member(ctx: RequestContext) {
 if (ctx.channel === 'mcp') fail('MCP_GRANT_REQUIRED', 403);
 const actor = await ctx.repository.actor(ctx.userId, ctx.memberId);
 if (!actor || !platformAccess({ ...actor } as AuthzContext).allow) fail('MEMBER_REQUIRED', 403);
}
async function field(ctx: RequestContext, tripId: string, name: string) {
 return authorizeTripAction(ctx, tripId, 'read_field', { field: name });
}
async function operations(ctx: RequestContext, tripId: string): Promise<ReadOperation[]> {
 const result: ReadOperation[] = ['list_trips'];
 for (const [operation, name] of [['get_itinerary', 'itinerary'], ['list_candidates', 'places'], ['get_vote_summary', 'vote_summary'], ['list_drafts', 'drafts']] as const) {
  try { await field(ctx, tripId, name); result.push(operation); }
  catch (e) { if (!(e instanceof ServerDataError && e.code === 'FORBIDDEN')) throw e; }
 }
 return result;
}
function stop(row: ItemRow) {
 return { id: row.id, name: row.location, startTime: row.start_time, endTime: row.end_time, category: row.item_type };
}
/** Trusted server entry; ctx must come from verified session, never JSON/CLI/model fields. */
export async function executeRead<O extends ReadOperation>(ctx: RequestContext, port: ReadPort, input: unknown): Promise<Result<ReadOutputs[O]>> {
 try {
  // Preserve channel denial even for disabled writes and malformed input.
  await member(ctx);
  const i = parseInput(input);
  let data: ReadOutputs[ReadOperation];
  if (i.operation === 'list_trips') {
   const limit = i.limit ?? 20;
   const rows = await port.summaries(after(ctx, i), limit + 1);
   const summaries: TripSummary[] = await Promise.all(rows.map(async row => {
    const { trip } = await authorizeTripAction(ctx, row.id, 'read_summary');
    return { id: row.id, name: row.name ?? '未命名旅程', startDate: row.start_date, endDate: row.end_date, timezone: trip.startLocalDate ? trip.startTimezone : null, availableOperations: await operations(ctx, row.id) };
   }));
   data = page(ctx, i, summaries, limit);
   await Promise.all(summaries.map(row => authorizeTripAction(ctx, row.id, 'read_summary')));
  } else if (i.operation === 'list_drafts') {
   await field(ctx, i.tripId, 'drafts');
   if (!port.drafts) fail('DATA_UNAVAILABLE', 503);
   const active = await port.activePlan(i.tripId), limit = i.limit ?? 20;
   const rows = (await port.drafts!(i.tripId, after(ctx, i), limit + 1))
    .filter(r => r.trip_id === i.tripId && r.id !== active);
   data = page(ctx, i, rows.map(r => ({ id: r.id, name: r.name })), limit);
   await field(ctx, i.tripId, 'drafts');
   if (await port.activePlan(i.tripId) !== active) fail('DATA_UNAVAILABLE', 503);
  } else if (i.operation === 'get_itinerary') {
   const permission = i.draft ? 'drafts' : 'itinerary';
   const { trip } = await field(ctx, i.tripId, permission);
   const dayZero = await port.dayZero(i.tripId);
   const day = resolveDay(trip, i, dayZero);
   const active = await port.activePlan(i.tripId);
   let plan: ReadOutputs['get_itinerary']['plan'] = { kind: 'official' };
   if (i.draft) {
    const p = await port.plan(i.tripId, i.draft.id);
    if (!p || p.trip_id !== i.tripId || p.id !== i.draft.id || p.name !== i.draft.name || p.id === active) return fail('NOT_FOUND', 404);
    plan = { kind: 'draft', id: p.id, name: p.name };
   }
   const items = (await port.itinerary(i.tripId, !!i.draft, day.day)).filter(r => r.trip_id === i.tripId && r.day === day.day && r.item_type === 'activity' && (i.draft ? r.plan_id === i.draft.id : r.plan_id === null || r.plan_id === active));
   items.sort((a, b) => (a.start_time ?? '').localeCompare(b.start_time ?? '') || a.id.localeCompare(b.id));
   const fixed = (await port.fixed(i.tripId)).filter(r => r.trip_id === i.tripId && r.startLocal.slice(0, 10) <= day.date && (r.type === 'flight' ? day.date <= r.endLocal.slice(0, 10) : day.date < r.endLocal.slice(0, 10)))
    .sort((a, b) => a.startLocal.localeCompare(b.startLocal) || a.id.localeCompare(b.id))
    .map(r => ({ id: r.id, name: r.name, type: r.type, startLocal: r.startLocal, endLocal: r.endLocal, startTimezone: r.startTimezone, endTimezone: r.endTimezone }));
   data = { tripId: i.tripId, ...day, plan, fixed, timed: items.filter(r => !!r.start_time).map(stop), timeTbd: items.filter(r => !r.start_time).map(stop) };
   await field(ctx, i.tripId, permission);
   if (await port.activePlan(i.tripId) !== active || await port.dayZero(i.tripId) !== dayZero) fail('DATA_UNAVAILABLE', 503);
  } else {
   const permission = i.operation === 'list_candidates' ? 'places' : 'vote_summary';
   await field(ctx, i.tripId, permission);
   const limit = i.limit ?? 20;
   const rows = (await port.candidates(i.tripId, after(ctx, i), limit + 1)).filter(r => r.trip_id === i.tripId);
   const selected = page(ctx, i, rows, limit);
   if (i.operation === 'list_candidates') {
    data = { items: selected.items.map(r => ({ id: r.id, name: r.title, category: r.category })), nextCursor: selected.nextCursor };
   } else {
    const ids = selected.items.map(r => r.id);
    const votes = (await port.votes(i.tripId, ids)).filter(v => v.trip_id === i.tripId && ids.includes(v.candidate_id) && [3, 2, 0, -1, -3].includes(v.preference));
    const eligible = await port.eligible(i.tripId);
    data = { nextCursor: selected.nextCursor, items: ids.map(candidateId => {
     const tally = voteTally(votes, candidateId, eligible);
     return { candidateId, counts: { '3': tally.counts[0], '2': tally.counts[1], '0': tally.counts[2], '-1': tally.counts[3], '-3': tally.counts[4] }, score: tally.score, validVoteCount: tally.replied, eligibleCount: tally.total };
    }) };
   }
   await field(ctx, i.tripId, permission);
  }
  await member(ctx);
  return { ok: true, data: data as ReadOutputs[O] };
 } catch (error) {
  const known = error instanceof ServerDataError && (errorCodes as readonly string[]).includes(error.code);
  return { ok: false, error: { code: known ? error.code as ErrorCode : 'DATA_UNAVAILABLE', status: known ? error.status : 503 } };
 }
}
