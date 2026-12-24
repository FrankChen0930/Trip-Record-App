/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { commitImportReceipt, validateImport, parseImport, planMerge, isBlank, planImport, idempotencyKey, makePreview, planUndo, applyUndoPlan, resolveTarget, canonical, importLimits } from './import-contract.ts';
import type { ImportRequest, ImportPermission, MatchPlace, UndoRow } from './import-contract.ts';
const valid = JSON.parse(readFileSync(new URL('./fixtures/import/valid-korea.json', import.meta.url), 'utf8')) as ImportRequest;
const permission: ImportPermission = { actorMemberId: '甲', canWrite: true, allowedTargets: [valid.target], scopes: [{ target: valid.target, listIds: ['list-2'], planIds: [], memberIds: [] }], canFillSharedPlaces: true, allowPersonalPreferences: false };
const options = { now: '2026-12-24T00:00:00Z', version: 'v1' };
const clone = () => structuredClone(valid);
const existing: MatchPlace = { id: 'place-demo', mapIds: { naver: 'demo-branch-01' }, fields: { address: { value: null }, estimated_cost: { value: 0 }, reservation_required: { value: false }, name_zh: { value: '範例咖啡廳' }, hours: { value: '10–18' } } };
test('C02 v1 valid fixture and invalid synthetic fixture; actor cannot be supplied', () => {
  assert.equal(validateImport(valid).ok, true);
  const invalid = parseImport(readFileSync(new URL('./fixtures/import/invalid-sensitive.json', import.meta.url), 'utf8'));
  assert.equal(invalid.ok, false);
  if (!invalid.ok) for (const reason of ['sensitive_field_refused', 'coordinate_out_of_range', 'invalid_timezone', 'https_url_required']) assert.ok(invalid.issues.some(i => i.reason === reason));
  assert.equal(parseImport('{').ok, false);
});
test('C02 strict unknown fields, row limits, byte limits and non-JSON values', () => {
  assert.equal(validateImport({ ...valid, surprise: true }).ok, false);
  const duplicate = clone(); duplicate.items.push(duplicate.items[0]);
  assert.equal(validateImport(duplicate).ok, false);
  assert.equal(validateImport({ ...valid, items: [] }).ok, false);
  assert.equal(validateImport({ ...valid, items: Array.from({ length: importLimits.rows + 1 }, () => valid.items[0]) }).ok, false);
  assert.equal(parseImport(' '.repeat(importLimits.bytes + 1)).ok, false);
  assert.equal(validateImport({ ...valid, extra: undefined }).ok, false);
  const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic;
  assert.equal(validateImport(cyclic).ok, false);
});
test('C02 validates real dates, IANA timezone, ISO subset, coordinates, typed arrays and HTTPS', () => {
  for (const field of [{ lat: -91 }, { lng: 181 }, { website: 'https://user:demo@example.org' }, { estimated_cost: { amount_minor: '1.5', currency: 'KRW' } }, { estimated_cost: { amount_minor: '1', currency: 'ZZZ' } }, { timezone: 'Bad/Zone' }, { participants: ['甲'] }, { category: 'made_up' }]) {
    const req = clone(); Object.assign(req.items[0].payload, field);
    assert.equal(validateImport(req).ok, false, JSON.stringify(field));
  }
  const itinerary = clone(); itinerary.items = [{ client_ref: 'i', kind: 'itinerary', payload: { date: '2027-02-29' }, sources: [], depends_on: [] }];
  assert.equal(validateImport(itinerary).ok, false);
  itinerary.items[0].payload.date = '2027-01-15';
  assert.equal(validateImport(itinerary).ok, true); // Date-only, no invented time or transport.
  itinerary.items[0].payload.start = { date: '2027-01-15', time: '25:00', timezone: 'Asia/Seoul' };
  assert.equal(validateImport(itinerary).ok, false);
});
test('C02 ambiguous targets refused; no authorized target means no planning', () => {
  assert.throws(() => resolveTarget([valid.target, { type: 'trip', id: 'another' }]));
  assert.throws(() => resolveTarget([]));
  assert.deepEqual(resolveTarget([valid.target]), valid.target);
  assert.throws(() => planImport(valid, { ...permission, allowedTargets: [] }, options), /Permission/);
});
test('C02 low impact candidate direct; itinerary requires bound preview and confirmation', () => {
  assert.equal(planImport(valid, permission, options).operations.length, 1);
  const req = clone(); req.items = [{ client_ref: 'schedule', kind: 'itinerary', payload: { date: '2027-01-15' }, sources: [], depends_on: [] }];
  const blocked = planImport(req, permission, options);
  assert.equal(blocked.operations.length, 0); assert.equal(blocked.response.totals.pending_review, 1);
  const preview = { ...makePreview(req, permission, 'v1'), confirmed: true };
  assert.equal(planImport(req, permission, { ...options, preview }).operations.length, 1);
  assert.throws(() => planImport(req, permission, { ...options, version: 'v2', preview }), /invalidated/);
  assert.throws(() => planImport(req, { ...permission, actorMemberId: '乙' }, { ...options, preview }), /invalidated/);
});
test('C02 formal categories all require preview, personal preference scope separate', () => {
  for (const kind of ['trip', 'flight', 'lodging', 'transport', 'reservation', 'budget', 'settings', 'estimate'] as const) {
    const req = clone(); req.items = [{ client_ref: kind, kind, payload: kind === 'flight' ? { departure: { date: '2027-01-15', time: '08:00', timezone: 'Asia/Taipei' }, arrival: { date: '2027-01-15', time: '11:30', timezone: 'Asia/Seoul' } } : {}, sources: [], depends_on: [] }];
    assert.equal(planImport(req, permission, options).response.totals.pending_review, 1, kind);
  }
  const req = clone(); req.items = [{ client_ref: 'pref', kind: 'preferences', payload: { pace: 'slow' }, sources: [], depends_on: [] }];
  assert.equal(planImport(req, permission, options).response.totals.rejected, 1);
});
test('C03 only confident same map platform ID or official branch ID auto merges', () => {
  const matched = planMerge({ map_ids: { naver: 'demo-branch-01' }, address: '範例路1號' }, [existing]);
  assert.equal(matched.result, 'filled'); assert.deepEqual(matched.fills, { address: '範例路1號' });
  assert.equal(planMerge({ map_ids: { google: 'demo-branch-01' }, name_zh: '範例咖啡廳' }, [{ ...existing, name: '範例咖啡廳' }]).result, 'pending_review');
  assert.equal(planMerge({ official_branch_id: 'official-1', address: '範例路1號' }, [{ ...existing, officialBranchId: 'official-1' }]).result, 'filled');
  assert.equal(planMerge({ map_ids: { naver: 'demo-branch-01' } }, [existing, { ...existing, id: 'duplicate' }]).result, 'pending_review');
  assert.equal(planMerge({ name_zh: '範例咖啡廳' }, [{ ...existing, name: '範例咖啡廳' }]).conflicts[0], 'possible_duplicate_only');
  assert.equal(planMerge({ address: '範例路' }, [{ ...existing, address: '範例路1號' }]).result, 'pending_review');
});
test('C03 zero false cleared N/A locked are never blank; conflict plans have no fills', () => {
  for (const cell of [{ value: 0 }, { value: false }, { value: '' as const, state: 'cleared' as const }, { value: null, state: 'not_applicable' as const }, { value: 'N/A' }, { value: null, locked: true }]) assert.equal(isBlank(cell), false);
  assert.equal(isBlank({ value: null }), true); assert.equal(isBlank({ value: '' }), true); assert.equal(isBlank(), true);
  const plan = planMerge({ map_ids: { naver: 'demo-branch-01' }, address: '範例路', estimated_cost: 6000, reservation_required: true, hours: '11–19' }, [existing]);
  assert.equal(plan.result, 'pending_review'); assert.deepEqual(plan.fills, {}); assert.equal(plan.conflicts.length, 3);
  for (const key of ['rating', 'review', 'vote', 'private_note']) assert.ok(planMerge({ map_ids: { naver: 'demo-branch-01' }, [key]: 'demo' }, [existing]).conflicts.includes(`protected:${key}`));
});
test('C03 no permission to fill shared place cannot be bypassed via a scoped candidate', () => {
  const req = clone(); req.items[0].payload = { map_ids: { naver: 'demo-branch-01' }, name_zh: '範例咖啡廳', address: '範例路1號' };
  assert.equal(planImport(req, { ...permission, canFillSharedPlaces: false }, { ...options, places: [existing] }).operations.length, 0);
  req.items[0].sources[0].visibility = 'personal';
  assert.equal(planImport(req, permission, { ...options, places: [existing] }).operations.length, 0);
});
test('C03 matched place can still be linked in another list without altering shared fields', () => {
  const req = clone(); req.items[0].payload = { map_ids: { naver: 'demo-branch-01' }, name_zh: '範例咖啡廳', list_ids: ['list-2'] };
  const plan = planImport(req, { ...permission, canFillSharedPlaces: false }, { ...options, places: [existing] });
  assert.equal(plan.operations[0].action, 'link'); assert.equal(plan.response.totals.added, 1);
  assert.equal(plan.operations[0].targetId, existing.id);
});
test('C04 same actor target request content replay returns prior, content change conflicts', () => {
  const first = planImport(valid, permission, options);
  const replay = planImport(clone(), permission, { ...options, prior: [commitImportReceipt(first, first.response.items)] });
  assert.equal(replay.response.status, 'replayed'); assert.equal(replay.response.batch_id, first.response.batch_id); assert.equal(replay.operations.length, 0);
  const changed = clone(); changed.items[0].payload.city = 'Busan';
  assert.throws(() => planImport(changed, permission, { ...options, prior: [commitImportReceipt(first, first.response.items)] }), /content conflict/);
  assert.notEqual(idempotencyKey('甲', valid), idempotencyKey('乙', valid));
  assert.equal(canonical({ b: 1, a: false }), canonical({ a: false, b: 1 }));
});
test('C04 revoked permissions checked before historical result returned', () => {
  const prior = planImport(valid, permission, options).receipt;
  assert.throws(() => planImport(valid, { ...permission, canWrite: false }, { ...options, prior: [prior] }), /Permission/);
});
test('C04 preview content or actor changed requires recalculation', () => {
  const req = clone(); req.mode = 'preview';
  const preview = { ...makePreview(req, permission, 'v1'), confirmed: true };
  const changed = clone(); changed.mode = 'preview'; changed.items[0].intent = 'must';
  assert.throws(() => planImport(changed, permission, { ...options, preview }), /invalidated/);
  assert.equal(planImport(req, permission, options).operations.length, 0);
  assert.equal(planImport(req, permission, { ...options, preview }).operations.length, 1);
});
test('C04 unknown cyclic and missing explicit dependencies rejected', () => {
  for (const dependencies of [['unknown'], ['cafe-01']]) {
    const req = clone(); req.items[0].depends_on = dependencies;
    assert.equal(validateImport(req).ok, false);
  }
  const req = clone(); req.items[0].payload.place_ref = 'some-place';
  assert.equal(validateImport(req).ok, false);
});
test('C04 dependency failure prevents partial relationship, unrelated safe row may continue', () => {
  const req = clone(); req.mode = 'mixed'; req.items.push({ client_ref: 'dependent', kind: 'note', payload: { title: '範例筆記', place_ref: 'cafe-01' }, depends_on: ['cafe-01'], sources: [] }, { client_ref: 'independent', kind: 'checklist', payload: { title: '範例待辦' }, depends_on: [], sources: [] });
  const plan = planImport(req, permission, { ...options, failedRefs: ['dependent'] });
  assert.deepEqual(plan.operations.map(o => o.clientRef), ['independent']);
  assert.equal(plan.response.totals.failed, 2);
  assert.equal(planImport(req, { ...permission, atomicBatch: true }, { ...options, failedRefs: ['dependent'] }).operations.length, 0);
});
test('C04 dependency component awaiting formal confirmation holds its low impact row', () => {
  const req = clone(); req.mode = 'mixed'; req.items.push({ client_ref: 'schedule', kind: 'itinerary', payload: { date: '2027-01-15', place_ref: 'cafe-01' }, depends_on: ['cafe-01'], sources: [] });
  const plan = planImport(req, permission, options);
  assert.equal(plan.operations.length, 0); assert.equal(plan.response.totals.pending_review, 2);
});
test('C06 fifty rows protect three scheduled and two noted, undo forty-five, repeat no-op', () => {
  const rows: UndoRow[] = Array.from({ length: 50 }, (_, i) => ({ id: `demo-${i}`, batchId: 'batch-demo', scheduled: i < 3, hasNotes: i >= 3 && i < 5, referenced: false, hasPayment: false, changedByOthers: false, undone: false }));
  const preview = planUndo(rows, 'batch-demo', true);
  assert.equal(preview.undoableIds.length, 45); assert.equal(preview.protectedRows.length, 5);
  const after = applyUndoPlan(rows, preview, true);
  const repeat = planUndo(after, 'batch-demo', true);
  assert.equal(repeat.undoableIds.length, 0); assert.equal(repeat.noopIds.length, 45);
  assert.deepEqual(applyUndoPlan(after, repeat, true), after);
  assert.equal(rows.filter(r => r.undone).length, 0);
});
test('C06 undo field compares current to written, protects payment and changed values', () => {
  const base: UndoRow = { id: 'a', batchId: 'b', scheduled: false, hasNotes: false, referenced: false, hasPayment: false, changedByOthers: false, undone: false, fields: [{ field: 'address', before: null, written: '範例路', current: '範例路' }] };
  assert.deepEqual(planUndo([base], 'b', true).fieldRestores, [{ id: 'a', field: 'address', value: null }]);
  const changed = { ...base, fields: [{ field: 'address', before: null, written: '範例路', current: '其他範例路' }] };
  assert.equal(planUndo([changed], 'b', true).undoableIds.length, 0);
  assert.equal(planUndo([{ ...base, hasPayment: true }], 'b', true).undoableIds.length, 0);
  assert.throws(() => applyUndoPlan([changed], planUndo([base], 'b', true), true), /invalidated/);
  assert.throws(() => planUndo([base], 'b', false));
});
test('C09 exactly one result per row, totals equal input; preview differs from applied count', () => {
  for (const mode of ['direct', 'preview', 'mixed'] as const) {
    const req = clone(); req.mode = mode;
    const result = planImport(req, permission, options).response;
    assert.equal(Object.values(result.totals).reduce((a, b) => a + b, 0), req.items.length);
    assert.equal(result.items.length, req.items.length);
    assert.equal(result.applied_count, 0);
    assert.equal(result.phase, mode === 'preview' ? 'preview' : 'apply');
  }
});
test('C02 sensitive payload row refused with per-row total; unrelated candidate proceeds', () => {
  const req = clone(); req.items.push({ client_ref: 'sensitive', kind: 'note', payload: { title: '範例', booking_code: 'DEMO' }, sources: [], depends_on: [] });
  const result = planImport(req, permission, options);
  assert.equal(result.response.totals.rejected, 1); assert.equal(result.response.totals.added, 1);
  assert.equal(result.operations.length, 1); assert.equal(result.response.input_count, 2);
});
test('C06 same undo plan repeated is a no-op and apply rechecks permission', () => {
  const row: UndoRow = { id: 'demo', batchId: 'b', scheduled: false, hasNotes: false, referenced: false, hasPayment: false, changedByOthers: false, undone: false };
  const plan = planUndo([row], 'b', true);
  const after = applyUndoPlan([row], plan, true);
  assert.deepEqual(applyUndoPlan(after, plan, true), after);
  assert.throws(() => applyUndoPlan([row], plan, false), /Permission/);
});
test('C04 replay rechecks narrowed shared field permissions', () => {
  const req = clone(); req.items[0].payload = { name_zh: '範例咖啡廳', map_ids: { naver: 'demo-branch-01' }, address: '範例路' };
  const first = planImport(req, permission, { ...options, places: [existing] });
  assert.equal(first.response.totals.filled, 1);
  assert.throws(() => planImport(req, { ...permission, canFillSharedPlaces: false }, { ...options, prior: [commitImportReceipt(first, first.response.items)] }), /revoked/);
});
test('C09 all six exclusive result variants are represented and summed', () => {
  const req = clone();
  req.items = [
    { client_ref: 'added', kind: 'note', payload: { title: '範例筆記' }, sources: [], depends_on: [] },
    { client_ref: 'filled', kind: 'place', payload: { name_zh: '範例咖啡廳', map_ids: { naver: 'demo-branch-01' }, address: '範例路' }, sources: [], depends_on: [] },
    { client_ref: 'skipped', kind: 'place', payload: { name_zh: '範例咖啡廳', map_ids: { naver: 'demo-branch-01' } }, sources: [], depends_on: [] },
    { client_ref: 'pending', kind: 'settings', payload: {}, sources: [], depends_on: [] },
    { client_ref: 'rejected', kind: 'preferences', payload: {}, sources: [], depends_on: [] },
    { client_ref: 'failed', kind: 'note', payload: { title: '範例失敗' }, sources: [], depends_on: [] },
  ];
  const result = planImport(req, permission, { ...options, places: [existing], failedRefs: ['failed'] }).response;
  assert.deepEqual(Object.values(result.totals), [1, 1, 1, 1, 1, 1]);
  assert.equal(result.items.length, 6);
});
test('C02 flight local endpoints validate time and ordering without inventing timestamps', () => {
  const req = clone(); req.items = [{ client_ref: 'f', kind: 'flight', payload: { departure: { date: '2027-01-15', time: '08:00', timezone: 'Asia/Taipei' }, arrival: { date: '2027-01-15', time: '11:30', timezone: 'Asia/Seoul' } }, sources: [], depends_on: [] }];
  assert.equal(validateImport(req).ok, true);
  req.items[0].payload.arrival = { date: '2027-01-15', time: '07:00', timezone: 'Asia/Seoul' };
  assert.equal(validateImport(req).ok, false);
  req.items[0].payload.arrival = { date: '2027-01-15', timezone: 'Asia/Seoul' };
  assert.equal(validateImport(req).ok, false);
});
test('C04 preview retains proposed operations, binds expected old values and detects concurrent fill', () => {
  const req = clone(); req.mode = 'preview'; req.items[0].payload = { name_zh: '範例咖啡廳', map_ids: { naver: 'demo-branch-01' }, address: '範例地址' };
  const planned = planImport(req, permission, { ...options, places: [existing] });
  assert.equal(planned.operations.length, 0); assert.equal(planned.previewOperations.length, 1);
  assert.deepEqual(planned.previewOperations[0].payload.address, '範例地址');
  const preview = { ...makePreview(req, permission, 'v1', [existing]), confirmed: true };
  assert.equal(preview.expectedPlaces[0].fields.address.value, null);
  assert.equal(planImport(req, permission, { ...options, places: [existing], preview }).operations.length, 1);
  const changed = { ...existing, fields: { ...existing.fields, address: { value: '其他地址' } } };
  assert.throws(() => planImport(req, permission, { ...options, places: [changed], preview }), /invalidated/);
});

test('R2-H3 every list and nested plan/member target must belong to the authorized scope', () => {
  const req = clone(); req.items[0].kind = 'favorite'; req.items[0].payload.list_ids = ['other-groups-private-list'];
  const result = planImport(req, permission, options);
  assert.equal(result.response.items[0].result, 'rejected');
  assert.ok(result.response.items[0].conflict_reasons.includes('unauthorized_nested_target:list_ids:other-groups-private-list'));
  assert.equal(result.operations.length, 0);
  for (const payload of [{ date: '2027-01-15', plan_id: 'foreign-plan' }, { date: '2027-01-15', participants: ['foreign-member'] }]) {
    req.items[0] = { ...req.items[0], kind: 'itinerary', payload };
    assert.equal(planImport(req, permission, options).response.items[0].result, 'rejected');
  }
});
test('R2-M1 preview receipt does not block confirmed apply', () => {
  const req = clone(); req.mode = 'preview';
  const first = planImport(req, permission, options);
  const preview = { ...makePreview(req, permission, options.version), confirmed: true };
  const applied = planImport(req, permission, { ...options, preview, prior: [first.receipt] });
  assert.equal(applied.operations.length, 1);
  assert.equal(applied.response.status, 'planned');
});
test('R2-M1 committed partial receipt retries only retryable failed items and preserves successes', () => {
  const req = clone(); req.items.push({ client_ref: 'retry', kind: 'note', payload: { title: 'Demo' }, sources: [], depends_on: [] });
  const first = planImport(req, permission, { ...options, failedRefs: ['retry'] });
  const receipt = commitImportReceipt(first, first.response.items);
  const retried = planImport(req, permission, { ...options, prior: [receipt] });
  assert.deepEqual(retried.operations.map(o => o.clientRef), ['retry']);
  assert.deepEqual(retried.response.items[0], first.response.items[0]);
  const final = commitImportReceipt(retried, retried.response.items);
  assert.equal(final.response.applied_count, 2);
  assert.equal(planImport(req, permission, { ...options, prior: [final] }).operations.length, 0);
  const changed = structuredClone(req); changed.items[1].payload.title = 'Changed';
  assert.throws(() => planImport(changed, permission, { ...options, prior: [receipt] }), /content conflict/);
});

test('R2-H3 preview binds resolved lists and replay rechecks current nested authorization', () => {
  const req = clone(); req.items[0].payload.list_ids = ['list-2'];
  const preview = { ...makePreview(req, permission, options.version), confirmed: true };
  assert.deepEqual(preview.resolvedTargets, [{ clientRef: req.items[0].client_ref, field: 'list_ids', id: 'list-2', scope: req.target }]);
  const narrowed = { ...permission, scopes: [] };
  assert.throws(() => planImport(req, narrowed, { ...options, preview }), /invalidated/);
  const first = planImport(req, permission, options);
  const receipt = commitImportReceipt(first, first.response.items);
  assert.equal(planImport(req, narrowed, { ...options, prior: [receipt] }).response.items[0].result, 'rejected');
  const elsewhere = { ...permission, scopes: [{ ...permission.scopes[0], target: { type: 'trip' as const, id: 'other' } }] };
  assert.equal(planImport(req, elsewhere, options).operations.length, 0);
});
test('R2-M1 actual writer failures retry without duplicating committed successes or terminal failures', () => {
  const req = clone(); req.items.push({ client_ref: 'writer-fail', kind: 'note', payload: { title: 'Demo' }, sources: [], depends_on: [] });
  const planned = planImport(req, permission, options);
  const outcomes = structuredClone(planned.response.items);
  outcomes[0].target_id = 'persisted-first';
  outcomes[1] = { ...outcomes[1], result: 'failed', retryable: true, undo_eligible: false, conflict_reasons: ['writer_failed'] };
  const committed = commitImportReceipt(planned, outcomes);
  assert.equal(committed.response.applied_count, 1);
  const retry = planImport(req, permission, { ...options, prior: [committed] });
  assert.deepEqual(retry.operations.map(o => o.clientRef), ['writer-fail']);
  assert.equal(retry.response.items[0].target_id, 'persisted-first');
  const final = commitImportReceipt(retry, retry.response.items);
  const replay = planImport(req, permission, { ...options, prior: [final] });
  assert.equal(replay.response.status, 'replayed');
  assert.equal(planImport(req, permission, { ...options, prior: [replay.receipt] }).operations.length, 0);
  const terminal = commitImportReceipt(planned, [outcomes[0], { ...outcomes[1], retryable: false }]);
  assert.equal(planImport(req, permission, { ...options, prior: [terminal] }).operations.length, 0);
  assert.equal(planImport(req, permission, { ...options, prior: [planned.receipt] }).operations.length, 2);
});
test('R2-M1 committed receipt takes precedence over older preview and planning history', () => {
  const req = clone(); req.mode = 'preview';
  const previewPlan = planImport(req, permission, options);
  const preview = { ...makePreview(req, permission, options.version), confirmed: true };
  const applied = planImport(req, permission, { ...options, preview, prior: [previewPlan.receipt] });
  const committed = commitImportReceipt(applied, applied.response.items);
  const replay = planImport(req, permission, { ...options, prior: [previewPlan.receipt, applied.receipt, committed] });
  assert.equal(replay.response.status, 'replayed');
  assert.equal(replay.operations.length, 0);
  assert.equal(replay.response.applied_count, 1);
});
test('R2-M1 mixed committed receipt still permits confirmed pending rows without replaying successes', () => {
  const req = clone(); req.mode = 'mixed';
  req.items.push({ client_ref: 'formal', kind: 'settings', payload: { currency: 'KRW' }, sources: [], depends_on: [] });
  const first = planImport(req, permission, options);
  const committed = commitImportReceipt(first, first.response.items);
  const preview = { ...makePreview(req, permission, options.version), confirmed: true };
  const apply = planImport(req, permission, { ...options, prior: [committed], preview });
  assert.deepEqual(apply.operations.map(o => o.clientRef), ['formal']);
  assert.deepEqual(apply.response.items[0], committed.response.items[0]);
});
