import { readOnlyHandler, type ConnectionResolver } from '../../../../../lib/ai-connect/handler.ts';
import { configuredResolver } from '../../../../../lib/ai-connect/runtime.ts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
let resolver: ConnectionResolver | undefined;
export async function POST(request: Request) {
 const enabled = process.env.AI_CONNECT_READ_ENABLED === 'true';
 const unavailable: ConnectionResolver = { async resolve() { throw new Error('CONFIGURATION_REQUIRED'); } };
 if (enabled && !resolver) {
  try { resolver = configuredResolver(); } catch { /* Fail closed, never use a test fallback. */ }
 }
 return readOnlyHandler({ enabled, hosts: (process.env.AI_CONNECT_ALLOWED_HOSTS ?? '').split(',').filter(Boolean), resolver: resolver ?? unavailable })(request);
}
