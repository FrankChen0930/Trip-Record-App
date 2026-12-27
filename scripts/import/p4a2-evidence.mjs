import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { deepStrictEqual } from 'node:assert';

// Sort object keys only for diagnostic fingerprints. Equality always compares
// the original objects, with every field and exact string intact.
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const fingerprint = value => {
  const bytes = Buffer.from(JSON.stringify(canonical(value)) ?? 'undefined');
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
};
/** Separate full receipt/snapshot fingerprints; at most 12 differing paths,
 * never the source text, IDs, or arbitrary dynamic object keys. */
export function receiptEvidence(source, value, expected) {
  const differences = [];
  const fields = new Set('pending item payload after before name_zh name_local name_en description digest createdIds updatedIds warnings committed appliedHashes sources counts target batchId actorId requestId at client_ref classification reasons'.split(' '));
  const visit = (a, b, path = '') => {
    if (isDeepStrictEqual(a, b) || differences.length >= 12) return;
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const label = fields.has(key) || (Array.isArray(a) && /^\d+$/.test(key)) ? key : '[key]';
        visit(a[key], b[key], `${path}/${label}`);
      }
    } else differences.push({ path, expected: fingerprint(a), received: fingerprint(b) });
  };
  if (expected !== undefined) visit(expected, value);
  return { source, ...fingerprint(value), ...(expected === undefined ? {} : { equal: isDeepStrictEqual(value, expected), differences }) };
}
/** Full deep equality, with a value-free failure message for public evidence. */
export function assertReceiptEqual(received, expected) {
  try { deepStrictEqual(received, expected); }
  catch { throw new Error('LOCAL_PERF_RECEIPT_MISMATCH ' + JSON.stringify(receiptEvidence('comparison', received, expected))); }
}
/** Safe, bounded diagnostic evidence. Never persist request bodies or query text. */
export function evidenceText(value, cap = 2048) {
  const text = String(value ?? '').replace(/eyJ[A-Za-z0-9_.-]*/g, '[JWT]')
    .replace(/(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+@/gi, '$1[REDACTED]@')
    .replace(/Bearer\s+[^\s"',;]+/gi, 'Bearer [REDACTED]')
    .replace(/(["']?(?:access_token|refresh_token|password|passwd|secret|token|authorization|apikey)["']?\s*[=:]\s*)(?:["'][^"'\r\n]*["']|[^\s,;]+)/gi, '$1[REDACTED]')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
  let result = '';
  for (const char of text) { if (Buffer.byteLength(result + char) > cap) break; result += char; }
  return { text: result, truncated: result !== text, bytes: Buffer.byteLength(result) };
}
export function overlappingSamples(row, stage, samples) {
  const start = Date.parse(row[`${stage}_started_at`]), end = Date.parse(row[`${stage}_ended_at`]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
  return samples.filter(s => {
    const at = Date.parse(s.interval_started_at ?? s.at), until = Date.parse(s.at) + (s.elapsed_ms ?? 0);
    return at <= end && until >= start;
  });
}
export function resourceEvidence(sample) {
  if (!sample.containers) return sample;
  let containers = null, database = null;
  try { if (sample.containers.outcome === 'success') containers = sample.containers.text.trim().split('\n').filter(Boolean).map(line => {
    const c = JSON.parse(line);
    return { name: c.Name, cpu_percent: c.CPUPerc, memory: c.MemUsage, memory_percent: c.MemPerc, block_io: c.BlockIO };
  }); } catch { /* Unavailable, never invented zeros. */ }
  try { if (sample.database?.outcome === 'success') database = JSON.parse(sample.database.text); } catch { /* Unavailable. */ }
  return { mode: sample.mode, at: sample.at, interval_started_at: sample.interval_started_at, elapsed_ms: sample.elapsed_ms,
    containers, loadavg: sample.loadavg, memory: sample.memory, disk_delta: sample.disk_delta, database };
}
export function stageEvidence(row, stage, samples) {
  const overlap = overlappingSamples(row, stage, samples);
  const db = overlap.flatMap(s => s.activity ?? []);
  return { mode: row.mode, round: row.round, device: row.device, run: row.run, stage,
    error_code: row[`${stage}_error_code`], error_message: row[`${stage}_error_message`],
    setup_outcome: row.setup_outcome, setup_error_code: row.setup_error_code, cleanup_outcome: row.cleanup_outcome,
    outcome: row[`${stage}_outcome`], ms: row[`${stage}_ms`], attribution: 'unknown',
    // Correlation is evidence, not proof of causality. Preserve timestamps/scope.
    observed_functions: [...new Set(db.flatMap(a => a.functions ?? []))],
    timeout_candidates: row[`${stage}_outcome`] === 'timeout' ? overlap.flatMap(s => (s.activity ?? [])
      .filter(a => Number.isFinite(Date.parse(a.query_start)) && Date.parse(s.at) - Date.parse(a.query_start) >= 7500)
      .map(a => ({ at: s.at, ...a, interpretation: 'observed near 8s; cancellation not directly observed' }))) : [],
    nested_function: 'unknown', samples: overlap.map(resourceEvidence) };
}

export function snapshotDiff(before, after) {
  return Object.fromEntries(Object.keys(before).map(key => [key, {
    unchanged: isDeepStrictEqual(before[key], after[key]),
    before_count: Array.isArray(before[key]) ? before[key].length : null,
    after_count: Array.isArray(after[key]) ? after[key].length : null,
  }]));
}

/** Keep the assertion diff, with a UTF-8 byte cap independent of CSV summaries. */
export function assertionEvidence(error) {
  return evidenceText(error instanceof Error ? error.message : String(error), 8192);
}
/** Always attempt every independent check, then fail if any failed.
 * @param {() => unknown | Promise<unknown>} receipt
 * @param {() => unknown | Promise<unknown>} database
 * @param {(result: {check: string, outcome: string, error?: ReturnType<typeof assertionEvidence>}) => void} record
 * @param {(() => unknown | Promise<unknown>)} [history]
 */
export async function verifyReplay(receipt, database, record, history) {
  const errors = [];
  for (const [check, verify] of [['receipt', receipt], ['database', database], ...(history ? [['history', history]] : [])]) {
    try { await verify(); record({ check, outcome: 'success' }); }
    catch (error) {
      errors.push(error);
      record({ check, outcome: 'failure', error: assertionEvidence(error) });
    }
  }
  if (errors.length) throw errors[0]; // Both full diffs already recorded separately.
}
