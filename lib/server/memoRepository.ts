import type { Actor, Repository, TripFacts } from './repository.ts';

/** One authorization snapshot for one resolved connection (or one fresh recheck).
 * Cache promises, including nulls/rejections, so concurrent policy checks share reads.
 * Never retain this wrapper across requests; resources always pass through live.
 */
export function memoRepository(source: Repository): Repository {
 const actors = new Map<string, Promise<Actor | null>>();
 const trips = new WeakMap<Actor, Map<string, Promise<TripFacts | null>>>();
 return {
  actor(userId, memberId) {
   const key = JSON.stringify([userId, memberId]);
   if (!actors.has(key)) actors.set(key, source.actor(userId, memberId));
   return actors.get(key)!;
  },
  trip(actor, tripId) {
   let byTrip = trips.get(actor);
   if (!byTrip) { byTrip = new Map(); trips.set(actor, byTrip); }
   if (!byTrip.has(tripId)) byTrip.set(tripId, source.trip(actor, tripId));
   return byTrip.get(tripId)!;
  },
  resource: (actor, kind, id) => source.resource(actor, kind, id),
 };
}
