import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertSafeDirectory, cli, entry, instance, layerPlan, options, prepareWorkdir, root, run, sql, status } from './common.mjs';
import { preflight } from './local-preflight.mjs';
import { excluded } from './common.mjs';
import { isStrictPrefix, upgrade } from './local-upgrade.mjs';
export function assertBindings(containers) {
  if (!containers.length || containers.some(c => !c.NetworkSettings?.Ports)) throw new Error('LOCAL_BINDING_MISSING');
  for (const container of containers) for (const bindings of Object.values(container.NetworkSettings?.Ports ?? {})) {
    for (const binding of bindings ?? []) if (binding.HostIp !== '127.0.0.1') throw new Error('LOCAL_BINDING_UNSAFE');
  }
}
export async function start(o) {
  const info = instance(o.layer);
  assertSafeDirectory(join(root, '.local-supabase'));
  const plan = await layerPlan(o.layer, o['optional-realtime']);
  const ready = join(info.directory, 'ready.json');
  if (existsSync(ready)) {
    const previous = JSON.parse(readFileSync(ready, 'utf8'));
    const appended = o.layer === 'c' && isStrictPrefix(previous.files, plan);
    if (previous.port !== o.port || (!appended && JSON.stringify(previous.files) !== JSON.stringify(plan))) throw new Error('LOCAL_PLAN_DRIFT_RESET_REQUIRED');
    if (!await preflight(o.layer, o.port, console.log, { resume:true })) throw new Error('LOCAL_PREFLIGHT_BLOCKED');
    prepareWorkdir(o.layer, o.port);
    run(cli, ['start', '--workdir', info.directory, '-x', excluded, '--network-id', info.id], { timeout: 900000 });
    verifyBindings(info);
    if (appended) {
      await upgrade(o);
      return;
    }
    const current = status(o.layer);
    const stored = sql(current.DB_URL, "select value from app_local.installation where key='plan';", { readonly:true }).trim();
    if (stored !== JSON.stringify(plan)) throw new Error('LOCAL_VOLUME_STATE_MISMATCH');
    console.log('PASS LOCAL_RESUMED');
    return;
  }
  if (!await preflight(o.layer, o.port)) throw new Error('LOCAL_PREFLIGHT_BLOCKED');
  prepareWorkdir(o.layer, o.port);
  // Docker bridge default binding avoids publishing the database/API on the LAN.
  try {
    const network = JSON.parse(run('docker', ['network', 'inspect', info.id]));
    if (network[0]?.Options?.['com.docker.network.bridge.host_binding_ipv4'] !== '127.0.0.1') throw new Error('LOCAL_NETWORK_UNSAFE');
  } catch (error) {
    if (error.message === 'LOCAL_NETWORK_UNSAFE') throw error;
    run('docker', ['network', 'create', '--driver', 'bridge', '--opt', 'com.docker.network.bridge.host_binding_ipv4=127.0.0.1', info.id]);
  }
  console.log('LOCAL_START：首次可能下載映像；CLI 輸出保留於記憶體，不輸出金鑰。');
  run(cli, ['start', '--workdir', info.directory, '-x', excluded, '--network-id', info.id], { timeout: 900000 });
  verifyBindings(info);
  const s = status(o.layer);
  // Fail closed on interrupted SQL runs. Recovery requires explicit stop --reset.
  const journal = join(info.directory, 'apply.json');
  if (existsSync(journal)) throw new Error('LOCAL_PARTIAL_APPLY_RESET_REQUIRED');
  const applied = [];
  writeFileSync(journal, JSON.stringify({ applied }), { mode: 0o600 });
  for (const file of plan) {
    try {
      const bytes = readFileSync(join(root, file.path), 'utf8');
      sql(s.DB_URL, file.transaction ? `begin;\n${bytes}\ncommit;` : bytes);
      applied.push(file);
      writeFileSync(journal, JSON.stringify({ applied }), { mode: 0o600 });
      console.log(`PASS ${file.path.split('/').at(-1)}`);
    } catch {
      console.error(`FAIL ${file.path.split('/').at(-1)}：停止套用；保留目前 volumes。請檢查 SQL，或 local:stop -- --layer ${o.layer} --reset 後重新開始。`);
      throw new Error('LOCAL_SQL_APPLY_FAILED');
    }
  }
  sql(s.DB_URL, `create schema app_local; revoke all on schema app_local from public,anon,authenticated;
    create table app_local.installation(key text primary key,value text not null);
    insert into app_local.installation values('plan','${JSON.stringify(plan)}');`);
  sql(s.DB_URL, readFileSync(join(root, 'scripts/local/media.sql'), 'utf8'));
  // Only this local, exact-instance launcher enables the otherwise closed adapter.
  if (!['b', 'u'].includes(o.layer)) sql(s.DB_URL, 'update app_import.state set enabled=true where singleton;');
  sql(s.DB_URL, "notify pgrst, 'reload schema';");
  writeFileSync(ready, JSON.stringify({ port: o.port, files: plan }), { mode: 0o600 });
  console.log('PASS LOCAL_STARTED');
}
export function verifyBindings(info) {
  const names = run('docker', ['ps', '-a', '--format', '{{.Names}}']).trim().split('\n').filter(n => n.endsWith('_' + info.id));
  if (!names.length) throw new Error('LOCAL_CONTAINERS_MISSING');
  try {
    const containers = JSON.parse(run('docker', ['inspect', ...names]));
    assertBindings(containers);
    const ports = containers.flatMap(c => Object.values(c.NetworkSettings.Ports).flatMap(bindings => bindings ?? []).map(b => Number(b.HostPort)));
    if (!ports.includes(info.base+1) || !ports.includes(info.base+2)) throw new Error('LOCAL_BINDING_MISSING');
  }
  catch {
    run(cli, ['stop', '--workdir', info.directory]);
    throw new Error('LOCAL_BINDING_UNSAFE_STOPPED');
  }
}
entry({ url: import.meta.url, run: () => start(options(undefined, ['--optional-realtime'])) });
