import { createHash, randomBytes } from 'node:crypto';
import { requireMember } from '../serverAuth.ts';
import { createRequestContext } from '../server/context.ts';
import { authorizeTripAction } from '../server/authorization.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
/** Internal App service API. Invoke only from a verified App user event, never an external tool.
 * Request carries the App Supabase session; factory is for isolated integration tests. */
export async function consentConnection(request: Request, clientId: string, tripId: string,
 factory?: (token: string) => SupabaseClient) {
 const auth = await requireMember(request, factory);
 const ctx = await createRequestContext(request, { authenticate: async () => auth });
 await authorizeTripAction(ctx, tripId, 'read_summary');
 const token = randomBytes(32).toString('base64url');
 const hash = createHash('sha256').update(token).digest('hex');
 const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
 const result = await auth.client.rpc('ai_connect_consent', { p_client: clientId, p_trip: tripId, p_hash: hash, p_expiry: expiresAt });
 if (result.error || typeof result.data !== 'string') throw new Error('CONSENT_REFUSED');
 return { grantId: result.data, token, expiresAt };
}
export async function revokeConnection(request: Request, grantId: string, factory?: (token: string) => SupabaseClient) {
 const auth = await requireMember(request, factory);
 const result = await auth.client.rpc('ai_connect_revoke', { p_grant: grantId });
 if (result.error || result.data !== true) throw new Error('REVOKE_REFUSED');
}
