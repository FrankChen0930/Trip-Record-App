import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveTicketStatus, type TicketStatusStore } from './ticketStatus.ts';
const ok = (ids: string[]) => ({ data: ids.map(id => ({ id })), error: null });
for (const ids of [[],['demo-a'],['demo-b','demo-a']]) {
  test(`ticket legacy schema handles ${ids.length} matches without conflict target`,async()=>{
    const writes: unknown[]=[];
    const store: TicketStatusStore={list:async()=>ok(ids),insert:async()=>{writes.push('insert');return ok(['demo-new']);},update:async ids=>{writes.push(ids);return ok(ids);}};
    assert.equal((await saveTicketStatus(store)).error,null);
    assert.deepEqual(writes,ids.length ? [[...ids].sort()] : ['insert']);
  });
}
test('ticket index conflict retries the winning row, and read/write errors are preserved',async()=>{
  let reads=0;
  const conflict={data:null,error:{code:'23505',message:'demo unique conflict'}};
  const store: TicketStatusStore={list:async()=>ok(reads++?['demo-winner']:[]),insert:async()=>conflict,update:async ids=>ok(ids)};
  assert.deepEqual(await saveTicketStatus(store),ok(['demo-winner']));
  const denied={data:null,error:{code:'42501',message:'demo denied'}};
  assert.deepEqual(await saveTicketStatus({...store,list:async()=>denied}),denied);
  assert.deepEqual(await saveTicketStatus({...store,list:async()=>ok([]),insert:async()=>denied}),denied);
  assert.deepEqual(await saveTicketStatus({...store,list:async()=>ok(['demo-a']),update:async()=>denied}),denied);
});
