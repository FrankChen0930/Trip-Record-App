import { createServer } from 'node:net';
import { freemem, totalmem } from 'node:os';
import { accessSync, constants } from 'node:fs';
import { cli, entry, instance, options, run } from './common.mjs';
export const GiB = 1024 ** 3;
export function diskSafe(available, projected = 10 * GiB) { return Number.isFinite(available) && available >= 50 * GiB + projected; }
export function portFree(port) {
  return new Promise(resolve => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}
export async function preflight(layer, appPort, report = console.log, { resume = false } = {}) {
  const info = instance(layer);
  let ok = true;
  const check = async (name, fn) => {
    try { const detail = await fn(); report(`PASS ${name}${detail ? ` ${detail}` : ''}`); }
    catch { ok = false; report(`BLOCKED ${name}`); }
  };
  await check('DOCKER_SOCKET_CURRENT_USER', () => {
    accessSync('/var/run/docker.sock', constants.R_OK | constants.W_OK);
    run('docker', ['info', '--format', '{{.ServerVersion}}']);
  });
  await check('CLI_VERSION_3_8_0', () => { if (run(cli, ['--version']).trim() !== '3.8.0') throw new Error(); });
  await check('PSQL', () => { run('psql', ['--version']); });
  await check('D_DRIVE_RESERVE_50_GIB_PLUS_IMAGES_10_GIB', () => {
    const output = run('df', ['-B1', '--output=avail', '/mnt/d']);
    const available = Number(output.trim().split('\n').at(-1).trim());
    if (!diskSafe(available)) throw new Error();
    return `availableGiB=${Math.floor(available / GiB)}`;
  });
  await check('RAM_4_GIB_TOTAL_2_GIB_FREE', () => {
    if (totalmem() < 4 * GiB || freemem() < 2 * GiB) throw new Error();
    return `freeGiB=${(freemem() / GiB).toFixed(1)}`;
  });
  await check('OWN_CONTAINERS_REPORT_ONLY', () => {
    const lines = run('docker', ['ps', '-a', '--format', '{{.Names}}']).trim().split('\n');
    return ['b', 'c', 'p'].map(layer => `${layer}=${lines.filter(n => n.endsWith('_' + instance(layer).id)).length}`).join(' ');
  });
  await check('FREE_PORTS', async () => {
    const ports = [...new Set([appPort, ...Array.from({ length: 10 }, (_, n) => info.base + n)])];
    const ownedPorts = new Set();
    if (resume) {
      const names = run('docker', ['ps', '--format', '{{.Names}}']).trim().split('\n').filter(n => n.endsWith('_' + info.id));
      if (names.length) for (const container of JSON.parse(run('docker', ['inspect', ...names]))) {
        for (const bindings of Object.values(container.NetworkSettings?.Ports ?? {})) for (const binding of bindings ?? []) {
          if (binding.HostIp !== '127.0.0.1') throw new Error();
          ownedPorts.add(Number(binding.HostPort));
        }
      }
    }
    const available = await Promise.all(ports.map(portFree));
    if (ports.some((port,i) => !available[i] && (port === appPort || !ownedPorts.has(port)))) throw new Error();
  });
  return ok;
}
entry({ url: import.meta.url, run: async () => { const o = options(); if (!await preflight(o.layer, o.port)) process.exitCode = 1; } });
