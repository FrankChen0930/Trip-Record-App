import { payloadKeys, importKinds, importLimits } from '../../lib/domain/import-contract.ts';
import { placeCategories } from '../../lib/domain/place.ts';
import { sourcePlatforms } from '../../lib/domain/sources.ts';
import { currencyExponents } from '../../lib/domain/money.ts';

// This declarative projection is also checked against the published artifact.
export function buildSchema() {
  const string = { type: 'string', maxLength: importLimits.text };
  const nonblank = { ...string, pattern: '\\S' };
  const enumeration = values => ({ type: 'string', enum: values });
  const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false, maxProperties: 100 });
  const array = (items, extra = {}) => ({ type: 'array', items, maxItems: 500, ...extra });
  const strings = array(nonblank);
  const date = { ...string, format: 'date', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
  const timezone = { ...nonblank, format: 'iana-timezone' };
  const url = { ...string, format: 'credential-free-https' };
  const currency = enumeration(Object.keys(currencyExponents));
  const datetime = object({ date, time: { ...string, pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }, timezone }, ['date', 'timezone']);
  const money = object({ amount_minor: { ...string, pattern: '^\\d+$' }, currency, unit: enumeration(['person', 'item', 'night', 'person_night', 'group']) }, ['amount_minor', 'currency']);
  const destination = object({ country: string, city: string, timezone, currency, start_date: date, end_date: date });
  function field(key, kind) {
    if (['start', 'end', 'departure', 'arrival', 'check_in', 'check_out'].includes(key)) return kind === 'flight' ? { ...datetime, required: ['date', 'time', 'timezone'] } : datetime;
    if (['estimated_cost', 'amount', 'budget'].includes(key)) return money;
    if (key === 'map_ids') return object(Object.fromEntries(['google', 'naver', 'kakao', 'osm'].map(k => [k, nonblank])));
    if (key === 'lat' || key === 'lng') return { type: 'number', minimum: key === 'lat' ? -90 : -180, maximum: key === 'lat' ? 90 : 180 };
    if (key === 'date' || key.endsWith('_date')) return date;
    if (key === 'timezone') return timezone;
    if (key === 'currency') return currency;
    if (key === 'url' || key === 'website') return url;
    if (['participants', 'list_ids', 'tags', 'interests', 'avoid'].includes(key)) return strings;
    if (key === 'destinations') return array(destination);
    if (['done', 'must_schedule', 'backup', 'backup_selected', 'reservation_required'].includes(key)) return { type: 'boolean' };
    if (['quantity', 'rooms', 'free_time_minutes'].includes(key)) return { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
    if (key === 'category' && ['place', 'favorite', 'candidate'].includes(kind)) return enumeration([...placeCategories]);
    if (key === 'constraint') return enumeration(['fixed_time', 'fixed_date', 'preferred_slot', 'flexible', 'must_schedule']);
    return string;
  }
  const source = object({ platform: enumeration([...sourcePlatforms]), url, title: string, provider: string, obtained_on: date, last_verified_on: date, checked_on: date, visibility: enumeration(['public', 'personal', 'group', 'trip']), field: nonblank, status: enumeration(['estimate', 'verified', 'unconfirmed']), description: string, cited_source_refs: strings }, ['platform', 'obtained_on', 'visibility', 'field']);
  const variants = importKinds.map(kind => {
    const required = kind === 'flight' ? ['departure', 'arrival'] : kind === 'itinerary' ? ['date'] : [];
    const payload = object(Object.fromEntries(payloadKeys[kind].map(key => [key, field(key, kind)])), required);
    if (['place', 'favorite', 'candidate'].includes(kind)) payload.anyOf = ['name_zh', 'name_local', 'name_en', 'url', 'place_ref'].filter(key => payloadKeys[kind].includes(key)).map(key => ({ required: [key], properties: { [key]: nonblank } }));
    return object({ client_ref: nonblank, kind: { const: kind }, payload, sources: array(source), depends_on: { ...strings, uniqueItems: true }, intent: enumeration(['discuss', 'want', 'must', 'backup', 'rejected']) }, ['client_ref', 'kind', 'payload', 'sources', 'depends_on']);
  });
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://example.org/trip-record/import/1.0/schema',
    title: 'Trip Record AI Import 1.0',
    $comment: 'Structural schema plus required semantic profile x-import-contract. Standard JSON Schema alone cannot express dependency graphs, calendar validity, DST/order or serialized byte/depth limits. Use validateImport for complete acceptance equivalence.',
    'x-import-contract': { validator: 'lib/domain/import-contract.ts#validateImport', limits: importLimits, rules: ['unique client_ref', 'acyclic known depends_on', 'place_ref/item_ref require dependency', 'calendar dates and IANA zones', 'endpoint order and DST gap/fold', 'start_date <= end_date', 'UTF-8 size and depth limits'] },
    ...object({ schema_version: { const: '1.0' }, synthetic: { type: 'boolean' }, request_id: { ...nonblank, maxLength: 128 }, mode: enumeration(['direct', 'preview', 'mixed']), target: object({ type: enumeration(['trip', 'group', 'personal']), id: nonblank }, ['type', 'id']), items: array({ oneOf: variants }, { minItems: 1 }) }, ['schema_version', 'request_id', 'mode', 'target', 'items']),
  };
}
