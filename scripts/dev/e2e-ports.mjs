import { e2eServers } from './e2e-servers.mjs';
/** Playwright reloads config in workers. Persist all allocations before workers spawn. */
export function e2ePorts(env, allocate) {
  const ports = e2eServers.map(server => Number(env[server.portEnv] ?? allocate()));
  if (!ports.every(value => Number.isInteger(value) && value >= 1 && value <= 65535)) throw new Error('Invalid isolated test port');
  if (new Set(ports).size !== ports.length) throw new Error('Isolated test servers require distinct ports');
  e2eServers.forEach((server, index) => { env[server.portEnv] = String(ports[index]); });
  return Object.fromEntries(e2eServers.map((server, index) => [server.portKey, ports[index]]));
}
