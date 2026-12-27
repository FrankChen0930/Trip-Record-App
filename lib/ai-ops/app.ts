import { requireMember, AccessError } from '../serverAuth.ts';
import { createRequestContext } from '../server/context.ts';
import { SupabaseReadPort } from './port.ts';
import { executeRead } from './service.ts';
import type { ReadOperation, ReadOutputs, Result } from './contracts.ts';
/** Server-only internal App adapter. No route/server registration. Channel is trusted transport metadata. */
export async function executeAppRead<O extends ReadOperation>(request: Request, input: unknown, channel: 'human' | 'mcp'): Promise<Result<ReadOutputs[O]>> {
 if (channel === 'mcp') return { ok: false, error: { code: 'MCP_GRANT_REQUIRED', status: 403 } };
 try {
  const auth = await requireMember(request);
  const ctx = await createRequestContext(request, { authenticate: async () => auth, channel });
  return executeRead(ctx, new SupabaseReadPort(auth.client), input);
 } catch (e) {
  const code = e instanceof AccessError && ['AUTH_REQUIRED', 'INVALID_SESSION', 'MEMBER_REQUIRED', 'AUTHORIZATION_UNAVAILABLE'].includes(e.message) ? e.message as 'AUTH_REQUIRED' | 'INVALID_SESSION' | 'MEMBER_REQUIRED' | 'AUTHORIZATION_UNAVAILABLE' : 'AUTHORIZATION_UNAVAILABLE';
  return { ok: false, error: { code, status: e instanceof AccessError ? e.status : 503 } };
 }
}
