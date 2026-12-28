/** Caller-scoped database adapter. The client MUST carry the verified user's JWT. */
import type { ImportPermission, ImportRequest, ImportTarget, UndoPlan } from '../domain/import-contract.ts';
import type { ApplyInput, ImportAuthorizer, ImportRepository, Receipt, Snapshot, VerifiedActor } from './service.ts';
import { localAuthEnabled } from '../env/local.mjs';
export function localImportEnabled(env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV === 'production' && env.NEXT_PUBLIC_FEATURE_AI_IMPORT === '1' && env.AI_IMPORT_ENABLED !== 'true') throw new Error('AI_IMPORT_CONFIGURATION_REQUIRED');
  return env.NEXT_PUBLIC_FEATURE_AI_IMPORT === '1' && (localAuthEnabled(env) || env.AI_IMPORT_ENABLED === 'true');
}
export interface ImportClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
export async function importRpc<T>(client: ImportClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
const trip = (target: ImportTarget) => {
  if (target.type !== 'trip' || !/^[0-9a-f-]{36}$/i.test(target.id)) throw new Error('僅支援目前旅程');
  return target.id;
};
export class SupabaseImportAuthorizer implements ImportAuthorizer {
  private client: ImportClient; private memberId: string;
  constructor(client: ImportClient, memberId: string) { this.client=client; this.memberId=memberId; }
  async authorize(actor: VerifiedActor, request: ImportRequest): Promise<ImportPermission> {
    if (actor.id !== this.memberId) throw new Error('Permission denied');
    return importRpc(this.client, 'app_import_access', { p_trip: trip(request.target) });
  }
}
export class SupabaseImportRepository implements ImportRepository {
  private client: ImportClient; private target: ImportTarget;
  constructor(client: ImportClient, target: ImportTarget) { this.client=client; this.target=target; }
  read(_actor: VerifiedActor, request: ImportRequest): Promise<Snapshot> {
    return importRpc(this.client, 'app_import_read', { p_trip: trip(request.target) });
  }
  async find(actor: VerifiedActor, request: ImportRequest, history?: Receipt[]) {
    // This RPC returns the complete actor/trip history, unlike the bounded MOCK adapter.
    return (history ?? await this.history(actor, request.target)).find(r => r.requestId === request.request_id);
  }
  apply(input: ApplyInput): Promise<Receipt> {
    return importRpc(this.client, 'app_import_apply', { p_trip: trip(input.preview.request.target), p_input: input });
  }
  history(_actor: VerifiedActor, target: ImportTarget): Promise<Receipt[]> {
    return importRpc(this.client, 'app_import_history', { p_trip: trip(target) });
  }
  async batch(actor: VerifiedActor, target: ImportTarget, batchId: string) {
    return (await this.history(actor, target)).find(r => r.batchId === batchId);
  }
  undo(_actor: VerifiedActor, batchId: string): Promise<UndoPlan> {
    return importRpc(this.client, 'app_import_undo', { p_trip: trip(this.target), p_batch: batchId });
  }
}
