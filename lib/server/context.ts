import { requireMember, AccessError, type AuthResult } from '../serverAuth.ts';
import type { MaintenanceSession } from '../authz/types.ts';
import { ServerDataError } from './errors.ts';
import { SupabaseRepository, type Repository } from './repository.ts';
export interface RequestContext {
  readonly userId: string; readonly memberId: string; readonly repository: Repository;
  readonly channel: 'human' | 'mcp'; readonly now: () => string;
  /** Trusted server session only; never populate from JSON or MCP arguments. */
  readonly maintenance?: MaintenanceSession;
  readonly audit?: (entry: { action: string; tripId: string; sessionId: string }) => Promise<void>;
}
export async function createRequestContext(req: Request, options: {
  authenticate?: (req: Request) => Promise<AuthResult>; repository?: Repository; channel?: 'human' | 'mcp'; now?: () => string;
} = {}): Promise<RequestContext> {
  let auth: AuthResult;
  try { auth = await (options.authenticate ?? requireMember)(req); }
  catch (error) {
    if (error instanceof AccessError && [401, 403, 503].includes(error.status)) throw new ServerDataError(error.message, error.status as 401 | 403 | 503);
    throw error;
  }
  if (!auth.userId) throw new ServerDataError('INVALID_SESSION', 401);
  return { userId: auth.userId, memberId: auth.memberId, repository: options.repository ?? new SupabaseRepository(auth.client),
    channel: options.channel ?? 'human', now: options.now ?? (() => new Date().toISOString()) };
}
