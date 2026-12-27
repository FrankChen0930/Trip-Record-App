/** Synthetic driver: reauthenticate on each call, exactly like the internal App entry. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireMember } from '../../lib/serverAuth.ts';
import { createRequestContext } from '../../lib/server/context.ts';
import { InternalOperations } from '../../lib/ai-ops/internal.ts';
export async function internalSession(client: SupabaseClient, token: string, channel: 'human'|'mcp'='human') {
 const request=new Request('http://internal.invalid',{headers:{Authorization:`Bearer ${token}`}});
 const auth=await requireMember(request,()=>client);
 const ctx=await createRequestContext(request,{authenticate:async()=>auth,channel});
 return new InternalOperations(ctx,client);
}
