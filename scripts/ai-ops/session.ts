import type { SupabaseClient } from '@supabase/supabase-js';
import { requireMember, AccessError } from '../../lib/serverAuth.ts';
import { createRequestContext } from '../../lib/server/context.ts';
import { SupabaseReadPort } from '../../lib/ai-ops/port.ts';
import { executeRead } from '../../lib/ai-ops/service.ts';
import type { ReadOperation } from '../../lib/ai-ops/contracts.ts';
/** Test-only session adapter. p supplies a real Auth client; offline supplies its named synthetic account. */
export async function sessionRead<O extends ReadOperation>(client: SupabaseClient, token: string, input: unknown, channel: 'human' | 'mcp' = 'human') {
 if (channel === 'mcp') return { ok: false as const, error: { code: 'MCP_GRANT_REQUIRED', status: 403 } };
 try {
 const req = new Request('http://internal.invalid', { headers: { Authorization: `Bearer ${token}` } });
 const auth = await requireMember(req, () => client);
 const ctx = await createRequestContext(req, { authenticate: async () => auth, channel });
 return executeRead<O>(ctx, new SupabaseReadPort(client), input);
 } catch (error) {
  const code = error instanceof AccessError && ['AUTH_REQUIRED', 'INVALID_SESSION', 'MEMBER_REQUIRED', 'AUTHORIZATION_UNAVAILABLE'].includes(error.message) ? error.message : 'AUTHORIZATION_UNAVAILABLE';
  return { ok: false as const, error: { code, status: error instanceof AccessError ? error.status : 503 } };
 }
}
