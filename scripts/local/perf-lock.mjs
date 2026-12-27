/** One cooperative lock for p builds, rounds, profiles and existing E2E jobs. */
import { spawn } from 'node:child_process';
export const heavyLock = '/tmp/trip-e2e.lock';
export async function withPerfLock(operation) {
  const child = spawn('flock', ['--nonblock', heavyLock, 'sh', '-c', 'printf READY; cat >/dev/null'], { stdio: ['pipe', 'pipe', 'ignore'] });
  let released = false;
  const exited = new Promise(resolve => child.once('exit', resolve));
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.once('data', chunk => chunk.toString() === 'READY' ? resolve() : reject(new Error('LOCAL_PERF_LOCK')));
    child.once('exit', () => { if (!released) reject(new Error('LOCAL_PERF_HEAVY_JOB_LOCKED')); });
  });
  try { return await operation(); }
  finally { released = true; child.stdin.end(); await exited; }
}
