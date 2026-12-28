import test from 'node:test';
import assert from 'node:assert/strict';
import { memoRepository } from './memoRepository.ts';
import { mockFixture } from '../../scripts/ai-ops/mock.ts';

test('memo shares in-flight promises by identity; nulls and failures stay cached, resources stay live', async () => {
 const f = mockFixture(), ctx = f.context('organizer');
 let actors = 0, trips = 0, resources = 0;
 const memo = memoRepository({
  actor: async (u, m) => { actors++; return f.repository.actor(u, m); },
  trip: async () => { trips++; throw new Error('AUTHORIZATION_UNAVAILABLE'); },
  resource: async () => { resources++; return null; },
 });
 const first = memo.actor(ctx.userId, ctx.memberId);
 assert.equal(first, memo.actor(ctx.userId, ctx.memberId));
 const actor = await first; assert.ok(actor);
 assert.equal(await memo.actor('other', ctx.memberId), null);
 assert.equal(await memo.actor('other', ctx.memberId), null);
 assert.equal(actors, 2);
 const trip = memo.trip(actor, f.tripId);
 assert.equal(trip, memo.trip(actor, f.tripId));
 await assert.rejects(trip, /AUTHORIZATION_UNAVAILABLE/);
 await assert.rejects(memo.trip(actor, f.tripId), /AUTHORIZATION_UNAVAILABLE/);
 assert.equal(trips, 1);
 await assert.rejects(memo.trip(structuredClone(actor), f.tripId));
 assert.equal(trips, 2);
 await memo.resource(actor, 'photo', 'id'); await memo.resource(actor, 'photo', 'id');
 assert.equal(resources, 2);
});
