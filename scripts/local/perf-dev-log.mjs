/** Coordinator-only fixed next dev launcher with bounded per-round output. */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { entry, root, run } from './common.mjs';
import { boundedWriter } from './perf-sampler.mjs';
import { evidenceText } from '../import/p4a2-evidence.mjs';
import { diagnosticMode, roundPlan } from '../import/p4a2-plan.mjs';
export const devCommand = ['scripts/local/perf-layer.mjs', '--layer', 'p', 'app'];
export function assertDevMarker(marker, output, sha) {
  if (marker.mode !== diagnosticMode || marker.root !== root || marker.output !== resolve(output) || marker.sha !== sha ||
      JSON.stringify(marker.command) !== JSON.stringify(devCommand) || !Number.isInteger(marker.pid)) throw new Error('LOCAL_PERF_DEV_SERVER_PROOF');
  process.kill(marker.pid, 0);
}
export async function launchDev(output) {
  output = resolve(output); mkdirSync(output, { recursive: true, mode: 0o700 });
  const marker = join(output, 'dev-server.json');
  if (existsSync(marker)) throw new Error('LOCAL_PERF_DEV_SERVER_MARKER_EXISTS');
  const startup = boundedWriter(join(output, 'next-dev-startup.jsonl'), 1024 * 1024), writers = new Map();
  const child = spawn(process.execPath, devCommand, { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  const write = stream => data => {
    const row = { at: new Date().toISOString(), mode: diagnosticMode, stream, ...evidenceText(data.toString(), 8192) };
    const active = join(output, 'active-round.json');
    if (existsSync(active)) {
      const { round } = JSON.parse(readFileSync(active, 'utf8'));
      if (!roundPlan(diagnosticMode).some(r => r.id === round)) throw new Error('LOCAL_PERF_DEV_LOG_ROUND');
      if (!writers.has(round)) writers.set(round, boundedWriter(join(output, round, 'next-dev.jsonl'), 1024 * 1024));
      writers.get(round)(row);
    } else startup(row);
    // Coordinator sees only sanitized, bounded output too.
    process.stdout.write(row.text);
  };
  child.stdout.on('data', write('stdout')); child.stderr.on('data', write('stderr'));
  writeFileSync(marker, JSON.stringify({ mode: diagnosticMode, root, output, sha: run('git', ['rev-parse', 'HEAD']).trim(), pid: child.pid, command: devCommand }) + '\n', { flag: 'wx', mode: 0o600 });
  const signal = () => child.kill('SIGTERM');
  process.once('SIGINT', signal); process.once('SIGTERM', signal);
  try { process.exitCode = await new Promise((resolveCode, reject) => { child.once('error', reject); child.once('exit', code => resolveCode(code ?? 1)); }); }
  finally { process.removeListener('SIGINT', signal); process.removeListener('SIGTERM', signal); unlinkSync(marker); }
}
entry({ url: import.meta.url, run: () => {
  if (process.argv.length !== 4 || process.argv[2] !== '--out') throw new Error('LOCAL_PERF_ARGUMENTS');
  return launchDev(process.argv[3]);
} });
