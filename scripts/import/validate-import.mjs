#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { importLimits, parseImport, planImport, resultStatuses } from '../../lib/domain/import-contract.ts';

export function jsonPointer(path) {
  if (path === '$') return '';
  return '/' + path.replace(/^\$\.?/, '').replace(/\[(\d+)\]/g, '.$1').split('.').map(p => p.replace(/~/g, '~0').replace(/\//g, '~1')).join('/');
}
export function validateFile(file) {
  // Reject oversized input before reading it. Never load environment/config files.
  if (/^\.env/i.test(file.split(/[\\/]/).at(-1)) || !file.endsWith('.json')) throw new Error('Only explicit .json input files are accepted');
  if (statSync(file).size > importLimits.bytes) return { ok: false, errors: [{ pointer: '', reason: 'size_limit' }] };
  const validation = parseImport(readFileSync(file, 'utf8'));
  if (!validation.ok) return { ok: false, errors: validation.issues.map(i => ({ pointer: jsonPointer(i.path), reason: i.reason })) };
  const request = { ...validation.request, mode: 'preview' };
  // Empty synthetic state: no lists, plans or members. File contents grant no authority.
  const plan = planImport(request, {
    actorMemberId: 'demo-cli-actor', canWrite: true, allowedTargets: [request.target],
    scopes: [{ target: request.target, listIds: [], planIds: [], memberIds: [] }],
    canFillSharedPlaces: false, allowPersonalPreferences: request.target.type === 'personal',
  }, { now: '2026-12-25T00:00:00Z', version: 'demo-empty-v1', places: [] });
  return {
    ok: true, state: 'EMPTY_SYNTHETIC_PREVIEW', input_mode: validation.request.mode,
    planning_mode: 'preview', applied_count: 0,
    items: plan.response.items.map(i => ({ client_ref: i.client_ref, result: i.result, reasons: i.conflict_reasons })),
    totals: Object.fromEntries(resultStatuses.map(s => [s, plan.response.totals[s]])),
  };
}
export function main(args) {
  if (args.length !== 1) { process.stderr.write('Usage: node scripts/import/validate-import.mjs <file.json>\n'); return 2; }
  try {
    const result = validateFile(args[0]);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return result.ok ? 0 : 1;
  } catch {
    process.stderr.write('Unable to read JSON input (check path, extension and permissions).\n');
    return 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
