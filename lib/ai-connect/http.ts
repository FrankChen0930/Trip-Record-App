import { isCollaborationPreset } from './shared-preset.ts';
import { OAuthError, oauthConfig, OAuthStore, authorizationInput, hashToken, opaqueToken, proposalsSupported, writeOperations, enabledOperations, umbrellaScope } from './oauth.ts';
import { oauthDatabase } from './database.ts';
import { requireMember } from '../serverAuth.ts';
import { createRequestContext } from '../server/context.ts';
import { authorizeTripAction } from '../server/authorization.ts';
import { json, boundedJson, boundedText, checkRequest } from './http-common.ts';
export { json, boundedJson, boundedText, checkRequest } from './http-common.ts';
let store: OAuthStore | undefined;
export function configuredStore() {return store ??= new OAuthStore(oauthDatabase(process.env.AI_CONNECT_BROKER_DATABASE_URL ?? ''));}
interface Dependencies { store?: OAuthStore; authenticate?: typeof requireMember }
export async function oauthEndpoint(request: Request, action: 'metadata'|'resource'|'register'|'token'|'revoke'|'consent'|'connections', dependencies: Dependencies = {}) {
 try {
  const config = oauthConfig();checkRequest(request,config,action === 'consent' || (action === 'connections' && request.method === 'POST'));
  if (action === 'metadata' || action === 'resource') {
   let backed: string[]=[];
   try {backed=await (dependencies.store??configuredStore()).proposalsAvailable();} catch { /* Fail closed when DB capability is unavailable. */ }
   const enabled=enabledOperations(backed,proposalsSupported().length>0);
   const available=enabled.filter(o=>(writeOperations as readonly string[]).includes(o));
   const scopes=[umbrellaScope,...enabled];
   if(action==='resource') return json({resource:config.resource,authorization_servers:[config.issuer],bearer_methods_supported:['header'],scopes_supported:scopes});
   return json({issuer:config.issuer,authorization_endpoint:`${config.issuer}/oauth/authorize`,token_endpoint:`${config.issuer}/oauth/token`,registration_endpoint:`${config.issuer}/oauth/register`,revocation_endpoint:`${config.issuer}/oauth/revoke`,response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],token_endpoint_auth_methods_supported:['none'],code_challenge_methods_supported:['S256'],scopes_supported:scopes,trip_record_proposals_supported:available,trip_record_write_modes_supported:['direct','propose','read_only'],trip_record_default_write_mode:'direct',trip_record_refresh_idle_days:90,authorization_response_iss_parameter_supported:true});
  }
  if (action === 'register') return json(await (dependencies.store??configuredStore()).register(await boundedJson(request),config),201);
  if (action === 'token' || action === 'revoke') {
   if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) throw new OAuthError('invalid_request');
   const params = new URLSearchParams(await boundedText(request));
   for (const key of params.keys()) if (params.getAll(key).length !== 1) throw new OAuthError('invalid_request');
   if (request.headers.has('authorization')) throw new OAuthError('invalid_client');
   if (action === 'revoke') {await (dependencies.store??configuredStore()).revoke(params);return json({});}
   return json(await (dependencies.store??configuredStore()).exchange(params,config));
  }
  const auth = await (dependencies.authenticate??requireMember)(request);
  if (action === 'connections') {
   if (request.method === 'POST') {
    const body = await boundedJson(request);
    if (Object.keys(body).some(k=>!['grantId','tripIds','excludedTripIds'].includes(k)) || typeof body.grantId !== 'string') throw new OAuthError('invalid_request');
    const adjust=body.tripIds!==undefined || body.excludedTripIds!==undefined;
    const r = await auth.client.rpc(adjust?'ai_connect_adjust':'ai_connect_revoke',adjust?{p_grant:body.grantId,p_trips:body.tripIds,p_excluded:body.excludedTripIds}:{p_grant:body.grantId});if (r.error || !r.data) throw new OAuthError('access_denied',403);return json({ok:true});
   }
   const r = await auth.client.rpc('ai_connect_connections');if (r.error) throw new OAuthError('temporarily_unavailable',503);const trips=await auth.client.rpc('app_trip_summaries').select('id,name').order('id');if(trips.error) throw new OAuthError('temporarily_unavailable',503);return json({items:r.data,trips:trips.data});
  }
  const body = await boundedJson(request);
  if (Object.keys(body).some(k=>!['query','tripIds','operations','grantMode','excludedTripIds','preset','writeMode'].includes(k)) || typeof body.query !== 'string') throw new OAuthError('invalid_request');
  let input = authorizationInput(new URLSearchParams(body.query),config,true);
  const client = await (dependencies.store??configuredStore()).client(input.clientId,input.redirect);if (!client) throw new OAuthError('invalid_client');
  input = authorizationInput(new URLSearchParams(body.query),config,client.unified_scope_default===true);
  const ctx = await createRequestContext(request,{authenticate:async()=>auth});
  const readiness=await auth.client.rpc('ai_connect_proposals_supported');
  const enabled=enabledOperations(Array.isArray(readiness.data)?readiness.data:[],process.env.AI_CONNECT_WRITES_ENABLED==='true');
  body.tripIds??=[];
  body.operations??=input.scopes.filter(o=>enabled.includes(o));
  if (request.method === 'GET') throw new OAuthError('invalid_request');
  if (!Array.isArray(body.tripIds) || body.tripIds.length>50 || !body.tripIds.every(t=>typeof t==='string') || !Array.isArray(body.operations) || !body.operations.length || !body.operations.every(o=>typeof o==='string' && input.scopes.includes(o) && enabled.includes(o))) throw new OAuthError('invalid_scope');
  const mode=body.grantMode??'accessible',excluded=body.excludedTripIds??[];
  if(!['trips','created','accessible'].includes(String(mode)) || !Array.isArray(excluded) || excluded.length>50 || !excluded.every(t=>typeof t==='string')) throw new OAuthError('invalid_scope');
  if(body.preset!==undefined && (body.preset!=='collaboration' || !isCollaborationPreset({tripIds:body.tripIds,operations:body.operations,grantMode:mode,excludedTripIds:excluded})))throw new OAuthError('invalid_scope');
  const writeMode=body.writeMode??'direct';
  if(!['direct','propose','read_only'].includes(String(writeMode))) throw new OAuthError('invalid_request');
  // The grant is a ceiling. Each operation checks current per-trip authority when used.
  // Legacy trips without participants must never block consent for the other operations.
  for (const tripId of body.tripIds as string[]) await authorizeTripAction(ctx,tripId,'read_summary');
  for(const tripId of excluded as string[]) await authorizeTripAction(ctx,tripId,'read_summary');
  const code = opaqueToken();
  const r = await auth.client.rpc('ai_connect_authorize',{p_client:input.clientId,p_trips:body.tripIds,p_operations:body.operations,p_resource:input.resource,p_hash:hashToken(code),p_redirect:input.redirect,p_challenge:input.challenge,p_mode:mode,p_excluded:excluded,...(Array.isArray(readiness.data) && readiness.data.includes('undo_operation')?{p_write_mode:writeMode}:{})});
  if (r.error) throw new OAuthError('access_denied',403);
  const redirect = new URL(input.redirect);redirect.searchParams.set('code',code);redirect.searchParams.set('iss',config.issuer);if(input.state) redirect.searchParams.set('state',input.state);
  return json({redirect:redirect.href});
 } catch (error) {return json({error:error instanceof OAuthError?error.code:'access_denied'},error instanceof OAuthError?error.status:403);}
}
/** Authenticated consent preview; caller RLS supplies the trip picker. */
export async function consentPreview(request: Request, dependencies: Dependencies = {}) {
 try {
  const config = oauthConfig();checkRequest(request,config);
  const auth = await (dependencies.authenticate??requireMember)(request);
  let input = authorizationInput(new URL(request.url).searchParams,config,true);
  const client = await (dependencies.store??configuredStore()).client(input.clientId,input.redirect);if(!client) throw new OAuthError('invalid_client');
  input = authorizationInput(new URL(request.url).searchParams,config,client.unified_scope_default===true);
  const r = await auth.client.rpc('app_trip_summaries').select('id,name').order('id').limit(100);
  if(r.error) throw new OAuthError('temporarily_unavailable',503);
  const ready=await auth.client.rpc('ai_connect_proposals_supported');
  const enabled=enabledOperations(Array.isArray(ready?.data)?ready.data:[],process.env.AI_CONNECT_WRITES_ENABLED==='true');
  return json({writeMode:'direct',grantMode:'accessible',collaborationReady:!ready?.error && ready?.data?.includes('propose_shared_update')===true,client:client.name,redirect:input.redirect,operations:input.scopes.filter(o=>enabled.includes(o)),trips:r.data,expiresInDays:null});
 } catch(e) {return json({error:e instanceof OAuthError?e.code:'access_denied'},e instanceof OAuthError?e.status:403);}
}

export async function closeOAuthStore() {await store?.close();store=undefined;}
