/** Pure plan and evidence formatting. Never infer writes from a UI/HTTP result. */
export const devices = ['desktop-chromium', 'mobile-pixel'];
export const diagnosticMode = 'development-diagnostic';
export function roundPlan(mode = 'production') {
  if (!['production', diagnosticMode].includes(mode)) throw new Error('LOCAL_PERF_MODE');
  const plan = [5, 15, 50, 200, 200, 200].map((size, i) => ({
    id: `${size}-r${size === 200 ? i - 2 : 1}`, size, attempts: 6,
    devices: size === 200 && i === 4 ? [...devices].reverse() : [...devices],
  }));
  return mode === diagnosticMode ? plan.filter(r => r.size === 200) : plan;
}
// Explicit opt-in IDs; never added to the reviewed/production matrix.
export const readDigests = Object.freeze({ A: 'e47f7a2468fab08224dcfaf302bad3af', B: '7abf1fb0324e2c5c0ea49f4d31851ad8' });
export function p4bRounds() {
  return [50, 200].flatMap(size => ['clean', 'after'].map(condition => ({
    id: `p4b-${size}-${condition}`, size, attempts: 6, devices: ['desktop-chromium'],
    variant: 'B', scenario: 'separate', priorImports: condition === 'after' ? 5 : 0,
  }))).concat([{ id: 'p4b-flow', size: 50, attempts: 6, devices: ['desktop-chromium'], variant: 'B', scenario: 'flow', priorImports: 0 }]);
}
export function roundVariant(round) { return getRound(round.id, round.mode ?? 'production').variant ?? 'A'; }
export function assertRoundDigest(round, digest) {
  if (digest !== readDigests[roundVariant(round)]) throw new Error('LOCAL_PERF_SQL_VARIANT_REQUIRED');
  return digest;
}
export function requiredStages(round) {
  return round.scenario === 'flow' ? ['preview', 'confirm', 'resend'] : stages;
}
/** @returns {{id:string,size:number,attempts:number,devices:string[],variant?:string,scenario?:string,priorImports?:number}} */
export function getRound(id, mode = 'production') {
  if (mode === diagnosticMode) {
    const trial = p4bRounds().find(r => r.id === id);
    if (trial) return trial;
  }
  if (mode === diagnosticMode && ['50-resend', '200-resend'].includes(id)) {
    return { id, size: id === '50-resend' ? 50 : 200, attempts: 6, devices: ['desktop-chromium'] };
  }
  const round = roundPlan(mode).find(r => r.id === id);
  if (!round) throw new Error('LOCAL_PERF_ROUND');
  return round;
}
export function assertRoundTarget(env) {
  if (env.PERF_MODE === diagnosticMode) {
    if (env.LOCAL_LAYER !== 'p' || env.LOCAL_APP_URL !== 'http://127.0.0.1:3200') throw new Error('LOCAL_PERF_DIAGNOSTIC_TARGET');
    return;
  }
  if (env.LOCAL_LAYER !== 'p' || env.LOCAL_APP_URL !== 'http://127.0.0.1:3200' || env.PERF_MODE !== 'production') throw new Error('LOCAL_PERF_PRODUCTION_TARGET');
}
export function assertProductionBackend(enabled) {
  if (enabled !== true) throw new Error('LOCAL_PERF_PRODUCTION_IMPORT_USES_MOCK');
}
export const stages = ['preview', 'confirm_preview', 'confirm', 'resend'];
/**
 * @typedef {Record<string, string|number|boolean|null> & {round:string,size:number,device:string,engine:string,run:number,warm:boolean,browser_rpc_count:number,browser_response_bytes:number,browser_rpc_response_bytes:number,action_count:number}} PerfAttempt
 * @returns {PerfAttempt}
 */
export function newAttempt(round, device, run, engine = 'browser') {
  return { mode: round.mode ?? 'production', variant: roundVariant(round), scenario: round.scenario ?? 'separate', prior_imports: round.priorImports ?? 0, confirm_preview_applicable: round.scenario !== 'flow', round: round.id, size: round.size, device, engine, run, warm: run > 0, started_at: null, ended_at: null,
    ...Object.fromEntries(stages.flatMap(stage => [[`${stage}_outcome`, 'not_reached'], [`${stage}_ms`, null], [`${stage}_http_ms`, null], [`${stage}_http_outcome`, 'not_reached'], [`${stage}_error_code`, ''], [`${stage}_error_message`, ''], [`${stage}_started_at`, null], [`${stage}_ended_at`, null], [`${stage}_action_request_count`, 0], [`${stage}_http_observed_ms`, null]])),
    preview_trip: null, confirm_trip: null, preview_volume: null, confirm_volume: null, after_confirm_volume: null,
    read_prior_imports_completed: null, write_prior_imports_completed: null, prosrc_md5_before: null, prosrc_md5_after: null,
    resend_receipt_outcome: 'not_reached', resend_database_outcome: 'not_reached', resend_history_outcome: 'not_reached', receipt_transport: engine === 'browser' ? 'route-fetch-buffer' : 'not_applicable',
    cleanup_outcome: 'not_reached', cleanup_error_code: '', cleanup_error_message: '', setup_outcome: 'not_reached', setup_error_code: '', setup_error_message: '',
    browser_rpc_count: 0, browser_rpc_response_bytes: 0, browser_response_bytes: 0, action_count: 0,
    network_size_unavailable: false, server_rpc_count: null, server_rpc_scope: 'not_observable_from_browser', write_diff: null, replay_diff: null };
}
export function summarizeAttempts(rows) {
  const out = [], browser = rows[0]?.engine === 'browser';
  const metrics = stages.map(stage => ({ stage, key: stage, metric: browser ? stage === 'resend' ? 'resend_http' : 'click_to_visible' : 'service' }));
  if (browser) for (const stage of stages.filter(s => s !== 'resend')) metrics.push({ stage, key: stage + '_http', metric: 'server_action_http' });
  if (rows[0] && Object.hasOwn(rows[0], 'direct_read_outcome')) for (const stage of ['direct_read', 'preview_prepare', 'confirm_prepare', 'apply']) metrics.push({ stage, key: stage, metric: 'rpc' });
  // Each span is independent. HTTP is nested in click time; never add them.
  for (const {stage, key, metric} of metrics) for (const warm of [false, true]) {
    const group = rows.filter(r => r.warm === warm);
    const ms = group.filter(r => r[`${key}_outcome`] === 'success' && Number.isFinite(r[`${key}_ms`])).map(r => r[`${key}_ms`]).sort((a, b) => a - b);
    out.push({ mode: rows[0]?.mode, variant: rows[0]?.variant, scenario: rows[0]?.scenario, round: rows[0]?.round, size: rows[0]?.size, device: rows[0]?.device, engine: rows[0]?.engine, stage, metric, warm, applicable: stage !== 'confirm_preview' || rows[0]?.confirm_preview_applicable !== false,
      attempts: group.length, success: group.filter(r => r[`${key}_outcome`] === 'success').length,
      timeout: group.filter(r => r[`${key}_outcome`] === 'timeout').length,
      other: group.filter(r => r[`${key}_outcome`] === 'failure').length,
      not_reached: group.filter(r => r[`${key}_outcome`] === 'not_reached').length,
      median_ms: ms.length ? (ms[Math.floor((ms.length - 1) / 2)] + ms[Math.ceil((ms.length - 1) / 2)]) / 2 : null,
      max_ms: ms.at(-1) ?? null });
  }
  return out;
}
export const csvCell = value => '"' + String(value ?? '').replaceAll('"', '""') + '"';
export function csv(rows, columns = [...new Set(rows.flatMap(row => Object.keys(row)))]) {
  return columns.join(',') + '\n' + rows.map(r => columns.map(c => csvCell(r[c])).join(',')).join('\n') + '\n';
}
export function finishStage(row, stage, timingRows) {
  const visible = timingRows.find(r => r.step === `${stage}_click_to_visible`);
  const http = timingRows.find(r => r.step === `${stage}_server_action_http`);
  if (!visible) return;
  row[`${stage}_outcome`] = visible.outcome;
  row[`${stage}_ms`] = visible.real_pg_ms;
  row[`${stage}_http_ms`] = http?.real_pg_ms ?? null;
  row[`${stage}_http_outcome`] = http?.outcome ?? 'not_reached';
  row[`${stage}_error_code`] = visible.error_code;
  row[`${stage}_error_message`] = visible.error_message;
}
