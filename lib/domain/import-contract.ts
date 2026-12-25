/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §6.3–6.5. Pure server-side planning only. */
import { createHash } from 'node:crypto';
import { isLocalDate, isTimeZone, toEpoch } from './time.ts';
import { currencyExponents } from './money.ts';
import { placeCategories } from './place.ts';
import { sourcePlatforms } from './sources.ts';
import type { CandidateIntent } from './candidates.ts';
export const importKinds = ['trip', 'preferences', 'favorite', 'candidate', 'place', 'itinerary', 'flight', 'lodging', 'transport', 'reservation', 'estimate', 'guide', 'note', 'checklist', 'plan_draft', 'budget', 'settings'] as const;
export type ImportKind = typeof importKinds[number];
export interface ImportTarget { type: 'trip' | 'group' | 'personal'; id: string }
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type Payload = Record<string, JsonValue>;
export interface ImportSource { platform: typeof sourcePlatforms[number]; url?: string; title?: string; provider?: string; obtained_on: string; last_verified_on?: string; checked_on?: string; visibility: 'public' | 'personal' | 'group' | 'trip'; field: string; status?: 'estimate' | 'verified' | 'unconfirmed'; description?: string; cited_source_refs?: string[] }
export interface ImportItem { client_ref: string; kind: ImportKind; payload: Payload; sources: ImportSource[]; depends_on: string[]; intent?: CandidateIntent }
export interface ImportRequest { schema_version: '1.0'; synthetic?: boolean; request_id: string; mode: 'direct' | 'preview' | 'mixed'; target: ImportTarget; items: ImportItem[] }
export const resultStatuses = ['added', 'filled', 'skipped', 'pending_review', 'rejected', 'failed'] as const;
export type ResultStatus = typeof resultStatuses[number];
export interface ItemResult { client_ref: string; target_id?: string; result: ResultStatus; warnings: string[]; conflict_reasons: string[]; retryable: boolean; undo_eligible: boolean }
export interface ImportResponse { schema_version: '1.0'; batch_id: string; source: 'json'; status: 'planned' | 'committed' | 'replayed'; at: string; phase: 'preview' | 'apply'; items: ItemResult[]; totals: Record<ResultStatus, number>; input_count: number; planned_write_count: number; applied_count: number }
export const importLimits = { rows: 500, bytes: 1048576, text: 10000, depth: 12 } as const;
export interface ValidationIssue { path: string; reason: string }
export type ValidationResult = { ok: true; request: ImportRequest } | { ok: false; issues: ValidationIssue[] };
const commonPlace = ['name_zh', 'name_local', 'name_en', 'branch', 'category', 'address', 'country', 'city', 'district', 'description', 'url', 'lat', 'lng', 'timezone', 'map_ids', 'official_branch_id', 'estimated_cost', 'hours', 'reservation_required', 'website'];
export const payloadKeys: Record<ImportKind, readonly string[]> = {
  place: commonPlace, candidate: [...commonPlace, 'place_ref', 'list_ids', 'tags'], favorite: [...commonPlace, 'place_ref', 'list_ids', 'tags'],
  trip: ['name', 'country', 'city', 'start_date', 'end_date', 'timezone', 'currency', 'destinations'],
  preferences: ['pace', 'interests', 'avoid', 'budget', 'free_time_minutes'],
  itinerary: ['name', 'plan_id', 'place_ref', 'date', 'start', 'end', 'participants', 'category', 'transport', 'constraint', 'must_schedule', 'backup', 'backup_selected'],
  flight: ['name', 'airline', 'flight_number', 'departure_airport', 'arrival_airport', 'departure', 'arrival', 'participants', 'url'],
  lodging: ['name', 'place_ref', 'address', 'check_in', 'check_out', 'participants', 'rooms', 'estimated_cost', 'url'],
  transport: ['name', 'mode', 'operator', 'route', 'departure_station', 'arrival_station', 'departure', 'arrival', 'participants', 'estimated_cost', 'url'],
  reservation: ['name', 'place_ref', 'date', 'start', 'participants', 'url', 'status'],
  estimate: ['name', 'category', 'estimated_cost', 'quantity', 'participants', 'item_ref'],
  guide: ['title', 'text', 'url', 'place_ref'], note: ['title', 'text', 'place_ref'], checklist: ['title', 'text', 'done'],
  plan_draft: ['name', 'description'], budget: ['category', 'custom_label', 'scope', 'member_id', 'amount'],
  settings: ['timezone', 'currency', 'start_date', 'end_date'],
};
const sensitive = new Set(['actor', 'actor_id', 'actorMemberId', 'role', 'user_id', 'booking_code', 'ticket_number', 'seat', 'passport', 'credit_card', 'document', 'payment', 'ledger', 'rating', 'review', 'vote', 'visited', 'permissions', 'members', 'private_note']);
const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
function https(value: unknown): boolean { try { const u = new URL(String(value)); return typeof value === 'string' && u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } }
function allowedKeys(value: Record<string, unknown>, keys: readonly string[], path: string, issues: ValidationIssue[]) {
  for (const key of Object.keys(value)) if (!keys.includes(key)) issues.push({ path: `${path}.${key}`, reason: sensitive.has(key) ? 'sensitive_field_refused' : 'unknown_field' });
}
const timeKeys = ['start', 'end', 'departure', 'arrival', 'check_in', 'check_out'];
function checkPayload(payload: Record<string, unknown>, kind: ImportKind, path: string, issues: ValidationIssue[]) {
  allowedKeys(payload, payloadKeys[kind], path, issues);
  for (const [key, value] of Object.entries(payload)) {
    const at = `${path}.${key}`, fail = (reason: string) => issues.push({ path: at, reason });
    if (sensitive.has(key)) continue;
    if (timeKeys.includes(key)) {
      if (!obj(value)) { fail('expected_local_datetime'); continue; }
      allowedKeys(value, ['date', 'time', 'timezone'], at, issues);
      if (!str(value.date) || !isLocalDate(value.date) || !str(value.timezone) || !isTimeZone(value.timezone) || (value.time !== undefined && (typeof value.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time)))) fail('invalid_local_datetime');
    } else if (key === 'estimated_cost' || key === 'amount' || key === 'budget') {
      if (!obj(value)) { fail('expected_money'); continue; }
      allowedKeys(value, ['amount_minor', 'currency', 'unit'], at, issues);
      if (!str(value.currency) || !Object.hasOwn(currencyExponents, value.currency) || typeof value.amount_minor !== 'string' || !/^\d+$/.test(value.amount_minor) || (value.unit !== undefined && (typeof value.unit !== 'string' || !['person', 'item', 'night', 'person_night', 'group'].includes(value.unit)))) fail('invalid_money');
    } else if (key === 'map_ids') {
      if (!obj(value)) fail('expected_map_ids');
      else { allowedKeys(value, ['google', 'naver', 'kakao', 'osm'], at, issues); if (Object.values(value).some(v => !str(v))) fail('invalid_map_id'); }
    } else if (key === 'lat' || key === 'lng') {
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > (key === 'lat' ? 90 : 180)) fail('coordinate_out_of_range');
    } else if (key.endsWith('_date') || key === 'date') { if (!str(value) || !isLocalDate(value)) fail('invalid_date');
    } else if (key === 'timezone') { if (!str(value) || !isTimeZone(value)) fail('invalid_timezone');
    } else if (key === 'currency') { if (!str(value) || !Object.hasOwn(currencyExponents, value)) fail('invalid_currency');
    } else if (key === 'url' || key === 'website') { if (!https(value)) fail('https_url_required');
    } else if (['participants', 'list_ids', 'tags', 'interests', 'avoid'].includes(key)) { if (!Array.isArray(value) || value.some(v => !str(v))) fail('expected_string_array');
    } else if (key === 'destinations') {
      if (!Array.isArray(value)) fail('expected_destinations');
      else for (const [index, entry] of value.entries()) {
        if (!obj(entry)) { fail('invalid_destination'); continue; }
        allowedKeys(entry, ['country', 'city', 'timezone', 'currency', 'start_date', 'end_date'], `${at}[${index}]`, issues);
        checkPayload(entry, 'trip', `${at}[${index}]`, issues);
      }
    } else if (['done', 'must_schedule', 'backup', 'backup_selected', 'reservation_required'].includes(key)) { if (typeof value !== 'boolean') fail('expected_boolean');
    } else if (['quantity', 'rooms', 'free_time_minutes'].includes(key)) { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) fail('expected_nonnegative_integer');
    } else if (typeof value !== 'string') fail('expected_string');
    if (key === 'category' && ['candidate', 'favorite', 'place'].includes(kind) && !placeCategories.includes(value as typeof placeCategories[number])) fail('invalid_place_category');
    if (key === 'constraint' && !['fixed_time', 'fixed_date', 'preferred_slot', 'flexible', 'must_schedule'].includes(String(value))) fail('invalid_constraint');
  }
  for (const [from, to] of [['start', 'end'], ['departure', 'arrival'], ['check_in', 'check_out']]) {
    const a = payload[from], b = payload[to];
    if (obj(a) && obj(b) && typeof a.date === 'string' && typeof b.date === 'string' && isLocalDate(a.date) && isLocalDate(b.date)) {
      if (b.date < a.date && from === 'check_in') issues.push({ path, reason: 'invalid_stay_range' });
      if (typeof a.time === 'string' && typeof b.time === 'string' && typeof a.timezone === 'string' && typeof b.timezone === 'string') {
        try {
          if (toEpoch({ date: b.date, time: b.time, timeZone: b.timezone }) < toEpoch({ date: a.date, time: a.time, timeZone: a.timezone })) issues.push({ path, reason: 'end_precedes_start' });
        } catch { issues.push({ path, reason: 'invalid_or_ambiguous_datetime' }); }
      }
    }
  }
  if (kind === 'flight' && [payload.departure, payload.arrival].some(v => obj(v) && !str(v.time))) issues.push({ path, reason: 'flight_time_required' });
  if (payload.start_date && payload.end_date && String(payload.start_date) > String(payload.end_date)) issues.push({ path, reason: 'invalid_date_range' });
  if (['place', 'favorite', 'candidate'].includes(kind) && !['name_zh', 'name_local', 'name_en', 'url', 'place_ref'].some(k => str(payload[k]))) issues.push({ path, reason: 'name_link_or_place_ref_required' });
  if (kind === 'flight' && (!payload.departure || !payload.arrival)) issues.push({ path, reason: 'flight_endpoints_required' });
  if (kind === 'itinerary' && !str(payload.date)) issues.push({ path, reason: 'date_required' });
}
export function validateImport(input: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  // Bounded traversal before serialization also refuses non-JSON values/cycles.
  function bounded(value: unknown, depth: number): boolean {
    if (depth > importLimits.depth) return false;
    if (typeof value === 'string') return value.length <= importLimits.text;
    if (typeof value === 'number') return Number.isFinite(value);
    if (value === null || typeof value === 'boolean') return true;
    if (Array.isArray(value)) return value.length <= importLimits.rows && value.every(v => bounded(v, depth + 1));
    if (obj(value)) return Object.keys(value).length <= 100 && Object.values(value).every(v => bounded(v, depth + 1));
    return false;
  }
  if (!bounded(input, 0)) return { ok: false, issues: [{ path: '$', reason: 'invalid_json_or_limits' }] };
  if (new TextEncoder().encode(JSON.stringify(input)).length > importLimits.bytes) return { ok: false, issues: [{ path: '$', reason: 'size_limit' }] };
  if (!obj(input)) return { ok: false, issues: [{ path: '$', reason: 'expected_object' }] };
  allowedKeys(input, ['schema_version', 'synthetic', 'request_id', 'mode', 'target', 'items'], '$', issues);
  if (input.synthetic !== undefined && typeof input.synthetic !== 'boolean') issues.push({ path: 'synthetic', reason: 'expected_boolean' });
  if (input.schema_version !== '1.0') issues.push({ path: 'schema_version', reason: 'unsupported_version' });
  if (!str(input.request_id) || input.request_id.length > 128) issues.push({ path: 'request_id', reason: 'invalid_request_id' });
  if ((typeof input.mode !== 'string' || !['direct', 'preview', 'mixed'].includes(input.mode))) issues.push({ path: 'mode', reason: 'invalid_mode' });
  if (!obj(input.target) || (typeof input.target.type !== 'string' || !['trip', 'group', 'personal'].includes(input.target.type)) || !str(input.target.id)) issues.push({ path: 'target', reason: 'explicit_target_required' });
  else allowedKeys(input.target, ['type', 'id'], 'target', issues);
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > importLimits.rows) issues.push({ path: 'items', reason: 'row_limit' });
  else {
    const refs = new Set<string>();
    for (const [index, item] of input.items.entries()) {
      const path = `items[${index}]`;
      if (!obj(item)) { issues.push({ path, reason: 'expected_item' }); continue; }
      allowedKeys(item, ['client_ref', 'kind', 'payload', 'sources', 'depends_on', 'intent'], path, issues);
      if (!str(item.client_ref) || refs.has(item.client_ref)) issues.push({ path, reason: 'invalid_or_duplicate_ref' }); else refs.add(item.client_ref);
      if (!importKinds.includes(item.kind as ImportKind)) issues.push({ path, reason: 'invalid_kind' });
      else if (!obj(item.payload)) issues.push({ path, reason: 'expected_payload' });
      else checkPayload(item.payload, item.kind as ImportKind, `${path}.payload`, issues);
      if (item.intent !== undefined && (typeof item.intent !== 'string' || !['discuss', 'want', 'must', 'backup', 'rejected'].includes(item.intent))) issues.push({ path, reason: 'invalid_intent' });
      if (!Array.isArray(item.depends_on) || item.depends_on.some(v => !str(v)) || new Set(item.depends_on).size !== item.depends_on.length) issues.push({ path, reason: 'invalid_dependencies' });
      if (!Array.isArray(item.sources)) issues.push({ path, reason: 'expected_sources' });
      else for (const [s, source] of item.sources.entries()) {
        const sp = `${path}.sources[${s}]`;
        if (!obj(source)) { issues.push({ path: sp, reason: 'invalid_source' }); continue; }
        allowedKeys(source, ['platform', 'url', 'title', 'provider', 'obtained_on', 'last_verified_on', 'checked_on', 'visibility', 'field', 'status', 'description', 'cited_source_refs'], sp, issues);
        if (!sourcePlatforms.includes(source.platform as typeof sourcePlatforms[number]) || !str(source.obtained_on) || !isLocalDate(source.obtained_on) || !str(source.field) || (typeof source.visibility !== 'string' || !['public', 'personal', 'group', 'trip'].includes(source.visibility))) issues.push({ path: sp, reason: 'invalid_source' });
        if (source.url !== undefined && !https(source.url)) issues.push({ path: sp, reason: 'https_url_required' });
        if (source.checked_on !== undefined && (!str(source.checked_on) || !isLocalDate(source.checked_on))) issues.push({ path: `${sp}.checked_on`, reason: 'invalid_date' });
        if (source.last_verified_on !== undefined && (!str(source.last_verified_on) || !isLocalDate(source.last_verified_on))) issues.push({ path: sp, reason: 'invalid_date' });
        for (const key of ['title', 'provider', 'description']) if (source[key] !== undefined && typeof source[key] !== 'string') issues.push({ path: `${sp}.${key}`, reason: 'expected_string' });
        if (source.status !== undefined && (typeof source.status !== 'string' || !['estimate', 'verified', 'unconfirmed'].includes(source.status))) issues.push({ path: sp, reason: 'invalid_status' });
        if (source.cited_source_refs !== undefined && (!Array.isArray(source.cited_source_refs) || source.cited_source_refs.some(v => !str(v)))) issues.push({ path: sp, reason: 'invalid_citations' });
      }
    }
    const visiting = new Set<string>(), done = new Set<string>();
    const items = input.items.filter(obj);
    const visit = (ref: string): boolean => {
      if (visiting.has(ref)) return false;
      if (done.has(ref)) return true;
      visiting.add(ref);
      const item = items.find(i => i.client_ref === ref);
      if (Array.isArray(item?.depends_on)) for (const dependency of item.depends_on) if (typeof dependency !== 'string' || !refs.has(dependency) || !visit(dependency)) return false;
      visiting.delete(ref); done.add(ref); return true;
    };
    for (const ref of refs) if (!visit(ref)) { issues.push({ path: 'items', reason: 'unknown_or_cyclic_dependency' }); break; }
    for (const item of items) if (obj(item.payload)) for (const key of ['place_ref', 'item_ref']) {
      const ref = item.payload[key];
      if (ref !== undefined && (!str(ref) || !Array.isArray(item.depends_on) || !item.depends_on.includes(ref))) issues.push({ path: 'items', reason: 'reference_requires_dependency' });
    }
  }
  return issues.length ? { ok: false, issues } : { ok: true, request: structuredClone(input) as unknown as ImportRequest };
}
export function parseImport(json: string): ValidationResult {
  if (new TextEncoder().encode(json).length > importLimits.bytes) return { ok: false, issues: [{ path: '$', reason: 'size_limit' }] };
  try { return validateImport(JSON.parse(json)); } catch { return { ok: false, issues: [{ path: '$', reason: 'invalid_json' }] }; }
}
/** Stable canonical JSON, for digests and expected-old-value checks. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (obj(value)) return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  const result = JSON.stringify(value);
  if (result === undefined) throw new Error('Non-JSON value');
  return result;
}
const hash = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
export interface FieldCell { value: JsonValue; state?: 'value' | 'missing' | 'cleared' | 'not_applicable' | 'unknown'; locked?: boolean }
export interface MatchPlace { id: string; mapIds?: Record<string, string>; officialBranchId?: string; name?: string; address?: string; fields: Record<string, FieldCell> }
export function isBlank(cell?: FieldCell): boolean {
  return !cell || (!cell.locked && cell.state !== 'cleared' && cell.state !== 'not_applicable' && (cell.value === null || cell.value === ''));
}
export interface MergePlan { result: 'filled' | 'skipped' | 'pending_review' | 'added'; targetId?: string; fills: Payload; conflicts: string[]; possibleDuplicateIds: string[]; requiresConfirmation?: boolean }
export function planMerge(payload: Payload, places: readonly MatchPlace[], candidateTarget = false): MergePlan {
  const maps = obj(payload.map_ids) ? payload.map_ids : {};
  const matches = places.filter(p => Object.entries(maps).some(([platform, id]) => !!id && p.mapIds?.[platform] === id) || (!!payload.official_branch_id && p.officialBranchId === payload.official_branch_id));
  const identityKeys = new Set(['map_ids', 'official_branch_id', 'place_ref', 'list_ids', 'tags']);
  if (matches.length > 1) return { result: 'pending_review', fills: {}, conflicts: ['ambiguous_identity'], possibleDuplicateIds: matches.map(p => p.id) };
  if (!matches.length) {
    const possibleDuplicateIds = places.filter(p => (!!p.name && [payload.name_zh, payload.name_local, payload.name_en].includes(p.name)) || (!!p.address && typeof payload.address === 'string' && (p.address.includes(payload.address) || payload.address.includes(p.address)))).map(p => p.id);
    return { result: possibleDuplicateIds.length ? 'pending_review' : 'added', fills: {}, conflicts: possibleDuplicateIds.length ? ['possible_duplicate_only'] : [], possibleDuplicateIds };
  }
  const place = matches[0], fills: Payload = {}, conflicts: string[] = [];
  let requiresConfirmation = false;
  if ((Object.keys(place.mapIds ?? {}).length > 0 && Object.entries(maps).some(([platform,id]) => place.mapIds?.[platform] !== id)) || (payload.official_branch_id && place.officialBranchId && payload.official_branch_id !== place.officialBranchId)) return { result: 'pending_review', targetId: place.id, fills: {}, conflicts: ['conflicting_place_identity'], possibleDuplicateIds: [place.id] };
  if (Object.keys(maps).length && !Object.keys(place.mapIds ?? {}).length) {
    const cell=place.fields.map_ids;
    if(isBlank(cell)){fills.map_ids=payload.map_ids;if(cell?.state==='unknown')requiresConfirmation=true;}else conflicts.push('existing_value:map_ids');
  }
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'official_branch_id' && !place.officialBranchId) {
      const cell=place.fields[key];
      if (isBlank(cell)) { fills[key]=value; if(cell?.state==='unknown') requiresConfirmation=true; } else if(canonical(cell.value)!==canonical(value)) conflicts.push(`existing_value:${key}`);
      continue;
    }
    if (identityKeys.has(key) && !(candidateTarget && key === 'tags')) continue;
    if (sensitive.has(key)) { conflicts.push(`protected:${key}`); continue; }
    const cell = place.fields[key];
    if (isBlank(cell)) { if (value !== null && value !== '') { fills[key] = value; if (cell?.state === 'unknown') requiresConfirmation = true; } }
    else if (canonical(cell.value) !== canonical(value)) conflicts.push(`existing_value:${key}`);
  }
  return { result: conflicts.length ? 'pending_review' : Object.keys(fills).length ? 'filled' : 'skipped', targetId: place.id, fills: conflicts.length ? {} : fills, conflicts, possibleDuplicateIds: [], requiresConfirmation };
}
export interface ImportPermission {
  actorMemberId: string; canWrite: boolean; allowedTargets: readonly ImportTarget[];
  /** Trusted current ownership/write resolution, scoped to the exact top-level target. */
  scopes: readonly { target: ImportTarget; listIds: readonly string[]; planIds: readonly string[]; memberIds: readonly string[] }[];
  /** Separate explicit authorization for writing public/shared objective fields. */
  canFillSharedPlaces: boolean; allowPersonalPreferences: boolean; supportedKinds?: readonly ImportKind[]; candidateTarget?: boolean; requireBatchConfirmation?: boolean; atomicBatch?: boolean;
}
export interface PreviewBinding { resolvedTargets: readonly ResolvedTarget[]; actorMemberId: string; target: ImportTarget; contentDigest: string; expectedVersion: string; expectedPlaces: readonly MatchPlace[]; confirmed: boolean }
export interface PriorImport { stage: 'preview' | 'planned' | 'committed'; actorMemberId: string; target: ImportTarget; requestId: string; contentDigest: string; key: string; response: ImportResponse }
export interface WriteOperation { clientRef: string; kind: ImportKind; action: 'add' | 'fill' | 'link'; targetId?: string; payload: Payload; sources: ImportSource[] }
export interface PlannedImport { response: ImportResponse; operations: WriteOperation[]; previewOperations: WriteOperation[]; receipt: PriorImport }
export function contentDigest(request: ImportRequest): string { return hash(request); }
export function idempotencyKey(actorMemberId: string, request: ImportRequest): string { return hash([actorMemberId, request.target, request.request_id, contentDigest(request)]); }
function authorized(permission: ImportPermission, target: ImportTarget): boolean { return !!permission.actorMemberId && permission.canWrite && permission.allowedTargets.some(t => t.type === target.type && t.id === target.id); }
export interface ResolvedTarget { clientRef: string; field: string; id: string; scope: ImportTarget }
function resolveNested(request: ImportRequest, permission: ImportPermission): { targets: ResolvedTarget[]; denied: Map<string, string[]> } {
  const scope = permission.scopes.find(s => canonical(s.target) === canonical(request.target));
  const targets: ResolvedTarget[] = [], denied = new Map<string, string[]>();
  // All external mutable references in schema v1. place_ref/item_ref are batch-local
  // dependencies validated above; map_ids identify public objective places, not containers.
  const fields = { list_ids: scope?.listIds ?? [], plan_id: scope?.planIds ?? [], participants: scope?.memberIds ?? [], member_id: scope?.memberIds ?? [] };
  for (const item of request.items) for (const [field, allowed] of Object.entries(fields)) {
    const raw = item.payload[field];
    for (const value of raw === undefined ? [] : Array.isArray(raw) ? raw : [raw]) {
      const id = String(value);
      if (!allowed.includes(id)) denied.set(item.client_ref, [...(denied.get(item.client_ref) ?? []), `unauthorized_nested_target:${field}:${id}`]);
      else targets.push({ clientRef: item.client_ref, field, id, scope: { ...request.target } });
    }
  }
  return { targets, denied };
}
export function makePreview(request: ImportRequest, permission: ImportPermission, version: string, places: readonly MatchPlace[] = []): PreviewBinding {
  if (!authorized(permission, request.target)) throw new Error('Permission denied');
  return { resolvedTargets: resolveNested(request, permission).targets, actorMemberId: permission.actorMemberId, target: { ...request.target }, contentDigest: contentDigest(request), expectedVersion: version, expectedPlaces: structuredClone(places), confirmed: false };
}
export function resolveTarget(matches: readonly ImportTarget[]): ImportTarget {
  if (matches.length !== 1 || !matches[0].id) throw new Error('Ambiguous or missing target');
  return { ...matches[0] };
}
const formalKinds: readonly ImportKind[] = ['trip', 'itinerary', 'flight', 'lodging', 'transport', 'reservation', 'estimate', 'budget', 'settings'];
/** Pure planner. Operations require a transactional service, not direct browser execution. */
export function planImport(request: ImportRequest, permission: ImportPermission, options: { now: string; version: string; preview?: PreviewBinding; prior?: readonly PriorImport[]; places?: readonly MatchPlace[]; failedRefs?: readonly string[] }): PlannedImport {
  const validation = validateImport(request);
  const sensitiveRows = new Set<number>();
  if (!validation.ok) {
    for (const issue of validation.issues) {
      const match = /^items\[(\d+)\]\.payload\./.exec(issue.path);
      if (issue.reason !== 'sensitive_field_refused' || !match) throw new Error(`Invalid request: ${validation.issues.map(i => i.reason).join(',')}`);
      sensitiveRows.add(Number(match[1]));
    }
  }
  if (!authorized(permission, request.target)) throw new Error('Permission denied'); // Rechecked even for replay.
  const digest = contentDigest(request), key = idempotencyKey(permission.actorMemberId, request);
  const history = options.prior?.filter(p => p.actorMemberId === permission.actorMemberId && canonical(p.target) === canonical(request.target) && p.requestId === request.request_id) ?? [];
  if (history.some(p => p.contentDigest !== digest)) throw new Error('Idempotency content conflict');
  // History is oldest-to-newest. A preview/planning record never masks a commit.
  const latestFirst = [...history].reverse();
  const prior = latestFirst.find(p => p.stage === 'committed') ?? latestFirst[0];
  const nested = resolveNested(request, permission);
  if (prior) {
    if (prior.contentDigest !== digest) throw new Error('Idempotency content conflict');
    if (request.items.some(i => i.kind === 'preferences') && !permission.allowPersonalPreferences) throw new Error('Permission denied: personal scope revoked');
    if (prior.response.items.some(i => i.result === 'filled') && !permission.canFillSharedPlaces) throw new Error('Permission denied: shared write revoked');
  }
  const preview = options.preview;
  const confirmed = !!preview?.confirmed && preview.actorMemberId === permission.actorMemberId && canonical(preview.target) === canonical(request.target) && preview.contentDigest === digest && preview.expectedVersion === options.version && canonical(preview.expectedPlaces) === canonical(options.places ?? []) && canonical(preview.resolvedTargets) === canonical(nested.targets);
  if (preview?.confirmed && !confirmed) throw new Error('Preview invalidated; recalculate');
  const operations: WriteOperation[] = [];
  const previewOperations: WriteOperation[] = [];
  const items: ItemResult[] = request.items.map((item, index) => {
    const row: ItemResult = { client_ref: item.client_ref, result: 'added', warnings: [], conflict_reasons: [], retryable: false, undo_eligible: false };
    if (permission.supportedKinds && !permission.supportedKinds.includes(item.kind)) { row.result = 'rejected'; row.conflict_reasons.push('尚未支援此種類（not supported yet）'); return row; }
    if (nested.denied.has(item.client_ref)) { row.result = 'rejected'; row.conflict_reasons.push(...nested.denied.get(item.client_ref)!); return row; }
    const previous = prior?.stage === 'committed' ? prior.response.items.find(r => r.client_ref === item.client_ref) : undefined;
    if (previous && !(previous.result === 'failed' && previous.retryable) && !(previous.result === 'pending_review' && confirmed)) return structuredClone(previous);
    if (sensitiveRows.has(index)) { row.result = 'rejected'; row.conflict_reasons.push('sensitive_field_refused'); return row; }
    if (options.failedRefs?.includes(item.client_ref)) { row.result = 'failed'; row.retryable = true; row.conflict_reasons.push('simulated_failure'); return row; }
    if (item.kind === 'preferences' && !permission.allowPersonalPreferences) { row.result = 'rejected'; row.conflict_reasons.push('personal_scope_required'); return row; }
    if (item.kind === 'preferences' && request.target.type !== 'personal') { row.result = 'rejected'; row.conflict_reasons.push('personal_target_required'); return row; }
    if (request.target.type !== 'trip' && !['place', 'favorite', 'preferences', 'guide', 'note', 'checklist'].includes(item.kind)) { row.result = 'rejected'; row.conflict_reasons.push('trip_target_required'); return row; }
    let needsConfirmation = !confirmed && (formalKinds.includes(item.kind) || permission.requireBatchConfirmation || request.mode === 'preview');
    let payload: Payload = { ...item.payload, ...(item.intent ? { intent: item.intent } : {}) }, action: WriteOperation['action'] = 'add';
    if (['place', 'candidate', 'favorite'].includes(item.kind)) {
      const merge = planMerge({ ...item.payload, ...(permission.candidateTarget && item.intent ? {intent:item.intent} : {}) }, options.places ?? [], permission.candidateTarget);
      if (merge.requiresConfirmation && !confirmed) needsConfirmation = true;
      row.result = merge.result; if (merge.targetId) row.target_id = merge.targetId; row.conflict_reasons.push(...merge.conflicts);
      if (merge.result === 'pending_review') return row;
      if (merge.result === 'filled' && (!permission.canFillSharedPlaces || (!permission.candidateTarget && item.sources.some(s => s.visibility !== 'public')))) { row.result = 'pending_review'; row.conflict_reasons.push('shared_place_write_required'); return row; }
      if (merge.targetId && permission.candidateTarget) {
        action = 'fill'; payload = merge.fills;
        if (!Object.keys(payload).length) { row.result = 'skipped'; return row; }
      } else if (merge.targetId && item.kind !== 'place') {
        // A shared place match still creates a separately scoped collection relation.
        row.result = merge.result === 'filled' ? 'filled' : 'added';
        action = 'link'; payload = { ...merge.fills, place_id: merge.targetId, list_ids: item.payload.list_ids ?? [], ...(item.payload.tags ? { tags: item.payload.tags } : {}), ...(item.intent ? { intent: item.intent } : {}) };
      } else if (merge.result === 'filled') { action = 'fill'; payload = merge.fills; }
      else if (merge.result === 'skipped') return row;
    }
    const operation = { clientRef: item.client_ref, kind: item.kind, action, targetId: row.target_id, payload: structuredClone(payload), sources: structuredClone(item.sources) };
    previewOperations.push(operation);
    if (needsConfirmation) { row.result = 'pending_review'; row.conflict_reasons.push('preview_confirmation_required'); return row; }
    row.undo_eligible = true;
    operations.push(operation);
    return row;
  });
  // Connected dependency components form atomic units, including reverse dependants.
  const parent = new Map(request.items.map(i => [i.client_ref, i.client_ref]));
  const root = (ref: string): string => parent.get(ref) === ref ? ref : root(parent.get(ref)!);
  for (const item of request.items) for (const dep of item.depends_on) parent.set(root(item.client_ref), root(dep));
  for (const row of items) {
    const group = items.filter(r => permission.atomicBatch || root(r.client_ref) === root(row.client_ref));
    const blockers = group.filter(r => ['pending_review', 'failed', 'rejected'].includes(r.result));
    const alreadyCommitted = prior?.stage === 'committed' && prior.response.items.some(r => r.client_ref === row.client_ref && ['added', 'filled', 'skipped'].includes(r.result));
    if (!alreadyCommitted && blockers.length && ['added', 'filled', 'skipped'].includes(row.result)) {
      row.result = blockers.some(b => b.result === 'pending_review') ? 'pending_review' : 'failed';
      row.conflict_reasons.push('atomic_dependency_blocked'); row.retryable = row.result === 'failed'; row.undo_eligible = false;
    }
  }
  const safeOperations = operations.filter(op => items.some(r => r.client_ref === op.clientRef && ['added', 'filled'].includes(r.result)));
  const totals: Record<ResultStatus, number> = { added: 0, filled: 0, skipped: 0, pending_review: 0, rejected: 0, failed: 0 };
  for (const row of items) totals[row.result]++;
  const response: ImportResponse = { schema_version: '1.0', batch_id: `batch-${key}`, source: 'json', status: prior?.stage === 'committed' && !safeOperations.length && canonical(items) === canonical(prior.response.items) ? 'replayed' : 'planned', at: options.now, phase: prior?.stage === 'committed' || confirmed || request.mode !== 'preview' ? 'apply' : 'preview', items, totals, input_count: request.items.length, planned_write_count: safeOperations.length, applied_count: prior?.stage === 'committed' ? prior.response.applied_count : 0 };
  return { response, operations: safeOperations, previewOperations, receipt: response.status === 'replayed' && prior ? structuredClone(prior) : { stage: response.phase === 'preview' ? 'preview' : 'planned', actorMemberId: permission.actorMemberId, target: { ...request.target }, requestId: request.request_id, contentDigest: digest, key, response: structuredClone(response) } };
}
/** Build from actual per-item outcomes inside the trusted writer transaction.
 * Persist with the writes and a unique (actor,target,requestId) key/CAS BEFORE commit;
 * expose/trust the committed stage only after transaction success. Planner receipts prove no writes.
 * Failed retryable rows may be retried; successful and terminal rows remain immutable.
 */
export function commitImportReceipt(plan: PlannedImport, outcomes: readonly ItemResult[]): PriorImport {
  if (plan.receipt.stage === 'preview' || outcomes.length !== plan.response.items.length || new Set(outcomes.map(r => r.client_ref)).size !== outcomes.length) throw new Error('Invalid commit outcomes');
  const items = plan.response.items.map(row => {
    const outcome = outcomes.find(r => r.client_ref === row.client_ref);
    if (!outcome) throw new Error('Missing commit outcome');
    if (!plan.operations.some(op => op.clientRef === row.client_ref) && canonical(outcome) !== canonical(row)) throw new Error('Outcome without planned operation');
    if (plan.operations.some(op => op.clientRef === row.client_ref) && !['added', 'filled', 'failed'].includes(outcome.result)) throw new Error('Invalid write outcome');
    return structuredClone(outcome);
  });
  const totals: Record<ResultStatus, number> = { added: 0, filled: 0, skipped: 0, pending_review: 0, rejected: 0, failed: 0 };
  for (const item of items) totals[item.result]++;
  const applied = items.filter(r => plan.operations.some(op => op.clientRef === r.client_ref) && ['added', 'filled'].includes(r.result)).length;
  return { ...structuredClone(plan.receipt), stage: 'committed', response: { ...structuredClone(plan.response), status: 'committed', items, totals, applied_count: plan.response.applied_count + applied } };
}
export interface UndoRow { id: string; batchId: string; scheduled: boolean; hasNotes: boolean; referenced: boolean; hasPayment: boolean; changedByOthers: boolean; undone: boolean; fields?: readonly { field: string; before: JsonValue; written: JsonValue; current: JsonValue; locked?: boolean }[] }
export interface UndoPlan { undoableIds: string[]; protectedRows: { id: string; reasons: string[] }[]; noopIds: string[]; fieldRestores: { id: string; field: string; value: JsonValue }[] }
export function planUndo(rows: readonly UndoRow[], batchId: string, canWrite: boolean): UndoPlan {
  if (!canWrite) throw new Error('Permission denied');
  const result: UndoPlan = { undoableIds: [], protectedRows: [], noopIds: [], fieldRestores: [] };
  for (const row of rows.filter(r => r.batchId === batchId)) {
    if (row.undone) { result.noopIds.push(row.id); continue; }
    const reasons = ([['scheduled', row.scheduled], ['has_notes', row.hasNotes], ['referenced', row.referenced], ['has_payment', row.hasPayment], ['changed_by_others', row.changedByOthers]] as const).filter(([, flag]) => flag).map(([reason]) => String(reason));
    if (row.fields?.some(f => f.locked || canonical(f.current) !== canonical(f.written))) reasons.push('field_changed_or_locked');
    if (reasons.length) result.protectedRows.push({ id: row.id, reasons });
    else { result.undoableIds.push(row.id); for (const f of row.fields ?? []) result.fieldRestores.push({ id: row.id, field: f.field, value: structuredClone(f.before) }); }
  }
  return result;
}
export function applyUndoPlan(rows: readonly UndoRow[], plan: UndoPlan, canWrite: boolean): UndoRow[] {
  if (!canWrite) throw new Error('Permission denied');
  const fresh = planUndo(rows, rows.find(r => plan.undoableIds.includes(r.id))?.batchId ?? '', true);
  if (plan.undoableIds.some(id => !fresh.undoableIds.includes(id) && !rows.some(r => r.id === id && r.undone))) throw new Error('Undo preview invalidated');
  return rows.map(row => plan.undoableIds.includes(row.id) ? { ...row, undone: true, fields: row.fields?.map(f => ({ ...f, current: structuredClone(f.before) })) } : { ...row });
}
