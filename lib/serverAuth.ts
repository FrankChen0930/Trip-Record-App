import { authorizeHotfixTrip } from './server/hotfix.ts';
import { ServerDataError } from './server/errors.ts';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type AuthResult = { client: SupabaseClient; memberId: string; admin: boolean; userId?: string };
export class AccessError extends Error {
  status: number;
  constructor(code: string, status: number) { super(code); this.status = status; }
}
// Factory injection keeps token verification and authorization testable without network.
export async function requireMember(req: Request, factory: (token: string) => SupabaseClient = token =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })): Promise<AuthResult> {
  const match = /^Bearer ([^\s]+)$/i.exec(req.headers.get('authorization') ?? '');
  if (!match) throw new AccessError('AUTH_REQUIRED', 401);
  const client = factory(match[1]);
  const { data: auth, error: authError } = await client.auth.getUser(match[1]);
  if (authError || !auth.user) throw new AccessError('INVALID_SESSION', 401);
  const { data, error } = await client.from('trip_members').select('id,role').eq('user_id', auth.user.id).limit(2);
  if (error) throw new AccessError('AUTHORIZATION_UNAVAILABLE', 503);
  if (data?.length !== 1) throw new AccessError('MEMBER_REQUIRED', 403);
  return { client, memberId: data[0].id, admin: data[0].role === 'admin', userId: auth.user.id };
}
export async function requireTrip(auth: AuthResult, tripId: string) {
  try { await authorizeHotfixTrip(auth, tripId); }
  catch (error) {
    if (error instanceof ServerDataError) throw new AccessError(error.code, error.status);
    throw error;
  }
}
export function authErrorResponse(error: unknown) {
  return Response.json({ error: error instanceof AccessError ? error.message : 'REQUEST_FAILED' },
    { status: error instanceof AccessError ? error.status : 500 });
}
