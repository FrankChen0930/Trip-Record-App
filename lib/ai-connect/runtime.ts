import { createHash, createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SupabaseReadPort, type SummaryRow } from '../ai-ops/port.ts';
import { SupabaseRepository } from '../server/repository.ts';
import { memoRepository } from '../server/memoRepository.ts';
import { authorizeTripAction } from '../server/authorization.ts';
import type { ConnectionGrant, ConnectionResolver } from './handler.ts';
import { brokerPoolConfig } from './broker-pool.ts';
export interface GrantLookup { lookup(hash: string): Promise<ConnectionGrant | null> }
export interface UserTokenIssuer { issue(userId: string): Promise<string> }
/** Established Supabase legacy HS256 signing. No foreign provider token is forwarded.
 * Production must explicitly configure the correct project secret; no default/test secret. */
export function supabaseUserIssuer(secret: string): UserTokenIssuer {
 if (secret.length < 32) throw new Error('ISSUER_CONFIGURATION_REQUIRED');
 return { async issue(userId) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: userId, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 60 })}`;
  return `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`;
 } };
}
class GrantedReadPort extends SupabaseReadPort {
 private readonly scoped: SupabaseClient;
 private readonly ids: string[];
 constructor(client: SupabaseClient, ids: string[]) { super(client); this.scoped = client; this.ids = ids; }
 override async summaries(after: string | null, count: number): Promise<SummaryRow[]> {
  let q = this.scoped.rpc('app_trip_summaries').select('id,name,start_date,end_date')
   .in('id', this.ids).order('id').limit(count);
  if (after) q = q.gt('id', after);
  const { data, error } = await q;
  if (error) throw new Error('READ_REFUSED');
  return (data ?? []) as SummaryRow[];
 }
}
export function connectionResolver(lookup: GrantLookup, issuer: UserTokenIssuer,
 clientFor: (jwt: string) => SupabaseClient): ConnectionResolver {
 return { async resolve(token) {
  const hash = createHash('sha256').update(token).digest('hex');
  const grant = await lookup.lookup(hash);
  if (!grant) throw new Error('CONNECTION_REQUIRED');
  const client = clientFor(await issuer.issue(grant.user_id));
  const originalGrant=structuredClone(grant);
  const effective=async()=>{
   if(!grant.grant_mode) return grant.trip_ids.filter(id=>!(grant.excluded_trip_ids??[]).includes(id));
   const r=await client.rpc('ai_connect_effective_trips',{p_grant:grant.id});
   if(r.error || !Array.isArray(r.data)) throw new Error('CONNECTION_REQUIRED');
   return r.data as string[];
  };
  grant.trip_ids=await effective();
  const repository = memoRepository(new SupabaseRepository(client));
  const checkMember = async (repository: ReturnType<typeof memoRepository>) => {
   if (!await repository.actor(grant.user_id, grant.member_id)) throw new Error('MEMBER_REQUIRED');
  };
  await checkMember(repository);
  const context = { userId: grant.user_id, memberId: grant.member_id, repository,
   channel: 'human' as const, now: () => new Date().toISOString() };
  const used=new Set<string>();
  const port=new GrantedReadPort(client,grant.trip_ids);
  const summaries=port.summaries.bind(port);
  port.summaries=async(...args)=>{const rows=await summaries(...args);rows.forEach(r=>used.add(r.id));return rows;};
  const trackedRepository=context.repository;
  context.repository={
   actor:trackedRepository.actor.bind(trackedRepository),
   resource:trackedRepository.resource.bind(trackedRepository),
   async trip(actor,tripId) { used.add(tripId);return trackedRepository.trip(actor,tripId); },
  };
  return { grant, context,
   // 'human' is the existing core policy vocabulary, not evidence of consent.
   // Grant validation above and below supplies external authorization separately.
   port, client,
   async recheck(options) {
    const current = await lookup.lookup(hash);
    if (JSON.stringify(current) !== JSON.stringify(originalGrant)) throw new Error('CONNECTION_CHANGED');
    const freshRepository = memoRepository(new SupabaseRepository(client));
    await checkMember(freshRepository);
    const freshContext = { ...context, repository: freshRepository };
    const ids=await effective();
    // Only trips actually used by this request must survive the final authorization check.
    await Promise.all([...used].filter(id=>id!==options?.removedTripId).map(async tripId=>{if(!ids.includes(tripId)) throw new Error('NOT_FOUND');await authorizeTripAction(freshContext,tripId,'read_summary');}));
   },
  };
 } };
}
interface QueryResult { rows: Record<string, unknown>[] }
export interface SqlPool { query(sql: string, values?: unknown[]): Promise<QueryResult>; end(): Promise<void> }
/** Dedicated DB login must have ONLY ai_connect_broker membership. No App data ACLs.
 * Runtime rejects superuser/BYPASSRLS/owner connections. */
export function brokerLookup(databaseUrl: string, oauth = false, resource?: string, env: NodeJS.ProcessEnv = process.env): GrantLookup & { close(): Promise<void> } {
 const config = brokerPoolConfig(databaseUrl, env);
 const { Pool } = createRequire(import.meta.url)('pg') as { Pool: new (config: object) => SqlPool };
 return brokerLookupWithPool(new Pool(config), oauth, resource);
}
/** Pool injection keeps the combined role/grant boundary testable without a database. */
export function brokerLookupWithPool(pool: SqlPool, oauth = false, resource?: string): GrantLookup & { close(): Promise<void> } {
 return { close: () => pool.end(), async lookup(hash) {
  const check = await pool.query(`with role_check as (select current_user as name, r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb,
   pg_has_role(current_user,'ai_connect_broker','member') as broker,
   exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p','v','m')
    and has_any_column_privilege(current_user,c.oid,'SELECT')) as app_read,
   exists(select 1 from pg_auth_members m join pg_roles parent on parent.oid=m.roleid
    where m.member=(select oid from pg_roles where rolname=current_user)
    and parent.rolname<>'ai_connect_broker') as other_roles,
   has_table_privilege(current_user,'ai_connect.grants','insert') as can_insert
   from pg_roles r where r.rolname=current_user), grant_rows as (
   select g.id,g.user_id,g.member_id,g.trip_ids,g.version,g.operations,g.grant_mode,g.excluded_trip_ids,g.write_mode,g.unified_activity
   from ai_connect.tokens t join ai_connect.grants g on g.id=t.grant_id
   join ai_connect.clients c on c.id=g.client_id
   where t.hash=$1 and t.expires_at>now() and g.expires_at>now()
   and g.revoked_at is null and c.enabled ${oauth ? "and t.kind='access' and not t.used and g.resource=$2" : "and g.operations=array['list_trips']::text[]"}
  ) select r.*, (select coalesce(json_agg(g), '[]'::json) from grant_rows g) as grants
   from role_check r`, oauth ? [hash,resource] : [hash]);
  const role = check.rows[0];
  if (!role || role.rolsuper || role.rolbypassrls || role.rolcreaterole || role.rolcreatedb || !role.broker || role.app_read || role.other_roles || role.can_insert) throw new Error('BROKER_ROLE_REFUSED');
  const rows = role.grants as ConnectionGrant[];
  return rows.length === 1 ? rows[0] : null;
 } };
}
export function validateResolverConfig(env: NodeJS.ProcessEnv = process.env) {
 const names = ['AI_CONNECT_BROKER_DATABASE_URL', 'AI_CONNECT_SUPABASE_URL', 'AI_CONNECT_SUPABASE_ANON_KEY', 'AI_CONNECT_SUPABASE_JWT_SECRET'] as const;
 for (const name of names) if (!env[name]) throw new Error('CONNECTION_CONFIGURATION_REQUIRED');
 const url = new URL(env.AI_CONNECT_SUPABASE_URL!);
 if (!['https:', 'http:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash || url.username || url.password || (url.protocol === 'http:' && url.hostname !== '127.0.0.1')) throw new Error('SUPABASE_HOST_REFUSED');
 const apiKey = env.AI_CONNECT_SUPABASE_ANON_KEY!;
 if (!apiKey.startsWith('sb_publishable_')) {
  let role: unknown;
  try { role = JSON.parse(Buffer.from(apiKey.split('.')[1], 'base64url').toString('utf8')).role; } catch { /* Reject unknown keys. */ }
  if (role !== 'anon') throw new Error('PUBLIC_API_KEY_REQUIRED');
 }
 const issuer = supabaseUserIssuer(env.AI_CONNECT_SUPABASE_JWT_SECRET!);
 brokerPoolConfig(env.AI_CONNECT_BROKER_DATABASE_URL!,env);
 if (env.AI_CONNECT_ENABLED === 'true') new URL(env.AI_CONNECT_ORIGIN!);
 return {url,issuer};
}
export function configuredResolver(env: NodeJS.ProcessEnv = process.env): ConnectionResolver {
 const {url,issuer}=validateResolverConfig(env);
 const lookup = brokerLookup(env.AI_CONNECT_BROKER_DATABASE_URL!, env.AI_CONNECT_ENABLED === 'true', env.AI_CONNECT_ENABLED === 'true' ? `${new URL(env.AI_CONNECT_ORIGIN!).origin}/api/mcp` : undefined, env);
 const resolver = connectionResolver(lookup, issuer, jwt =>
  createClient(url.origin, env.AI_CONNECT_SUPABASE_ANON_KEY!, {
   auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
   global: { headers: { Authorization: `Bearer ${jwt}` }, fetch: (input, options) => {
    const target = new URL(input instanceof Request ? input.url : String(input));
    if (target.origin !== url.origin) throw new Error('SUPABASE_HOST_REFUSED');
    return fetch(input, { ...options, redirect: 'error' });
   } },
  }));
 return Object.assign(resolver, { close: lookup.close });
}
