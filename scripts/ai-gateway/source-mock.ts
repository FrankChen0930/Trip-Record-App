import { randomBytes } from 'node:crypto';
import { mockFixture } from '../ai-ops/mock.ts';
import { executeRead } from '../../lib/ai-ops/service.ts';
/** Shared mutable test repository; only trusted runner holds fixture controls. */
export function mockSource() {
 const f = mockFixture(), code = randomBytes(3).toString('hex');
 f.repository.trips[0].trip.name = `合成韓國行 ${code}`;
 f.port.itemsData.find(r => r.plan_id === f.draft.id)!.day = 3;
 const port = Object.assign(f.port, {
  async drafts(tripId: string, after: string | null, count: number) {
   const active = await f.port.activePlan();
   return structuredClone(f.port.plansData.filter(r => r.trip_id === tripId && r.id !== active && (!after || r.id > after)).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,count));
  },
 });
 return {
  mode: 'mock', code, tripId: f.tripId, fixture: { ...f, port },
  // channel is the trusted internal fixture adapter, never copied from transport JSON.
  read: (input: unknown) => executeRead(f.context('member'), port, input),
  rename: async () => { f.repository.trips[0].trip.name = `合成韓國行 ${code} 已改名`; },
  removeAccess: async () => { f.repository.trips[0].participants = f.repository.trips[0].participants.filter(p => p.memberId !== f.context('member').memberId); },
  close: async () => {},
 };
}
