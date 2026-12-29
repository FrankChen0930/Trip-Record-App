import { tier2Operations } from './unified-input.ts';
import { validateResolverConfig } from './runtime.ts';
import { createHash, randomBytes } from 'node:crypto';
export const operations = ['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action','create_trip','add_flight','add_lodging','add_expense','get_shared_summary','propose_shared_update',...tier2Operations.filter(o=>!['create_trip','add_flight','add_lodging','add_candidates','create_plan_draft'].includes(o))] as const;
export const umbrellaScope = 'trip_record';
export const supportedScopes = [umbrellaScope,...operations] as const;
export const supportedProposals = ['create_trip','add_flight','add_lodging','add_expense','add_candidates','create_plan_draft','propose_shared_update'] as const;
export const writeOperations = ['undo_action',...supportedProposals,...tier2Operations] as const;
export function proposalsSupported(env: NodeJS.ProcessEnv = process.env) {
 if (env.AI_CONNECT_ENABLED!=='true' || env.AI_CONNECT_WRITES_ENABLED!=='true') return [];
 // Legacy configuration probe only. Actual discovery intersects DB capabilities via enabledOperations.
 try {oauthConfig(env);validateResolverConfig(env);return supportedProposals.filter(op=>op!=='add_candidates' && op!=='create_plan_draft' && op!=='propose_shared_update');} catch {return [];}
}
export const hashToken = (value: string) => createHash('sha256').update(value).digest('hex');
export const opaqueToken = () => randomBytes(32).toString('base64url');
export interface Sql { query(sql: string, values?: unknown[]): Promise<{rows: Record<string, unknown>[]}> }
export interface OAuthDatabase { close?(): Promise<void>; transaction<T>(run: (sql: Sql) => Promise<T>): Promise<T> }
export class OAuthError extends Error { code: string; status: number; constructor(code: string, status = 400) { super(code);this.code=code;this.status=status; } }
export function oauthConfig(env: NodeJS.ProcessEnv = process.env) {
 if (env.AI_CONNECT_ENABLED !== 'true') throw new OAuthError('temporarily_unavailable',503);
 const issuer = new URL(env.AI_CONNECT_ORIGIN ?? '');
 if (issuer.pathname !== '/' || issuer.search || issuer.hash || issuer.username || issuer.password ||
  (issuer.protocol !== 'https:' && !(issuer.protocol === 'http:' && issuer.hostname === '127.0.0.1' && env.NODE_ENV !== 'production'))) throw new OAuthError('invalid_configuration',503);
 return { issuer: issuer.origin, resource: `${issuer.origin}/api/mcp`, redirects: (env.AI_CONNECT_ALLOWED_REDIRECT_URIS ?? '').split(',').filter(Boolean) };
}
export function validateRedirect(uri: unknown, allowed: string[]): string {
 if (typeof uri !== 'string' || !allowed.includes(uri)) throw new OAuthError('invalid_redirect_uri');
 const u = new URL(uri);
 if (u.hash || u.username || u.password || (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === '127.0.0.1' && process.env.NODE_ENV !== 'production'))) throw new OAuthError('invalid_redirect_uri');
 return uri;
}
export function authorizationInput(params: URLSearchParams, config: ReturnType<typeof oauthConfig>, unifiedScopeDefault = false) {
 for (const key of params.keys()) if (params.getAll(key).length !== 1 || !['client_id','redirect_uri','response_type','code_challenge','code_challenge_method','state','scope','resource'].includes(key)) throw new OAuthError('invalid_request');
 const get = (k: string) => params.get(k) ?? '';
 if (get('response_type') !== 'code' || get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(get('code_challenge')) ||
  !/^[0-9a-f-]{36}$/i.test(get('client_id')) || get('state').length > 2048 || get('resource') !== config.resource) throw new OAuthError('invalid_request');
 const scopes = get('scope').split(' ').filter(Boolean);
 if ((!scopes.length && !unifiedScopeDefault) || scopes.some(s => !(supportedScopes as readonly string[]).includes(s))) throw new OAuthError('invalid_scope');
 return {clientId:get('client_id'),redirect:validateRedirect(get('redirect_uri'),config.redirects),challenge:get('code_challenge'),state:get('state'),scopes:!scopes.length || scopes.includes(umbrellaScope)?[...operations]:scopes,umbrella:!scopes.length || scopes.includes(umbrellaScope),resource:config.resource};
}
export class OAuthStore {
 private db: OAuthDatabase;
 constructor(db: OAuthDatabase) {this.db=db;}
 async proposalsAvailable(): Promise<string[]> {
  return this.db.transaction(async sql=>{const r=await sql.query('select public.ai_connect_proposals_supported() operations');return r.rows[0].operations as string[];});
 }
 async close() {await this.db.close?.();}
 async register(body: Record<string, unknown>, config: ReturnType<typeof oauthConfig>) {
  if (Object.keys(body).some(k => !['client_name','redirect_uris','token_endpoint_auth_method','grant_types','response_types'].includes(k)) ||
   (body.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== 'none') ||
   (body.grant_types !== undefined && JSON.stringify(body.grant_types) !== JSON.stringify(['authorization_code','refresh_token'])) ||
   (body.response_types !== undefined && JSON.stringify(body.response_types) !== '["code"]') ||
   typeof body.client_name !== 'string' || !body.client_name.trim() || body.client_name.length > 100 ||
   !Array.isArray(body.redirect_uris) || !body.redirect_uris.length || body.redirect_uris.length > 10) throw new OAuthError('invalid_client_metadata');
  const uris = body.redirect_uris.map(uri => validateRedirect(uri,config.redirects));
  const client = await this.db.transaction(async sql => (await sql.query('insert into ai_connect.clients(name,redirect_uris) values($1,$2) returning id',[body.client_name,uris])).rows[0]);
  return {client_id:client.id,client_name:body.client_name,redirect_uris:uris,token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code']};
 }
 async client(id: string, redirect: string) {
  return this.db.transaction(async sql => (await sql.query("select id,name,to_jsonb(clients)->'unified_scope_default' as unified_scope_default from ai_connect.clients where id=$1 and enabled and $2=any(redirect_uris)",[id,redirect])).rows[0] ?? null);
 }
 async exchange(params: URLSearchParams, config: ReturnType<typeof oauthConfig>) {
  const get = (key: string) => params.get(key) ?? '';
  const kind = get('grant_type');
  if (!['authorization_code','refresh_token'].includes(kind)) throw new OAuthError('unsupported_grant_type');
  if (!/^[0-9a-f-]{36}$/i.test(get('client_id')) || get('resource') !== config.resource || params.has('client_secret')) throw new OAuthError('invalid_request');
  const value = get(kind === 'authorization_code' ? 'code' : 'refresh_token');
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) throw new OAuthError('invalid_grant');
  if (kind === 'authorization_code' && !/^[A-Za-z0-9._~-]{43,128}$/.test(get('code_verifier'))) throw new OAuthError('invalid_grant');
  const access = opaqueToken(),refresh = opaqueToken();
  const result = await this.db.transaction(async sql => {
   const table = kind === 'authorization_code' ? 'codes' : 'tokens';
   // Serialize replacement exchanges before locking individual grants (also avoids lock-order cycles).
   if (kind === 'authorization_code') await sql.query(`select pg_advisory_xact_lock(hashtextextended(g.user_id::text||g.client_id::text,0)) from ai_connect.codes c join ai_connect.grants g on g.id=c.grant_id where c.hash=$1`,[hashToken(value)]);
   const row = (await sql.query(`select t.*,g.client_id,g.user_id,g.member_id,to_jsonb(g)->>'write_mode' as write_mode,g.resource,g.operations,g.expires_at as grant_expiry,g.revoked_at,(g.revoked_at='infinity'::timestamptz) as pending,c.enabled from ai_connect.${table} t join ai_connect.grants g on g.id=t.grant_id join ai_connect.clients c on c.id=g.client_id where t.hash=$1 for update of t,g`,[hashToken(value)])).rows[0];
   if (!row || row.client_id !== get('client_id') || row.resource !== config.resource || !row.enabled || (row.revoked_at && !(kind === 'authorization_code' && row.pending === true)) || (kind === 'refresh_token' && row.kind !== 'refresh')) return null;
   if (row.used) {
    // Commit family revocation even though the exchange fails. Concurrent refreshes fail closed.
    await sql.query('update ai_connect.grants set revoked_at=now() where id=$1',[row.grant_id]);return null;
   }
   if (Date.parse(String(row.expires_at)) <= Date.now() || Date.parse(String(row.grant_expiry)) <= Date.now()) return null;
   if (row.write_mode && !(await sql.query('select public.ai_unified_member_active($1,$2) active',[row.user_id,row.member_id])).rows[0]?.active) return null;
   if (params.has('scope')) {
    const requested = new Set(get('scope')===umbrellaScope?row.operations as string[]:get('scope').split(' ').filter(Boolean));
    const granted = new Set(row.operations as string[]);
    if ([...requested].some(s=>!granted.has(s)) || (kind === 'refresh_token' && [...granted].some(s=>!requested.has(s)))) throw new OAuthError('invalid_scope');
   }
   if (kind === 'authorization_code' && (row.redirect_uri !== get('redirect_uri') || row.challenge !== createHash('sha256').update(get('code_verifier')).digest('base64url'))) return null;
   await sql.query(`update ai_connect.${table} set used=true where hash=$1`,[hashToken(value)]);
   if (kind === 'authorization_code' && row.pending === true) await sql.query('select public.ai_connect_activate($1)',[hashToken(value)]);
   await sql.query("insert into ai_connect.tokens(hash,grant_id,kind,expires_at) values($1,$2,'access',least(now()+interval '5 minutes',$4::timestamptz)),($3,$2,'refresh',least(now()+interval '90 days',$4::timestamptz))",[hashToken(access),row.grant_id,hashToken(refresh),row.grant_expiry]);
   return {access_token:access,refresh_token:refresh,token_type:'Bearer',expires_in:300,scope:(row.operations as string[]).join(' ')};
  });
  if (!result) throw new OAuthError('invalid_grant');
  return result;
 }
 async revoke(params: URLSearchParams) {
  if (!/^[0-9a-f-]{36}$/i.test(params.get('client_id') ?? '')) throw new OAuthError('invalid_client');
  await this.db.transaction(async sql => { await sql.query('update ai_connect.grants set revoked_at=now() where client_id=$1 and id in (select grant_id from ai_connect.tokens where hash=$2)',[params.get('client_id'),hashToken(params.get('token') ?? '')]); });
 }
}
/** DB capabilities are the source of truth for both transports and consent. */
export function enabledOperations(available: readonly string[], writes: boolean): string[] {
 const unified=available.includes('undo_operation');
 return operations.filter(op=>{
  if (['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts'].includes(op)) return true;
  if (op==='get_shared_summary') return available.includes('propose_shared_update');
  if (op==='list_activity') return unified || available.includes('add_candidates');
  if (op==='undo_action') return writes && !unified && available.includes('add_candidates');
  return writes && available.includes(op);
 });
}
