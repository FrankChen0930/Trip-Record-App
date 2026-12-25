/** Shared allowlist for projects, isolated snapshots, flags, ports and cleanup. */
export const e2eServers = [
  { name: 'default', purpose: 'e2e', portKey: 'port', portEnv: 'TRIP_E2E_PORT', flags: {}, testMatch: undefined, device: 'Desktop Chrome' },
  { name: 'phase1-management', purpose: 'e2e-phase1', portKey: 'phase1Port', portEnv: 'TRIP_E2E_PHASE1_PORT', flags: { NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP: '1', NEXT_PUBLIC_FEATURE_RECYCLE_BIN: '1', NEXT_PUBLIC_FEATURE_DESTINATIONS: '1', NEXT_PUBLIC_FEATURE_PREFERENCES: '1', NEXT_PUBLIC_FEATURE_DETAILED_TRANSPORT: '1', NEXT_PUBLIC_FEATURE_LODGING_ALLOCATION: '1', NEXT_PUBLIC_FEATURE_MULTI_CURRENCY: '1', NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS: '1' }, testMatch: /phase1-management|pretrip\.spec\.ts|records\.spec\.ts|feature-c08\.spec\.ts|feature-b06\.spec\.ts|feature-b07\.spec\.ts|feature-b12\.spec\.ts|feature-b11\.spec\.ts/, device: 'Desktop Chrome' },
  { name: 'currency-mobile', purpose: 'e2e-currency', portKey: 'currencyPort', portEnv: 'TRIP_E2E_CURRENCY_PORT', flags: { NEXT_PUBLIC_FEATURE_MULTI_CURRENCY: '1' }, testMatch: /multi-currency\.spec\.ts/, device: 'iPhone 14' },
  { name: 'travel-mobile', purpose: 'e2e-travel', portKey: 'travelPort', portEnv: 'TRIP_E2E_TRAVEL_PORT', flags: { NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS: '1', NEXT_PUBLIC_FEATURE_MULTI_CURRENCY: '1' }, testMatch: /travel\.spec\.ts/, device: 'iPhone 14' },
  { name: 'ai-import-mobile', purpose: 'e2e-import', portKey: 'importPort', portEnv: 'TRIP_E2E_IMPORT_PORT', flags: { NEXT_PUBLIC_FEATURE_AI_IMPORT: '1' }, testMatch: /ai-import\.spec\.ts/, device: 'iPhone 14' },
];
export const isolationPurposes = ['command', 'demo-mock', ...e2eServers.map(server => server.purpose)];
export const defaultFeatureFlags = Object.fromEntries(e2eServers.flatMap(server => Object.keys(server.flags).map(flag => [flag, '0'])));
export function featureFlagsForPurpose(purpose) {
  if (!isolationPurposes.includes(purpose)) throw new Error('Invalid isolation purpose');
  if (purpose === 'demo-mock') return Object.fromEntries(Object.keys(defaultFeatureFlags).map(flag => [flag, '1']));
  return { ...defaultFeatureFlags, ...e2eServers.find(server => server.purpose === purpose)?.flags };
}
