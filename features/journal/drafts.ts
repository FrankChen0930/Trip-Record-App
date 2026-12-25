import { captureSessionOperation, onSessionReset, type SessionOperation } from '../auth/sessionBoundary';

export type JournalDraft = Readonly<{ content: string }>;
// Deliberately memory-only: survives client navigation, never persists private
// text across reloads/logouts. Generation also prevents A→B→A resurrection.
const drafts = new Map<string, JournalDraft>();
onSessionReset(() => drafts.clear());
const key = (operation: SessionOperation, tripId: string, day: number) =>
  JSON.stringify([operation.generation, operation.userId, tripId, day]);

export function getJournalDraft(tripId: string, day: number, operation = captureSessionOperation()) {
  operation.assert();
  return drafts.get(key(operation, tripId, day));
}
export function setJournalDraft(tripId: string, day: number, content: string, operation = captureSessionOperation()) {
  operation.assert();
  const draft = { content };
  drafts.set(key(operation, tripId, day), draft);
  return draft;
}
export function clearJournalDraft(tripId: string, day: number, expected: JournalDraft | undefined, operation = captureSessionOperation()) {
  operation.assert();
  const id = key(operation, tripId, day);
  // Object identity protects newer edits, including an edit back to identical text.
  if (expected && drafts.get(id) === expected) drafts.delete(id);
}
