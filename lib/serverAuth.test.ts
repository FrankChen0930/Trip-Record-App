import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requireMember, requireTrip, authErrorResponse } from './serverAuth.ts';

function fake({ verified = true, members = [{ id: 'member-a', role: 'member' }], trip = { id: 'trip-a', group_id: 'group-a' }, group = true, dbError = false } = {}) {
  const calls: unknown[] = [];
  const client = {
    auth: { getUser: async (token: string) => { calls.push(token); return { data: { user: verified ? { id: 'auth-a' } : null }, error: null }; } },
    from: (table: string) => {
      const result = { data: table === 'trip_members' ? members : table === 'trips' ? trip : group ? [{ id: 'link' }] : [], error: dbError ? { message: 'private detail' } : null };
      const q = { select: (cols: string) => { calls.push([table,cols]); return q; }, eq: (col: string, val: string) => { calls.push([col,val]); return q; }, limit: async () => result, maybeSingle: async () => result };
      return q;
    },
  };
  return { client, calls };
}
const request = (header?: string) => new Request('http://localhost/api/places/search', { headers: header ? { authorization: header } : {} });
test('missing/malformed tokens fail before constructing client', async () => {
  for (const token of [undefined,'Basic foo','Bearer ','Bearer one two']) await assert.rejects(requireMember(request(token), () => { throw new Error('must not construct'); }), { message: 'AUTH_REQUIRED', status: 401 });
});
test('getUser verifies supplied token; only exactly one bound member authorizes', async () => {
  const {client,calls}=fake();
  const auth=await requireMember(request('Bearer synthetic'), () => client as never);
  assert.equal(auth.memberId,'member-a'); assert.equal(auth.admin,false);
  assert.equal(calls[0],'synthetic'); assert.ok(calls.some(c=>JSON.stringify(c)===JSON.stringify(['user_id','auth-a'])));
  for(const opts of [{verified:false},{members:[]},{members:[{id:'a',role:'admin'},{id:'b',role:'member'}]},{dbError:true}]) {
    const {client}=fake(opts);
    await assert.rejects(requireMember(request('Bearer invalid'),()=>client as never), {message: opts.verified===false ? 'INVALID_SESSION' : opts.dbError ? 'AUTHORIZATION_UNAVAILABLE' : 'MEMBER_REQUIRED'});
  }
});
test('trip authorization works before/after RLS: group membership, null, missing, admin', async()=>{
  for(const opts of [{group:false},{trip:null},{trip:{id:'trip-a',group_id:null}}]) {
    const {client}=fake(opts as never);
    await assert.rejects(requireTrip({client:client as never,memberId:'member-a',admin:false},'trip-a'),{message:'TRIP_FORBIDDEN'});
  }
  const {client}=fake();
  await requireTrip({client:client as never,memberId:'member-a',admin:false},'trip-a');
  await requireTrip({client:fake({trip:{id:'trip-a',group_id:null}} as never).client as never,memberId:'admin',admin:true},'trip-a');
});
test('responses have reason codes and never expose SDK/env errors',async()=>{
  const response=authErrorResponse(new Error('secret.example.test credential'));
  assert.equal(response.status,500);assert.deepEqual(await response.json(),{error:'REQUEST_FAILED'});
});
