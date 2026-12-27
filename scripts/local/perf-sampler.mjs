/** Bounded, non-overlapping ~1s resource samples; p socket admin, no query text. */
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { toolEnv } from './common.mjs';
import { profilingCommand } from './perf-sql.mjs';
export const sampleCap = 4 * 1024 * 1024;
export function boundedWriter(file, cap = sampleCap) {
  writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
  let bytes = 0, capped = false;
  return value => {
    if (capped) return false;
    const line = JSON.stringify(value) + '\n', size = Buffer.byteLength(line);
    if (bytes + size > cap - 128) {
      appendFileSync(file, '{"sampling":"capped"}\n'); capped = true; return false;
    }
    appendFileSync(file, line); bytes += size; return true;
  };
}
export function diskCounters(text) {
  return Object.fromEntries(text.trim().split('\n').filter(Boolean).map(line => {
    const a = line.trim().split(/\s+/);
    return [a[2], { read_bytes: Number(a[5]) * 512, write_bytes: Number(a[9]) * 512, io_ms: Number(a[12]) }];
  }));
}
export function diskDelta(before, after) {
  return Object.fromEntries(Object.entries(after).filter(([key]) => before[key]).map(([key, values]) => [key,
    Object.fromEntries(Object.entries(values).map(([field, value]) => [field, value >= before[key][field] ? value - before[key][field] : null]))]));
}
const resourceSQL = `begin read only;
 do $identity$ begin if current_user<>'supabase_admin' or not (select rolsuper from pg_roles where rolname=current_user)
 then raise exception 'LOCAL_PERF_PROFILE_ADMIN_REQUIRED'; end if; end $identity$;
 select json_build_object('activity',(select coalesce(json_agg(t),'[]') from
 (select state,wait_event_type,wait_event,count(*) from pg_stat_activity where datname='postgres' and pid<>pg_backend_pid() group by 1,2,3) t),
 'locks',(select coalesce(json_agg(t),'[]') from (select locktype,mode,granted,count(*) from pg_locks group by 1,2,3) t)); commit;`;
export function samplerCommand(names) {
  if (!names.length || names.some(n => !/^supabase_[a-z0-9_]+_trip-record-local-p$/.test(n))) throw new Error('LOCAL_PERF_SAMPLE_TARGET');
  return ['stats', '--no-stream', '--format', '{{json .}}', ...names];
}
async function command(args, input) {
  return new Promise(resolve => {
    const child = spawn('docker', args, { env: toolEnv(), stdio: ['pipe', 'pipe', 'ignore'] });
    let text = '', overflow = false;
    const timer = setTimeout(() => child.kill('SIGKILL'), 2500);
    child.stdout.on('data', b => { if (text.length + b.length > 128 * 1024) { overflow = true; child.kill('SIGKILL'); } else text += b; });
    child.on('error', () => { clearTimeout(timer); resolve({ outcome: 'unavailable' }); });
    child.on('exit', code => { clearTimeout(timer); resolve(code === 0 && !overflow ? { outcome: 'success', text } : { outcome: 'unavailable' }); });
    child.stdin.on('error', () => {}); child.stdin.end(input);
  });
}
export async function startSampler(file, names, mode = 'production') {
  const write = boundedWriter(file), stats = samplerCommand(names);
  const admin = profilingCommand('profile-on').args; // Exact same p container/socket/user; SQL is read-only.
  let intervalStarted = new Date().toISOString();
  let stopped = false, previous = diskCounters(readFileSync('/proc/diskstats', 'utf8')), pending;
  const sample = async () => {
    const started = Date.now(), disks = diskCounters(readFileSync('/proc/diskstats', 'utf8'));
    const [containers, database] = await Promise.all([command(stats), command(admin, resourceSQL)]);
    const row = { mode, interval_started_at: intervalStarted, at: new Date(started).toISOString(), elapsed_ms: Date.now() - started,
      loadavg: readFileSync('/proc/loadavg', 'utf8').trim(),
      memory: Object.fromEntries(readFileSync('/proc/meminfo', 'utf8').split('\n').filter(l => /^(MemTotal|MemAvailable|SwapTotal|SwapFree):/.test(l)).map(l => l.split(/:\s*/))),
      disk_delta: diskDelta(previous, disks), containers, database };
    previous = disks; intervalStarted = new Date(started).toISOString();
    return write(row);
  };
  const loop = async () => {
    while (!stopped) {
      const started = Date.now();
      try { if (!await sample()) break; } catch { write({ at: new Date().toISOString(), sampling: 'unavailable' }); }
      if (!stopped) await new Promise(resolve => setTimeout(resolve, Math.max(0, 1000 - (Date.now() - started))));
    }
  };
  pending = loop();
  return async () => { stopped = true; await pending; };
}

// Export only query metadata; PostgREST SQL can contain tokens/parameters.
// Names identify the outer statement, not an unobserved nested PL/pgSQL frame.
export const activityFunctionPattern = '(app_import_[a-z_]+)"?[[:space:]]*\\(';
export const activitySQL = `begin read only;
 do $identity$ begin if current_user<>'supabase_admin' or not (select rolsuper from pg_roles where rolname=current_user)
 then raise exception 'LOCAL_PERF_PROFILE_ADMIN_REQUIRED'; end if; end $identity$;
 select coalesce(json_agg(t),'[]') from (select pid,query_start,state,wait_event_type,wait_event,
   (select coalesce(json_agg(distinct m[1]),'[]') from regexp_matches(query,'${activityFunctionPattern}', 'g') m) as functions
   from pg_stat_activity where datname='postgres' and pid<>pg_backend_pid() and state='active') t;
 commit;`;
export async function startActivitySampler(file) {
  const write = boundedWriter(file), admin = profilingCommand('profile-off').args;
  let stopped = false;
  const pending = (async () => {
    while (!stopped) {
      const started = Date.now();
      const result = await command(admin, activitySQL);
      let activity = null;
      try { if (result.outcome === 'success') activity = JSON.parse(result.text.trim()); } catch { /* Explicit unavailable evidence. */ }
      if (!write({ mode: 'development-diagnostic', at: new Date(started).toISOString(), elapsed_ms: Date.now() - started,
        outcome: activity === null ? 'unavailable' : 'success', activity })) break;
      if (!stopped) await new Promise(resolve => setTimeout(resolve, Math.max(0, 250 - (Date.now() - started))));
    }
  })();
  return async () => { stopped = true; await pending; };
}
