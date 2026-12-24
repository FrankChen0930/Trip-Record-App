// Separate from the CLI so readiness and redaction can be tested without Docker.
export const READY_MEANINGS = ['accepting', 'rejecting_or_starting', 'no_response', 'no_attempt'];
export function sanitizeDiagnosticText(value) {
  return String(value ?? '').split(/\r?\n/).slice(-60)
    .map(line => line.slice(0, 2048))
    .filter(line => !/password|secret|key\s*=|token|@|postgres(?:ql)?:\/\/|[a-z]+:\/\/|\b(?:DETAIL|STATEMENT|CONTEXT|COPY)\b/i.test(line))
    .map(line => line.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')).join('\n');
}
export function classifyReadiness(state, logs, fallback = 'SOCKET_NOT_READY') {
  if (state?.OOMKilled) return 'OOM_KILLED';
  if (/permission denied/i.test(logs) && /PGDATA|data directory|\/var\/lib\/postgresql\/data/i.test(logs)) return 'PERMISSION_DENIED_DATA_DIR';
  if (/initdb:.*(?:error|failed)|initdb.*permission denied/i.test(logs)) return 'INITDB_FAILED';
  if (state && (state.Status !== 'running' || !state.Running || state.Restarting)) return 'CONTAINER_EXITED';
  return fallback;
}
export async function waitForPostgres({ docker, container, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)), timeoutMs = 90000 }) {
  const deadline = now() + timeoutMs;
  let consecutive = 0, lastProbe = null, state;
  const result = category => ({ category, state, pg_isready_exit: lastProbe,
    pg_isready_meaning: READY_MEANINGS[lastProbe] ?? 'exec_failed' });
  const call = async args => {
    try { return await docker(args, Math.max(1, Math.min(5000, deadline - now()))); }
    catch { return { status: 127, output: '' }; }
  };
  while (now() < deadline) {
    const inspected = await call(['inspect', '--format', '{{json .State}}', container]);
    if (inspected.status !== 0) return result('EXEC_FAILED');
    try { state = JSON.parse(inspected.output); } catch { return result('EXEC_FAILED'); }
    if (state.OOMKilled || state.Status !== 'running' || !state.Running || state.Restarting) return result(classifyReadiness(state, ''));
    // The init server can accept connections before initialization finishes. PID 1
    // becomes postgres only when the entrypoint execs the final server.
    const finalServer = await call(['exec', '-u', 'postgres', container, 'sh', '-c', 'read -r name < /proc/1/comm; [ "$name" = postgres ]']);
    if (![0, 1].includes(finalServer.status)) return result('EXEC_FAILED');
    if (finalServer.status === 0) {
      const probe = await call(['exec', '-u', 'postgres', container, 'pg_isready', '-h', '/var/run/postgresql', '-U', 'postgres', '-d', 'postgres', '-q']);
      lastProbe = probe.status;
      if (![0, 1, 2, 3].includes(lastProbe)) return result('EXEC_FAILED');
      consecutive = lastProbe === 0 ? consecutive + 1 : 0;
      if (consecutive >= 2) {
        const query = await call(['exec', '-u', 'postgres', container, 'psql', '-h', '/var/run/postgresql', '-U', 'postgres', '-d', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', 'select 1']);
        if (query.status === 0 && query.output.trim() === '1' && now() < deadline) return result('READY');
        if (![0, 1, 2, 3].includes(query.status)) return result('EXEC_FAILED');
        consecutive = 0;
      }
    } else consecutive = 0;
    await sleep(Math.min(1000, Math.max(0, deadline - now())));
  }
  return result(lastProbe === 2 ? 'SOCKET_NOT_READY' : 'TIMEOUT_RUNNING');
}

export function diagnosticSummary(inspect, logs, readiness = {}) {
  const s = inspect.State ?? {};
  const cleanLogs = sanitizeDiagnosticText(logs);
  const started = Date.parse(s.StartedAt), finished = Date.parse(s.FinishedAt);
  return {
    category: classifyReadiness(s, cleanLogs, readiness.category ?? 'SOCKET_NOT_READY'),
    state: { Status: s.Status, ExitCode: s.ExitCode, OOMKilled: s.OOMKilled,
      Error: sanitizeDiagnosticText(s.Error), StartedAt: s.StartedAt, FinishedAt: s.FinishedAt,
      duration_ms: Number.isFinite(started) && Number.isFinite(finished) && finished >= started ? finished - started : null,
      Health: s.Health ? { Status: s.Health.Status, FailingStreak: s.Health.FailingStreak } : null },
    restart_count: inspect.RestartCount,
    image: inspect.Config?.Image,
    // Docker's effective configuration, projected explicitly: never Config.Env,
    // healthcheck output, bind sources, labels, or arbitrary command arguments.
    config: { user: inspect.Config?.User, tmpfs: inspect.HostConfig?.Tmpfs,
      mounts: (inspect.Mounts ?? []).map(m => ({ type: m.Type, destination: m.Destination, rw: m.RW })),
      cap_add: inspect.HostConfig?.CapAdd, cap_drop: inspect.HostConfig?.CapDrop,
      read_only: inspect.HostConfig?.ReadonlyRootfs, memory: inspect.HostConfig?.Memory,
      memory_swap: inspect.HostConfig?.MemorySwap, shm_size: inspect.HostConfig?.ShmSize },
    pg_isready_exit: readiness.pg_isready_exit ?? null,
    pg_isready_meaning: readiness.pg_isready_meaning ?? 'not_run',
    // Existing retained containers may have run a real restore. Keep only fixed
    // startup messages, so even unmarked row values in ERROR lines cannot escape.
    logs: cleanLogs ? cleanLogs.split('\n').map(line => {
      if (/permission denied/i.test(line) && /PGDATA|data directory|\/var\/lib\/postgresql\/data/i.test(line)) return 'Permission denied at PGDATA /var/lib/postgresql/data';
      if (/initdb:.*(?:error|failed)/i.test(line)) return 'initdb: initialization failed';
      if (/permission denied/i.test(line)) return 'Permission denied during startup';
      if (/database system is ready to accept connections/i.test(line)) return 'database system is ready to accept connections';
      if (/database system is starting up/i.test(line)) return 'database system is starting up';
      if (/database system is shut down/i.test(line)) return 'database system is shut down';
      if (/no space left on device/i.test(line)) return 'No space left on device';
      if (/out of memory|cannot allocate memory/i.test(line)) return 'Memory allocation failed';
      if (/could not create.*(?:socket|lock file)/i.test(line)) return 'Could not create socket or lock file';
      if (/could not bind.*(?:socket|address)/i.test(line)) return 'Could not bind socket';
      return '[omitted non-startup diagnostic]';
    }) : [],
  };
}
