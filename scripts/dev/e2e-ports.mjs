/** Playwright reloads config in workers. Persist allocations before those workers spawn. */
export function e2ePorts(env, allocate) {
  const port = Number(env.TRIP_E2E_PORT ?? allocate());
  const phase1Port = Number(env.TRIP_E2E_PHASE1_PORT ?? allocate());
  if (![port, phase1Port].every(value => Number.isInteger(value) && value >= 1 && value <= 65535)) throw new Error('Invalid isolated test port');
  if (port === phase1Port) throw new Error('Isolated test servers require distinct ports');
  env.TRIP_E2E_PORT = String(port);
  env.TRIP_E2E_PHASE1_PORT = String(phase1Port);
  return { port, phase1Port };
}
