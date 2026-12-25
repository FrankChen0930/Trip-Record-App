/** Caller-scoped SQL is the authorization boundary. Never fall back to global table reads.
 * NULL-group trips / owner-less favorites have no verified provenance in this draft.
 * SQL returns these only to Owner, through audited triage (§1–2).
 */
import { ServerDataError } from './errors.ts';
export interface LegacyTriage { trips:{id:string;name:string|null}[];favorites:{id:string;title:string|null}[] }
interface TriageClient { rpc(name:string): PromiseLike<{data:unknown;error:unknown}> }
export async function loadLegacyTriage(client:TriageClient):Promise<LegacyTriage> {
  const {data,error}=await client.rpc('app_legacy_triage');
  if(error || !data || typeof data!=='object')throw new ServerDataError('LEGACY_UNAVAILABLE',503);
  const result=data as Record<string,unknown>;
  const project=(rows:unknown,field:'name'|'title')=>{
    if(!Array.isArray(rows))throw new ServerDataError('LEGACY_UNAVAILABLE',503);
    return rows.map(row=>{
      if(!row || typeof row!=='object' || typeof row.id!=='string' || !(row[field]===null || typeof row[field]==='string'))throw new ServerDataError('LEGACY_UNAVAILABLE',503);
      return {id:row.id,[field]:row[field]};
    });
  };
  return {trips:project(result.trips,'name'),favorites:project(result.favorites,'title')} as LegacyTriage;
}
