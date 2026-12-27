// Database tests on real PostgreSQL 17 (the Supabase image already used by the local stack).
// Disposable containers: loopback only, memory-backed, removed on exit. Never touches layer B/C.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { entry, run, root } from './common.mjs';
const wait = ms => new Promise(r => setTimeout(r, ms));
export async function main(only = process.argv.slice(2)) {
  const image = run('docker', ['images', '--format', '{{.Repository}}:{{.Tag}}']).split('\n').find(i => /supabase\/postgres:17\./.test(i));
  if (!image) throw new Error('LOCAL_POSTGRES_IMAGE_MISSING');
  let files = readdirSync(join(root, 'tests/db')).filter(f => f.endsWith('.test.mjs') && f !== 'local-upgrade.test.mjs');
  if (only.length) files = files.filter(f => only.some(o => f.includes(o)));
  const queue = [...files], totals = { pass: 0, fail: 0 }, names = [], password = randomBytes(18).toString('hex');
  // Roles are server-wide, so each worker gets its own server and runs its files one at a time.
  // Workers 1–3 use 55661–55663: within the disposable guard, clear of layer p (55620–55629).
  const worker = async n => {
    const name = `trip-record-pgtest-${process.pid}-${n}`, port = 55660 + n;
    names.push(name);
    run('docker', ['run', '-d', '--rm', '--name', name, '--label', 'trip-record=pgtest', '--memory', '1g', '--tmpfs', '/var/lib/postgresql/data:size=900m', '-e', 'POSTGRES_PASSWORD', '-p', `127.0.0.1:${port}:5432`, image], { env: { ...process.env, POSTGRES_PASSWORD: password } });
    const { default: pg } = await import('pg');
    const url = `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
    for (let ok = 0, i = 0; ok < 3; i++) {
      if (i > 90) throw new Error('LOCAL_PGTEST_START');
      const c = new pg.Client({ connectionString: url }); c.on('error', () => {});
      try { await c.connect(); await c.query('select 1'); ok++; } catch { ok = 0; } finally { await c.end().catch(() => {}); }
      await wait(500);
    }
    for (let file; (file = queue.shift());) {
      const output = await new Promise(resolve => {
        const child = spawn(process.execPath, ['--experimental-strip-types', '--test', '--test-reporter=tap', join('tests/db', file)], { cwd: root, env: { ...process.env, DB_TEST_URL: url, DB_TEST_DISPOSABLE: '1' } });
        let text = ''; child.stdout.on('data', d => text += d); child.stderr.on('data', d => text += d); child.on('close', () => resolve(text));
      });
      const count = key => Number(output.match(new RegExp(`^# ${key} (\\d+)`, 'm'))?.[1] ?? 0);
      totals.pass += count('pass'); totals.fail += count('fail') || (/^# pass/m.test(output) ? 0 : 1);
      console.log(`${count('fail') || !/^# pass/m.test(output) ? 'FAIL' : 'PASS'} ${file} pass=${count('pass')} fail=${count('fail')}`);
      const lines = output.split('\n');
      lines.forEach((l, i) => { if (/^\s*not ok /.test(l)) console.log('  ' + l.trim().slice(0, 160) + ' | ' + (lines.slice(i, i + 25).find(x => /^\s*error: /.test(x)) ?? '').trim().slice(0, 200)); });
    }
  };
  try { await Promise.all([1, 2, 3].slice(0, Math.min(3, files.length)).map(worker)); }
  finally { for (const name of names) try { run('docker', ['stop', '-t', '1', name]); } catch { /* already gone */ } }
  console.log(`${totals.fail ? 'FAIL' : 'PASS'} REAL_POSTGRES_17 pass=${totals.pass} fail=${totals.fail}`);
  if (totals.fail) process.exitCode = 1;
}
entry({ url: import.meta.url, run: () => main() });
