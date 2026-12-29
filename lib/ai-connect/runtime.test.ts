import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { connectionResolver, brokerLookupWithPool } from './runtime.ts';
import { mcpHandler } from './mcp.ts';
import { authorizedConnection, runOperation, operationsHandler } from './operations.ts';
import { executeRead } from '../ai-ops/service.ts';
import { id } from '../../scripts/ai-ops/mock.ts';

function fixture() {
 const tripIds = Array.from({ length: 5 }, (_, n) => id(200 + n));
 const grant = { id: id(1), user_id: id(2), member_id: id(3), trip_ids: tripIds, version: 1, operations: ['list_trips'] };
 let current: typeof grant | null = structuredClone(grant);
 let lookups = 0, actors = 0, summaries = 0, activeTrips = 0, maxActiveTrips = 0;
 let memberActive = true, visible = true;
 const trips = new Map<string, number>();
 const reads: string[] = [];
 const client = { rpc(name: string, args?: { p_trip: string }) {
  if (name === 'app_current_membership') {
   actors++; reads.push('actor');
   return Promise.resolve({ data: memberActive ? { id: grant.member_id, status: 'active', platformRole: 'member', groups: [{ groupId: id(4), role: 'member' }] } : null, error: null });
  }
  if (name === 'app_trip_authorization_facts') {
   reads.push('trip');
   const tripId = args!.p_trip;
   trips.set(tripId, (trips.get(tripId) ?? 0) + 1);
   activeTrips++; maxActiveTrips = Math.max(maxActiveTrips, activeTrips);
   const data = visible ? { id: tripId, groupId: id(4), organizerMemberId: grant.member_id, visibility: 'limited', lifecycle: 'planning', participants: [] } : null;
   return new Promise(resolve => setImmediate(() => { activeTrips--; resolve({ data, error: null }); }));
  }
  assert.equal(name, 'app_trip_summaries'); summaries++; reads.push('summaries');
  const result = { data: tripIds.map(id => ({ id, name: 'Trip', start_date: null, end_date: null })), error: null };
  const query = { select: () => query, in: () => query, order: () => query, limit: () => Promise.resolve(result) };
  return query;
 } } as unknown as SupabaseClient;
 const resolver = connectionResolver({ async lookup() { lookups++; reads.push('lookup'); return structuredClone(current); } }, { async issue() { return 'synthetic'; } }, () => client);
 return { grant, resolver, trips, reads,
  revoke: () => { current = null; }, change: () => { current = { ...grant, version: 2 }; },
  deactivate: () => { memberActive = false; }, hide: () => { visible = false; },
  counts: () => ({ lookups, actors, summaries, maxActiveTrips }),
 };
}
const request = () => new Request('https://synthetic.invalid', { headers: { authorization: `Bearer ${'a'.repeat(43)}` } });

test('resolved request performs exactly one final recheck: 15 DB calls in seven dependency waves', async () => {
 const f = fixture();
 const connection = await authorizedConnection(request(), f.resolver);
 assert.deepEqual(f.counts(), { lookups: 1, actors: 1, summaries: 0, maxActiveTrips: 0 });
 let rechecks = 0;
 const recheck = connection.recheck;
 connection.recheck = async () => { rechecks++; assert.equal(f.counts().summaries, 1); await recheck(); };
 const result = await runOperation(connection, 'list_trips', {}, 'https://synthetic.invalid');
 assert.equal(result.ok, true); assert.equal(rechecks, 1);
 assert.deepEqual(f.counts(), { lookups: 2, actors: 2, summaries: 1, maxActiveTrips: 5 });
 assert.deepEqual([...f.trips.values()], [2, 2, 2, 2, 2]);
 assert.equal(f.reads.length, 15);
 assert.deepEqual(f.reads.filter((read, index) => read !== f.reads[index - 1]), ['lookup', 'actor', 'summaries', 'trip', 'lookup', 'actor', 'trip']);
 // A second connection must reload membership and each trip even on the same resolver.
 const next = await f.resolver.resolve('another-token');
 assert.equal((await executeRead(next.context, next.port, { operation: 'list_trips' })).ok, true);
 assert.equal(f.counts().actors, 3);
 assert.deepEqual([...f.trips.values()], [3, 3, 3, 3, 3]);
});

for (const mutation of ['revoke', 'change', 'deactivate', 'hide'] as const) {
 test(`final fresh recheck refuses ${mutation} between execution and response`, async () => {
  const f = fixture(), connection = await f.resolver.resolve('token');
  const summaries = connection.port.summaries.bind(connection.port);
  connection.port.summaries = async (...args) => { const rows = await summaries(...args); f[mutation](); return rows; };
  await assert.rejects(runOperation(connection, 'list_trips', {}, 'https://synthetic.invalid'),
   mutation === 'revoke' || mutation === 'change' ? /CONNECTION_CHANGED/ : mutation === 'deactivate' ? /MEMBER_REQUIRED/ : /NOT_FOUND/);
  assert.equal(f.counts().lookups, 2);
 });
}

test('each recheck has a new snapshot, including fresh trip facts and membership', async () => {
 const f = fixture(), connection = await f.resolver.resolve('token');
 assert.equal((await executeRead(connection.context, connection.port, { operation: 'list_trips' })).ok, true);
 await connection.recheck(); await connection.recheck();
 assert.equal(f.counts().actors, 3);
 assert.deepEqual([...f.trips.values()], [3, 3, 3, 3, 3]);
 f.hide(); await assert.rejects(connection.recheck(), /NOT_FOUND/);
 assert.equal(f.counts().actors, 4);
 assert.deepEqual([...f.trips.values()], [4, 4, 4, 4, 4]);
});

test('combined broker lookup uses one query, retains predicates and refuses every unsafe role', async () => {
 const f = fixture();
 const safe = { rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, broker: true, app_read: false, other_roles: false, can_insert: false, grants: [f.grant] };
 for (const oauth of [false, true]) {
  for (const flag of [null, 'rolsuper', 'rolbypassrls', 'rolcreaterole', 'rolcreatedb', 'broker', 'app_read', 'other_roles', 'can_insert', 'missing'] as const) {
   let queries = 0;
   const lookup = brokerLookupWithPool({ async end() {}, async query(sql, values) {
    queries++;
    assert.match(sql, /with role_check as/); assert.match(sql, /grant_rows as/);
    for (const predicate of ['t.hash=$1', 't.expires_at>now()', 'g.expires_at>now()', 'g.revoked_at is null', 'c.enabled']) assert.ok(sql.includes(predicate));
    assert.ok(sql.includes(oauth ? "and t.kind='access' and not t.used and g.resource=$2" : "and g.operations=array['list_trips']::text[]"));
    assert.deepEqual(values, oauth ? ['hash', 'resource'] : ['hash']);
    return { rows: flag === 'missing' ? [] : [{ ...safe, ...(flag ? { [flag]: flag !== 'broker' } : {}) }] };
   } }, oauth, 'resource');
   if (flag === null) assert.deepEqual(await lookup.lookup('hash'), f.grant);
   else await assert.rejects(lookup.lookup('hash'), /BROKER_ROLE_REFUSED/);
   assert.equal(queries, 1);
  }
 }
 for (const grants of [[], [f.grant, f.grant]]) {
  const lookup = brokerLookupWithPool({ async end() {}, async query() { return { rows: [{ ...safe, grants }] }; } });
  assert.equal(await lookup.lookup('hash'), null);
 }
});


test('HTTP operations and MCP call/list/initialize each finish with exactly one recheck', async () => {
 const previous = { AI_CONNECT_ENABLED: process.env.AI_CONNECT_ENABLED, AI_CONNECT_ORIGIN: process.env.AI_CONNECT_ORIGIN };
 Object.assign(process.env, { AI_CONNECT_ENABLED: 'true', AI_CONNECT_ORIGIN: 'https://synthetic.invalid' });
 try {
  for (const method of ['operations', 'tools/call', 'tools/list', 'initialize']) {
   const f = fixture(); let rechecks = 0;
   const resolver = { async resolve(token: string) {
    const connection = await f.resolver.resolve(token), fresh = connection.recheck;
    connection.recheck = async () => { rechecks++; await fresh(); };
    return connection;
   } };
   const handler = method === 'operations' ? operationsHandler(resolver) : mcpHandler(resolver);
   const body = method === 'operations' ? { operation: 'list_trips', input: {} } : {
    jsonrpc: '2.0', id: 1, method,
    params: method === 'tools/call' ? { name: 'list_trips', arguments: {} } : method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } } : {},
   };
   const response = await handler(new Request('https://synthetic.invalid/api/mcp', {
    method: 'POST', headers: { authorization: `Bearer ${'a'.repeat(43)}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body),
   }));
   assert.equal(response.status, 200, await response.clone().text());
   assert.equal(rechecks, 1, method);
   assert.equal(f.counts().lookups, 2, method);
   const result = await response.json();
   if (method === 'operations') {
    assert.equal(result.ok, true);
    assert.deepEqual(result.data.items.map((t: { availableOperations: string[] }) => t.availableOperations), Array(5).fill(['list_trips']));
   } else if (method === 'tools/call') assert.equal(JSON.parse(result.result.content[0].text).ok, true);
   else if (method === 'tools/list') assert.deepEqual(result.result.tools.map((t: { name: string }) => t.name), ['list_trips']);
  }
  for (const mcp of [false, true]) {
   const f = fixture();
   const resolver = { async resolve(token: string) {
    const connection = await f.resolver.resolve(token);
    const summaries = connection.port.summaries.bind(connection.port);
    connection.port.summaries = async (...args) => { const rows = await summaries(...args); f.revoke(); return rows; };
    return connection;
   } };
   const handler = mcp ? mcpHandler(resolver) : operationsHandler(resolver);
   const response = await handler(new Request('https://synthetic.invalid/api/mcp', {
    method: 'POST', headers: { authorization: `Bearer ${'a'.repeat(43)}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify(mcp ? { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_trips', arguments: {} } } : { operation: 'list_trips', input: {} }),
   }));
   assert.equal(response.status, mcp ? 200 : 401);
   const body = await response.json();
   const error = mcp ? JSON.parse(body.result.content[0].text).error : body.error;
   assert.deepEqual(error, { code: 'invalid_token', status: 401 });
   assert.equal('data' in body, false);
   if (mcp) assert.equal(body.result.isError, true);
   else assert.equal('result' in body, false);
  }
 } finally {
  for (const [key, value] of Object.entries(previous)) {
   if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
 }
});

test('refused read results still get one final check; grant operation/trip checks precede execution', async () => {
 const f = fixture(), connection = await f.resolver.resolve('token');
 let rechecks = 0;
 connection.recheck = async () => { rechecks++; };
 connection.port.summaries = async () => { throw new Error('READ_REFUSED'); };
 assert.deepEqual(await runOperation(connection, 'list_trips', {}, 'https://synthetic.invalid'), { ok: false, error: { code: 'DATA_UNAVAILABLE', status: 503 } });
 assert.equal(rechecks, 1);
 await assert.rejects(runOperation(connection, 'list_candidates', { tripId: id(999) }, 'https://synthetic.invalid'), /FORBIDDEN/);
 connection.grant.operations!.push('list_candidates');
 await assert.rejects(runOperation(connection, 'list_candidates', { tripId: id(999) }, 'https://synthetic.invalid'), /NOT_FOUND/);
 assert.equal(rechecks, 1);
 assert.equal(f.counts().summaries, 0);
});
test('zero-trip grants can resolve and list an empty set with one final check',async()=>{
 const grant={id:id(1),user_id:id(2),member_id:id(3),trip_ids:[],version:1,operations:['list_trips','create_trip']};
 let lookups=0;
 const client={rpc(name:string){
  if(name==='app_current_membership') return Promise.resolve({data:{id:grant.member_id,status:'active',platformRole:'member',groups:[]},error:null});
  assert.equal(name,'app_trip_summaries');const q={select:()=>q,in:()=>q,order:()=>q,limit:()=>Promise.resolve({data:[],error:null})};return q;
 }} as unknown as SupabaseClient;
 const resolver=connectionResolver({async lookup(){lookups++;return structuredClone(grant);}},{async issue(){return 'synthetic';}},()=>client);
 const c=await resolver.resolve('synthetic');const r=await runOperation(c,'list_trips',{},'https://synthetic.invalid');
 assert.equal(r.ok,true);if(r.ok) assert.deepEqual((r.data as {items:unknown[]}).items,[]);assert.equal(lookups,2);
});
for(const mode of ['trips','created','accessible'] as const) test(`runtime re-derives ${mode} grants without letting a hidden unrelated trip break the request`,async()=>{
 const f=fixture(),g={...f.grant,trip_ids:[id(200),id(999)],grant_mode:mode,excluded_trip_ids:[]};let effectiveCalls=0;
 const c=await f.resolver.resolve('synthetic');
 const base=c.client!;
 const client={rpc(name:string,...args:unknown[]){if(name==='ai_connect_effective_trips'){effectiveCalls++;return Promise.resolve({data:[id(200)],error:null});}if(name==='app_trip_summaries'){const q={select:()=>q,in:()=>q,order:()=>q,limit:()=>Promise.resolve({data:[{id:id(200),name:'合成',start_date:null,end_date:null}],error:null})};return q;}return base.rpc(name,...args as []);}} as unknown as SupabaseClient;
 const resolver=connectionResolver({async lookup(){return structuredClone(g);}},{async issue(){return 'synthetic';}},()=>client);
 const connection=await resolver.resolve('synthetic');assert.deepEqual(connection.grant.trip_ids,[id(200)]);
 const r=await runOperation(connection,'list_trips',{},'https://synthetic.invalid');assert.equal(r.ok,true);assert.equal(effectiveCalls,2);
});
test('verified removal skips only the deleted trip in final authorization, never grant or member revalidation',async()=>{
 const {authorizeTripAction}=await import('../server/authorization.ts');
 const f=fixture(),c=await f.resolver.resolve('synthetic');
 await authorizeTripAction(c.context,f.grant.trip_ids[0],'read_summary');
 f.hide();
 await c.recheck({removedTripId:f.grant.trip_ids[0]});
 f.revoke();await assert.rejects(c.recheck({removedTripId:f.grant.trip_ids[0]}),/CONNECTION_CHANGED/);
});
