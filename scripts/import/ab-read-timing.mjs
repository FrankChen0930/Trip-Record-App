/** Read effective values and provenance in the same backend/transaction as timing. */
export const timingSettingsSQL = `
select wanted.name, current_setting(wanted.name, true) as value, settings.source
from (values ('statement_timeout'), ('auto_explain.log_min_duration'),
 ('auto_explain.log_analyze'), ('auto_explain.log_nested_statements')) wanted(name)
left join pg_settings settings on settings.name = wanted.name`;

// current_setting renders duration units; a bare value for these GUCs means ms.
export function durationMs(value) {
 if (typeof value !== 'string') return null;
 const match = /^(-?\d+(?:\.\d+)?)\s*(ms|s|min)?$/.exec(value.trim());
 if (!match) return null;
 const ms = Number(match[1]) * ({ms:1,s:1000,min:60000}[match[2] ?? 'ms']);
 return Number.isFinite(ms) ? ms : null;
}

export function timingSettingsSafe(rows) {
 const names = ['statement_timeout', 'auto_explain.log_min_duration',
  'auto_explain.log_analyze', 'auto_explain.log_nested_statements'];
 if (rows.length !== names.length || names.some(name => rows.filter(row => row.name === name).length !== 1)) return false;
 const settings = Object.fromEntries(rows.map(row => [row.name, row]));
 const timeout = durationMs(settings.statement_timeout.value);
 // Preserve the authenticated transaction's fixed 8-second bound.
 if (timeout !== 8000) return false;
 for (const name of names.slice(2)) {
  const {value} = settings[name];
  // Also refuse server-enabled instrumentation: it can add timing overhead.
  if (value !== null && value !== 'off') return false;
 }
 const {value, source} = settings['auto_explain.log_min_duration'];
 if (value === null) return source === null;
 // Never accept session/user/database overrides, even when apparently disabled.
 if (source !== 'configuration file' && source !== 'default') return false;
 const threshold = durationMs(value);
 return threshold === -1 || (threshold !== null && threshold > timeout);
}
