import test from 'node:test';
import assert from 'node:assert/strict';
import { memoRepository } from '../server/memoRepository.ts';
import { executeRead, resolveDay } from './service.ts';
import { executeAppRead } from './app.ts';
import { mockFixture, id } from '../../scripts/ai-ops/mock.ts';
import { futureOperations } from './contracts.ts';
import type { FutureInput, ReadOperation, ReadOutputs, Result } from './contracts.ts';
function data<T>(r: Result<T>): T { assert.equal(r.ok, true, JSON.stringify(r)); if (!r.ok) throw new Error('failed'); return r.data; }
const error = (code: string, status: number) => ({ ok: false, error: { code, status } });
test('organizer and companion run four reads; exact whitelist and unchanged snapshot', async () => {
 const f = mockFixture(), before = f.snapshot();
 for (const role of ['organizer', 'member'] as const) {
  const run = <O extends ReadOperation>(operation: O, args = {}) => executeRead<O>(f.context(role), f.port, { operation, ...args });
  const trips = data(await run('list_trips'));
  assert.deepEqual(Object.keys(trips.items[0]).sort(), ['availableOperations', 'endDate', 'id', 'name', 'startDate', 'timezone']);
  assert.deepEqual(trips.items[0].availableOperations, ['list_trips', 'get_itinerary', 'list_candidates', 'get_vote_summary', 'list_drafts']);
  const itinerary = data(await run('get_itinerary', { tripId: f.tripId, day: 2 }));
  assert.equal(itinerary.date, '2035-01-17'); assert.equal(itinerary.timezone, 'Asia/Seoul');
  assert.deepEqual(itinerary.timed.map(r => r.id), [id(110)]); assert.deepEqual(itinerary.timeTbd.map(r => r.id), [id(111)]);
  assert.deepEqual(Object.keys(itinerary.timed[0]).sort(), ['category', 'endTime', 'id', 'name', 'startTime']);
  const candidates = data(await run('list_candidates', { tripId: f.tripId }));
  assert.equal(candidates.items.length, 3); assert.deepEqual(Object.keys(candidates.items[0]).sort(), ['category', 'id', 'name']);
  const votes = data(await run('get_vote_summary', { tripId: f.tripId }));
  assert.deepEqual(votes.items[0], { candidateId: id(91), counts: { '3': 1, '2': 0, '0': 1, '-1': 0, '-3': 0 }, score: 3, validVoteCount: 2, eligibleCount: 2 });
  assert.doesNotMatch(JSON.stringify([trips, itinerary, candidates, votes]), /SENTINEL|member_id|nickname|email|source|note|diary|ticket|preferences/);
 }
 assert.equal(f.snapshot(), before);
});
test('summary-only sees metadata, hidden/missing indistinguishable, revoked and account switch reload facts', async () => {
 const f = mockFixture();
 assert.deepEqual(data(await executeRead<'list_trips'>(f.context('summary'), f.port, { operation: 'list_trips' })).items[0].availableOperations, ['list_trips']);
 for (const operation of ['get_itinerary', 'list_candidates', 'get_vote_summary']) {
  assert.deepEqual(await executeRead(f.context('summary'), f.port, { operation, tripId: f.tripId, ...(operation === 'get_itinerary' ? { day: 2 } : {}) }), error('FORBIDDEN', 403));
  for (const role of ['uninvited', 'revoked'] as const) assert.deepEqual(await executeRead(f.context(role), f.port, { operation, tripId: f.tripId, ...(operation === 'get_itinerary' ? { day: 2 } : {}) }), error('NOT_FOUND', 404));
 }
 // Mock summary source contains a now-hidden trip: service fails closed instead of returning it.
 assert.deepEqual(await executeRead(f.context('uninvited'), f.port, { operation: 'list_candidates', tripId: id(999) }), error('NOT_FOUND', 404));
 const ctx = f.context('member');
 assert.equal((await executeRead(ctx, f.port, { operation: 'list_candidates', tripId: f.tripId })).ok, true);
 f.repository.trips[0].participants = f.repository.trips[0].participants.filter(p => p.memberId !== ctx.memberId);
 assert.deepEqual(await executeRead(ctx, f.port, { operation: 'get_itinerary', tripId: f.tripId, day: 2 }), error('FORBIDDEN', 403));
 f.repository.actors[1].member.status = 'suspended';
 assert.deepEqual(await executeRead(ctx, f.port, { operation: 'list_trips' }), error('MEMBER_REQUIRED', 403));
 const swapped = { ...f.context('organizer'), userId: f.context('uninvited').userId };
 assert.deepEqual(await executeRead(swapped, f.port, { operation: 'list_trips' }), error('MEMBER_REQUIRED', 403));
});
test('explicit readable draft only, active/name mismatch/cross-trip denied', async () => {
 const f = mockFixture(), ctx = f.context('member');
 const read = (draft: { id: string; name: string }) => executeRead<'get_itinerary'>(ctx, f.port, { operation: 'get_itinerary', tripId: f.tripId, day: 2, draft });
 assert.deepEqual(data(await read(f.draft)).timed.map(r => r.id), [id(112)]);
 for (const draft of [{ id: id(100), name: '正式方案' }, { ...f.draft, name: '錯誤名稱' }, { id: id(102), name: '跨旅程草案' }]) assert.deepEqual(await read(draft), error('NOT_FOUND', 404));
});
test('stable bounded keyset pagination scopes cursor to user, trip, operation', async () => {
 const f = mockFixture(), ctx = f.context('member');
 const first = data(await executeRead<'list_candidates'>(ctx, f.port, { operation: 'list_candidates', tripId: f.tripId, limit: 1 }));
 assert.ok(first.nextCursor); assert.deepEqual(first.items.map(r => r.id), [id(91)]);
 const second = data(await executeRead<'list_candidates'>(ctx, f.port, { operation: 'list_candidates', tripId: f.tripId, limit: 2, cursor: first.nextCursor }));
 assert.deepEqual(second.items.map(r => r.id), [id(92), id(93)]); assert.equal(second.nextCursor, null);
 for (const cursor of ['', 'bad', first.nextCursor.slice(2)]) assert.deepEqual(await executeRead(ctx, f.port, { operation: 'list_candidates', tripId: f.tripId, cursor }), error('INVALID_CURSOR', 400));
 assert.deepEqual(await executeRead(f.context('organizer'), f.port, { operation: 'list_candidates', tripId: f.tripId, cursor: first.nextCursor }), error('INVALID_CURSOR', 400));
 assert.deepEqual(await executeRead(ctx, f.port, { operation: 'get_vote_summary', tripId: f.tripId, cursor: first.nextCursor }), error('INVALID_CURSOR', 400));
 for (const limit of [0, 51, 1.1, '1']) assert.deepEqual(await executeRead(ctx, f.port, { operation: 'list_candidates', tripId: f.tripId, limit }), error('INVALID_INPUT', 400));
});
test('Day mapping handles leap date, Day 0, timezone and rejects normalized dates and instants', async () => {
 const f = mockFixture(), trip = { ...f.repository.trips[0].trip, startLocalDate: '2028-02-28', endLocalDate: '2028-03-01' };
 assert.equal(resolveDay(trip, { day: 2 }).date, '2028-02-29'); assert.equal(resolveDay(trip, { date: '2028-03-01' }).day, 3);
 assert.throws(() => resolveDay(trip, { day: 0 }), /DATE_OUT_OF_RANGE/);
 assert.equal(resolveDay(trip, { day: 0 }, true).date, '2028-02-28');
 for (const date of ['2028-02-30', '2028-03-02', '2028-02-26']) assert.throws(() => resolveDay(trip, { date }), /DATE_OUT_OF_RANGE/);
 assert.throws(() => resolveDay({ ...trip, startTimezone: 'fake/zone' }, { day: 2 }), /DATA_UNAVAILABLE/);
 for (const args of [{}, { day: 2, date: '2035-01-17' }, { date: '2035-01-16T15:00:00Z' }, { day: -1 }, { day: 1, actor: 'organizer' }]) assert.deepEqual(await executeRead(f.context('member'), f.port, { operation: 'get_itinerary', tripId: f.tripId, ...args }), error('INVALID_INPUT', 400));
});
test('five levels aggregate valid bound voters only, never identities or nonresponders', async () => {
 const f = mockFixture();
 f.port.votesData = [3, 2, 0, -1, -3].map((preference, n) => ({ trip_id: f.tripId, candidate_id: id(91), member_id: id(11 + n), preference }));
 // Each level is covered independently, using an eligible identity; invalid level/identity excluded.
 for (const preference of [3, 2, 0, -1, -3]) {
  f.port.votesData = [{ trip_id: f.tripId, candidate_id: id(91), member_id: id(11), preference }, { trip_id: f.tripId, candidate_id: id(91), member_id: id(12), preference: 99 }, { trip_id: f.tripId, candidate_id: id(91), member_id: id(15), preference: 3 }];
  const r = data(await executeRead<'get_vote_summary'>(f.context('member'), f.port, { operation: 'get_vote_summary', tripId: f.tripId }));
  assert.equal(r.items[0].score, preference); assert.equal(r.items[0].validVoteCount, 1);
  assert.deepEqual(Object.keys(r.items[0]).sort(), ['candidateId', 'counts', 'eligibleCount', 'score', 'validVoteCount']);
 }
});
test('post-read reauthorization catches mid-call revocation and errors never expose internals', async () => {
 const f = mockFixture(), original = f.port.candidates.bind(f.port);
 f.port.candidates = async (...args) => { const rows = await original(...args); f.repository.actors[1].member.status = 'archived'; return rows; };
 assert.deepEqual(await executeRead(f.context('member'), f.port, { operation: 'list_candidates', tripId: f.tripId }), error('MEMBER_REQUIRED', 403));
 f.port.summaries = async () => { throw new Error('SECRET provider message'); };
 assert.deepEqual(await executeRead(f.context('organizer'), f.port, { operation: 'list_trips' }), error('DATA_UNAVAILABLE', 503));
});
test('MCP and future operations remain disabled; App requires a verified session', async () => {
 const f = mockFixture();
 const scope = { tripId: f.tripId, expectedVersion: 1, requestId: 'synthetic-request', authorizationId: 'synthetic-authorization' };
 const contracts: FutureInput[] = [
  { operation: 'add_candidates', scope, candidates: [{ clientRef: 'a', name: '合成', category: 'cafe' }], selectedRefs: ['a'] },
  { operation: 'create_plan_draft', scope, name: '合成', active: false, placements: [{ candidateRef: 'a', planRef: 'draft-a', day: 2 }] },
  { operation: 'list_activity', tripId: f.tripId, onlyOwnUndoableImportBatches: true },
  { operation: 'undo_action', scope, batchId: id(900), receiptId: id(901) },
 ];
 assert.deepEqual(contracts.map(r => r.operation), [...futureOperations]);
 for (const input of contracts) assert.deepEqual(await executeRead(f.context('organizer'), f.port, input), error('WRITE_TOOLS_DISABLED', 403));
 assert.deepEqual(await executeRead(f.context('organizer', 'mcp'), f.port, { operation: 'list_trips' }), error('MCP_GRANT_REQUIRED', 403));
 assert.deepEqual(await executeAppRead(new Request('http://internal.invalid'), { operation: 'list_trips' }, 'mcp'), error('MCP_GRANT_REQUIRED', 403));
 assert.deepEqual(await executeAppRead(new Request('http://internal.invalid'), { operation: 'list_trips' }, 'human'), error('AUTH_REQUIRED', 401));
});
// Compile-time output types remain separate from source rows.
const outputType: ReadOutputs['list_candidates'] = { items: [{ id: id(1), name: '合成', category: 'cafe' }], nextCursor: null };
void outputType;

test('plan switch during a read refuses a mixed official/draft response', async () => {
 const f = mockFixture(); let calls = 0;
 f.port.activePlan = async () => ++calls === 1 ? id(100) : id(101);
 assert.deepEqual(await executeRead(f.context('member'), f.port, { operation: 'get_itinerary', tripId: f.tripId, day: 2 }), { ok: false, error: { code: 'DATA_UNAVAILABLE', status: 503 } });
});

test('caller destination setting controls first/last day, date equivalence and range', async () => {
 const f = mockFixture();
 for (const zero of [false, true]) {
  f.port.dayZeroData = zero;
  const read = (input: object) => executeRead<'get_itinerary'>(f.context('member'), f.port, { operation: 'get_itinerary', tripId: f.tripId, ...input });
  const first = zero ? 0 : 1, last = zero ? 4 : 5;
  for (const [day, date] of [[first, '2035-01-16'], [last, '2035-01-20']] as const) {
   const byDay = data(await read({ day }));
   assert.equal(byDay.date, date); assert.equal(byDay.day, day);
   assert.deepEqual(data(await read({ date })), byDay);
  }
  for (const input of [{ day: last + 1 }, { date: '2035-01-15' }, { date: '2035-01-21' }, ...(!zero ? [{ day: 0 }] : [])]) assert.deepEqual(await read(input), error('DATE_OUT_OF_RANGE', 400));
 }
});
test('destination setting changed during read refuses a mixed day mapping', async () => {
 const f = mockFixture(); let calls = 0;
 f.port.dayZero = async () => ++calls > 1;
 assert.deepEqual(await executeRead(f.context('member'), f.port, { operation: 'get_itinerary', tripId: f.tripId, day: 2 }), error('DATA_UNAVAILABLE', 503));
});

test('five-trip list shares one actor and one facts read per trip, preserving output and order', async () => {
 const f = mockFixture(), base = f.repository.trips[0];
 f.repository.trips = Array.from({ length: 5 }, (_, n) => ({
  trip: { ...base.trip, id: id(200 + n) },
  participants: base.participants.map(p => ({ ...p, tripId: id(200 + n) })),
 }));
 f.port.summaries = async () => f.repository.trips.map(({ trip }) => ({ id: trip.id, name: trip.name, start_date: trip.startLocalDate, end_date: trip.endLocalDate }));
 const expected = await executeRead(f.context('organizer'), f.port, { operation: 'list_trips' });
 let actors = 0;
 const trips = new Map<string, number>();
 const repository = memoRepository({
  actor: async (u, m) => { actors++; return f.repository.actor(u, m); },
  trip: async (a, id) => { trips.set(id, (trips.get(id) ?? 0) + 1); return f.repository.trip(a, id); },
  resource: (...args) => f.repository.resource(...args),
 });
 const actual = await executeRead({ ...f.context('organizer'), repository }, f.port, { operation: 'list_trips' });
 assert.equal(actual.ok, true);
 assert.deepEqual(actual, expected);
 assert.equal(actors, 1);
 assert.equal(trips.size, 5);
 assert.deepEqual([...trips.values()], [1, 1, 1, 1, 1]);
});
