/** Coordinator's local child: fixed p only; transient session input never logged. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { entry, sql } from '../local/common.mjs';
import { perfTarget } from '../local/perf-sql.mjs';
import { dataSnapshot } from './real-fixture.mjs';
import { conditionReply } from './p4b-browser-fixture.mjs';
import { failureFields } from '../local/perf-results.mjs';
import { readDigests } from './p4a2-plan.mjs';

async function importThree(s, f, batch) {
  const { adaptCandidateReply } = await import('../../lib/import/ai-candidates.ts');
  const { importRpc } = await import('../../lib/import/supabase.ts');
  const { serviceFor } = await import('./bench-real.mjs');
  const ctx = serviceFor(s, f.owner, f.trip);
  const request = adaptCandidateReply(conditionReply(batch), f.trip, { requestId: randomUUID(), pastedOn: '2026-12-28' });
  const before = dataSnapshot(s, f.trip);
  const { preview } = await ctx.service.previewWithHistory(ctx.who, JSON.stringify(request));
  assert.deepEqual(dataSnapshot(s, f.trip), before);
  assert.equal(preview.items.length, 3); assert.equal(preview.confirmableRefs.length, 3);
  await importRpc(ctx.client, 'app_import_prepare', { p_trip: f.trip, p_preview: preview });
  const receipt = await ctx.service.apply(ctx.who, preview, preview.confirmableRefs, preview.hash);
  const after = dataSnapshot(s, f.trip), old = new Set(before.candidates.map(c => c.id));
  assert.equal(receipt.createdIds.length, 3);
  assert.equal(after.candidates.length, before.candidates.length + 3);
  assert.deepEqual(after.candidates.filter(c => old.has(c.id)), before.candidates);
  assert.deepEqual(after.candidates.filter(c => !old.has(c.id)).map(c => c.id).sort(), [...receipt.createdIds].sort());
  for (const key of ['votes', 'memos', 'plans', 'itinerary']) assert.deepEqual(after[key], before[key]);
}
entry({ url: import.meta.url, run: async () => {
  const input = readFileSync(0, 'utf8');
  assert.ok(input.length < 32768);
  const { trip, batch, actor } = JSON.parse(input);
  assert.match(trip, /^[0-9a-f-]{36}$/); assert.match(actor.member, /^[0-9a-f-]{36}$/);
  assert.ok(typeof actor.session.access_token === 'string' && actor.session.access_token.length > 0);
  conditionReply(batch); // Validate the fixed 0..4 batch range before any SQL.
  const s = perfTarget();
  const guard = () => assert.equal(sql(s.DB_URL, "select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure;", { readonly: true }).trim(), readDigests.B);
  try {
    guard();
    try { await importThree(s, { trip, owner: actor }, batch); }
    finally { guard(); }
    console.log(JSON.stringify({ ok: true }));
  } catch (error) { console.log(JSON.stringify({ ok: false, ...failureFields(error) })); }
} });
