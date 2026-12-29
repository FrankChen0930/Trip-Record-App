import type { History, Kind, SharedItem } from './model.ts';
/** Source identity is scoped by trip and kind. Display names are never identifiers. */
export function bookingSharedItem(items: SharedItem[], tripId: string, kind: Kind, sourceId: string) {
 return items.find(item=>item.trip_id===tripId && item.kind===kind && item.source_id===sourceId);
}
export function historyGroups(history: History[]) {
 const groups=new Map<string,History[]>();
 for(const event of history){
  // A server transaction gives its changes the same confirmation timestamp.
  // Retain every change and its own CAS/undo identity inside the operation row.
  const key=`${event.actor}:${event.origin}:${event.confirmed_at}`;
  const group=groups.get(key)??[];
  if(!group.some(existing=>existing.id===event.id))group.push(event);
  groups.set(key,group);
 }
 return [...groups.values()];
}
