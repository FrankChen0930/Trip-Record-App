export interface TicketStatusInput {
  itinerary_id: string;
  member_name: string;
  ticket_link: string | null;
  is_ready: boolean;
}
type Result = { data: { id: string }[] | null; error: { code?: string; message: string } | null };
export interface TicketStatusStore {
  list: () => PromiseLike<Result>;
  update: (ids: string[]) => PromiseLike<Result>;
  insert: () => PromiseLike<Result>;
}
// Legacy schema has no pair UNIQUE. Update every matching ID, without merging/deleting rows.
// Concurrent first inserts can still duplicate until owner applies hotfix 00600.
export async function saveTicketStatus(store: TicketStatusStore): Promise<Result> {
  const existing = await store.list();
  if (existing.error) return existing;
  if (existing.data?.length) return store.update(existing.data.map(row => row.id).sort());
  const inserted = await store.insert();
  if (inserted.error?.code !== '23505') return inserted;
  // Once the index exists, a competing first insert can win; retry as an update.
  const winner = await store.list();
  if (winner.error) return winner;
  return winner.data?.length ? store.update(winner.data.map(row => row.id).sort()) : inserted;
}
