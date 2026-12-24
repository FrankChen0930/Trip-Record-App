import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateImport, importKinds, payloadKeys, importLimits } from '../../lib/domain/import-contract.ts';
import { isLocalDate, isTimeZone } from '../../lib/domain/time.ts';
import { buildSchema } from './schema.mjs';
import { validateFile, jsonPointer } from './validate-import.mjs';

type Schema = { type?: string; const?: unknown; enum?: unknown[]; required?: string[]; properties?: Record<string, Schema>; additionalProperties?: boolean; maxProperties?: number; minItems?: number; maxItems?: number; uniqueItems?: boolean; items?: Schema; oneOf?: Schema[]; anyOf?: Schema[]; pattern?: string; maxLength?: number; minimum?: number; maximum?: number; format?: string };
// Tiny independent evaluator for every assertion keyword emitted by buildSchema.
function matches(s: Schema, v: unknown): boolean {
  if (s.const !== undefined && v !== s.const) return false;
  if (s.enum && !s.enum.includes(v)) return false;
  if (s.oneOf && s.oneOf.filter(x => matches(x, v)).length !== 1) return false;
  if (s.anyOf && !s.anyOf.some(x => matches(x, v))) return false;
  if (s.type === 'object' && (!v || typeof v !== 'object' || Array.isArray(v))) return false;
  if (s.type === 'array' && !Array.isArray(v)) return false;
  if (s.type === 'string' && typeof v !== 'string') return false;
  if (s.type === 'boolean' && typeof v !== 'boolean') return false;
  if (s.type === 'number' && (typeof v !== 'number' || !Number.isFinite(v))) return false;
  if (s.type === 'integer' && (typeof v !== 'number' || !Number.isSafeInteger(v))) return false;
  if (typeof v === 'string') {
    if (s.pattern && !new RegExp(s.pattern).test(v)) return false;
    if (s.maxLength !== undefined && [...v].length > s.maxLength) return false;
    if (s.format === 'date' && !isLocalDate(v)) return false;
    if (s.format === 'iana-timezone' && !isTimeZone(v)) return false;
    if (s.format === 'credential-free-https') { try { const u = new URL(v); if (u.protocol !== 'https:' || u.username || u.password) return false; } catch { return false; } }
  }
  if (typeof v === 'number' && ((s.minimum !== undefined && v < s.minimum) || (s.maximum !== undefined && v > s.maximum))) return false;
  if (Array.isArray(v)) {
    if ((s.minItems !== undefined && v.length < s.minItems) || (s.maxItems !== undefined && v.length > s.maxItems)) return false;
    if (s.uniqueItems && new Set(v.map(x => JSON.stringify(x))).size !== v.length) return false;
    if (s.items && !v.every(x => matches(s.items!, x))) return false;
  } else if (v && typeof v === 'object') {
    const record = v as Record<string, unknown>;
    if (s.maxProperties !== undefined && Object.keys(record).length > s.maxProperties) return false;
    if (s.required?.some(k => !Object.hasOwn(record, k))) return false;
    for (const [key, value] of Object.entries(record)) {
      if (s.additionalProperties === false && !Object.hasOwn(s.properties ?? {}, key)) return false;
      if (s.properties?.[key] && !matches(s.properties[key], value)) return false;
    }
  }
  return true;
}
const schema = JSON.parse(readFileSync('docs/ai-import/IMPORT_SCHEMA.json', 'utf8'));
const example = JSON.parse(readFileSync('docs/ai-import/EXAMPLE_KOREA_TRIP.json', 'utf8'));
const dt = { date: '2027-04-10', time: '12:00', timezone: 'Asia/Seoul' };
const minimal = (kind: string, payload: object) => ({ schema_version: '1.0', request_id: 'demo-unit', mode: 'preview', target: { type: 'trip', id: 'demo-trip' }, items: [{ client_ref: 'demo-row', kind, payload, sources: [], depends_on: [] }] });

test('published schema matches generator and all kind whitelist/required/enum declarations', () => {
  assert.deepEqual(schema, buildSchema());
  assert.deepEqual(schema['x-import-contract'].limits, importLimits);
  const variants = schema.properties.items.items.oneOf;
  assert.deepEqual(variants.map((v: { properties: { kind: { const: string } } }) => v.properties.kind.const), [...importKinds]);
  for (const variant of variants) {
    assert.deepEqual(Object.keys(variant.properties.payload.properties), payloadKeys[variant.properties.kind.const as keyof typeof payloadKeys]);
    assert.deepEqual(variant.required, ['client_ref', 'kind', 'payload', 'sources', 'depends_on']);
  }
});

test('every published example and fixture agrees with hand validator and independent schema evaluator', () => {
  const files = ['docs/ai-import/EXAMPLE_KOREA_TRIP.json', ...readdirSync('lib/domain/fixtures/import').filter(f => f.endsWith('.json')).map(f => 'lib/domain/fixtures/import/' + f)];
  for (const file of files) {
    const input = JSON.parse(readFileSync(file, 'utf8'));
    const expected = !file.split('/').at(-1)!.startsWith('invalid-');
    assert.equal(validateImport(input).ok, expected, file + ': validator');
    assert.equal(matches(schema, input), expected, file + ': schema');
  }
});

for (const kind of importKinds) test(`${kind}: valid minimum and invalid unknown field are checked by both validators`, () => {
  const payload = ['place', 'candidate', 'favorite'].includes(kind) ? { name_zh: '範例' } : kind === 'flight' ? { departure: dt, arrival: dt } : kind === 'itinerary' ? { date: dt.date } : {};
  const input = minimal(kind, payload);
  assert.equal(validateImport(input).ok, true); assert.equal(matches(schema, input), true);
  Object.assign(input.items[0].payload, { unexpected_field: '範例' });
  assert.equal(validateImport(input).ok, false); assert.equal(matches(schema, input), false);
});

test('extended fields retain old sources and reject invalid new values', () => {
  assert.equal(validateImport(example).ok, true);
  for (const edit of [
    (x: typeof example) => { x.synthetic = 'true'; },
    (x: typeof example) => { x.items[1].sources[0].checked_on = '2027-02-30'; },
    (x: typeof example) => { x.items.find((i: { kind: string }) => i.kind === 'transport').payload.departure_station = 123; },
  ]) { const changed = structuredClone(example); edit(changed); assert.equal(validateImport(changed).ok, false); assert.equal(matches(schema, changed), false); }
});

test('CLI uses empty-state preview, exposes six counts and never applies', () => {
  const result = validateFile('docs/ai-import/EXAMPLE_KOREA_TRIP.json');
  assert.equal(result.ok, true); assert.equal(result.applied_count, 0);
  assert.deepEqual(result.totals, { added: 0, filled: 0, skipped: 0, pending_review: 19, rejected: 1, failed: 0 });
  assert.equal(result.items.length, 20);
  assert.equal(jsonPointer('items[2].payload.start.timezone'), '/items/2/payload/start/timezone');
  assert.equal(jsonPointer('$'), '');
});

test('CLI rejects unauthorized nested targets instead of trusting file IDs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-import-'));
  try {
    const input = minimal('favorite', { name_zh: '範例', list_ids: ['demo-unavailable-list'] });
    const file = join(dir, 'input.json'); writeFileSync(file, JSON.stringify(input));
    assert.equal(validateFile(file).totals.rejected, 1);
    writeFileSync(file, '{'); assert.equal(validateFile(file).errors[0].reason, 'invalid_json');
    writeFileSync(file, ' '.repeat(importLimits.bytes + 1)); assert.equal(validateFile(file).errors[0].reason, 'size_limit');
  } finally { rmSync(dir, { recursive: true }); }
});

test('CLI exit codes: valid 0, validation failure 1 with pointer and no secret echo, usage/read 2', () => {
  const run = (...args: string[]) => spawnSync(process.execPath, ['scripts/import/validate-import.mjs', ...args], { encoding: 'utf8', env: { NODE_NO_WARNINGS: '1' } });
  assert.equal(run('docs/ai-import/EXAMPLE_KOREA_TRIP.json').status, 0);
  const invalid = run('lib/domain/fixtures/import/invalid-booking-code.json');
  assert.equal(invalid.status, 1); assert.match(invalid.stdout, /\/items\/0\/payload\/booking_code/); assert.doesNotMatch(invalid.stdout, /EXAMPLE-DO-NOT-IMPORT/);
  assert.equal(run().status, 2); assert.equal(run('/tmp/demo-does-not-exist.json').status, 2);
  assert.throws(() => validateFile('/tmp/.env.json'), /Only explicit/);
});

test('enum arrays cannot masquerade as strings or bypass preview mode', () => {
  for (const field of ['mode', 'target', 'intent', 'visibility', 'status', 'unit']) {
    const input = structuredClone(example);
    if (field === 'mode') input.mode = ['preview'];
    if (field === 'target') input.target.type = ['trip'];
    if (field === 'intent') input.items[0].intent = ['want'];
    if (field === 'visibility') input.items[1].sources[0].visibility = ['public'];
    if (field === 'status') input.items[1].sources[0].status = ['verified'];
    if (field === 'unit') input.items[1].payload.estimated_cost.unit = ['person'];
    assert.equal(validateImport(input).ok, false, field);
    assert.equal(matches(schema, input), false, field);
  }
});

test('each kind payload whitelist rejects null values, not just unknown keys', () => {
  for (const kind of importKinds) for (const key of payloadKeys[kind]) {
    const payload = ['place', 'candidate', 'favorite'].includes(kind) ? { name_zh: '範例' } : kind === 'flight' ? { departure: dt, arrival: dt } : kind === 'itinerary' ? { date: dt.date } : {};
    const input = minimal(kind, { ...payload, [key]: null });
    assert.equal(validateImport(input).ok, false, kind + '.' + key);
    assert.equal(matches(schema, input), false, kind + '.' + key);
  }
});
