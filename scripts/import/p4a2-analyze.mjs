/** Join all fixed rounds. Missing observations stay unknown. */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { entry } from '../local/common.mjs';
import { diagnosticMode, roundPlan, stages, summarizeAttempts } from './p4a2-plan.mjs';
import { stageEvidence, overlappingSamples } from './p4a2-evidence.mjs';
const jsonl = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
export function analyze(output) {
  const summaries = [], slow_or_failed = [], missing = [], gaps = [];
  for (const round of roundPlan(diagnosticMode)) {
    const directory = join(output, round.id);
    const samples = [...jsonl(join(directory, 'resources.jsonl')), ...jsonl(join(directory, 'activity.jsonl'))];
    for (const name of ['resources.jsonl', 'activity.jsonl', 'next-dev.jsonl']) {
      const file = join(directory, name);
      if (!existsSync(file)) gaps.push(`${round.id}/${name}:missing`);
      for (const row of jsonl(file)) if (row.sampling || row.outcome === 'unavailable' || row.containers?.outcome === 'unavailable' || row.database?.outcome === 'unavailable' || row.truncated) gaps.push(`${round.id}/${name}:${row.sampling ?? 'unavailable_or_truncated'}`);
    }
    for (const device of round.devices) {
      const file = join(directory, device, `browser-${device}.attempts.json`);
      if (!existsSync(file)) { missing.push(`${round.id}/${device}`); continue; }
      const rows = JSON.parse(readFileSync(file, 'utf8'));
      if (rows.some(r => r.mode !== diagnosticMode)) throw new Error('LOCAL_PERF_ANALYSIS_MODE');
      const runs = rows.map(r => r.run).sort((a,b) => a-b);
      if (JSON.stringify(runs) !== '[0,1,2,3,4,5]') gaps.push(`${round.id}/${device}:attempts_incomplete`);
      summaries.push(...summarizeAttempts(rows));
      const network = jsonl(join(directory, device, `browser-${device}.evidence.jsonl`));
      if (!existsSync(join(directory, device, `browser-${device}.evidence.jsonl`))) gaps.push(`${round.id}/${device}:network_missing`);
      if (network.some(n => n.sampling || n.outcome === 'unavailable' || n.alerts?.some(a => a.truncated))) gaps.push(`${round.id}/${device}:evidence_capped_unavailable_or_truncated`);
      for (const row of rows) for (const stage of stages) {
        if (row[`${stage}_ms`] > 5000 || row[`${stage}_outcome`] !== 'success') {
          const evidence = stageEvidence(row, stage, samples);
          const span = { ...row, [`${stage}_started_at`]: row[`${stage}_started_at`] ?? row.started_at, [`${stage}_ended_at`]: row[`${stage}_ended_at`] ?? row.ended_at };
          slow_or_failed.push({ ...evidence,
            network: network.filter(n => n.run === row.run && n.stage === stage),
            server_output: overlappingSamples(span, stage, jsonl(join(directory, 'next-dev.jsonl'))) });
        }
      }
    }
  }
  return { mode: diagnosticMode, summaries, slow_or_failed, missing, gaps: [...new Set(gaps)], interpretation: 'Correlations only; attribution unknown. Query functions are outer statements; nested functions unknown. Host IO/memory/load include other workloads.' };
}
entry({ url: import.meta.url, run: () => {
  if (process.argv.length !== 4 || process.argv[2] !== '--out') throw new Error('LOCAL_PERF_ARGUMENTS');
  console.log(JSON.stringify(analyze(resolve(process.argv[3])), null, 2));
} });
