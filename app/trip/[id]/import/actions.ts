'use server';
import { cookies } from 'next/headers';
import { randomUUID } from 'node:crypto';
import { AI_IMPORT } from '@/lib/featureFlags';
import { adaptCandidateReply, type CandidateDraft } from '@/lib/import/ai-candidates';
import { contentDigest, type ImportRequest } from '@/lib/domain/import-contract';
import { requireMember } from '@/lib/serverAuth';
import { createRequestContext } from '@/lib/server/context';
import { authorizeTripAction } from '@/lib/server/authorization';
import { ImportService, type Preview } from '@/lib/import/service';
import { SupabaseImportRepository, SupabaseImportAuthorizer, localImportEnabled, importRpc } from '@/lib/import/supabase';
import { MockWorkspacePool } from '@/lib/import/workspace';
// MOCK identity is isolated by an HttpOnly cookie; it is NEVER a verified production actor.
const workspaces = new MockWorkspacePool();
// Fixed server expiry also frees idle sessions without another request.
const eviction = setInterval(() => workspaces.evictExpired(), 60_000);
eviction.unref();
async function workspace(tripId: string, token?: string) {
  if (!AI_IMPORT) throw new Error('匯入功能尚未啟用');
  if (localImportEnabled()) {
    const req = new Request('http://127.0.0.1/import', { headers: { authorization: `Bearer ${token ?? ''}` } });
    const auth = await requireMember(req);
    const context = await createRequestContext(req, { authenticate: async () => auth });
    await authorizeTripAction(context, tripId, 'ai_add');
    const target = {type:'trip' as const,id:tripId};
    return { actor:{id:context.memberId}, client:auth.client,
      service:new ImportService(new SupabaseImportRepository(auth.client,target),new SupabaseImportAuthorizer(auth.client,context.memberId),{now:()=>new Date().toISOString()},{next:randomUUID}) };
  }
  const jar = await cookies();
  let session = jar.get('mock-import-workspace')?.value;
  if (!session || !/^[a-f0-9-]{36}$/.test(session)) { session = randomUUID(); jar.set('mock-import-workspace', session, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 3600 }); }
  return workspaces.get(session, tripId);
}
type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };
async function result<T>(operation: () => Promise<T>): Promise<ActionResult<T>> {
  try { return {ok:true,data:await operation()}; }
  catch(error) { return {ok:false,error:error instanceof Error ? error.message : '匯入操作失敗'}; }
}
export async function previewMock(tripId: string, text: string, atomic: boolean, token?: string, draft?: CandidateDraft) {
  return result(async () => {
    if (Buffer.byteLength(text) > 1048576) throw new Error('匯入輸入超過 1 MB');
    const entry = await workspace(tripId, token), {service,actor}=entry;
    if (draft) text = JSON.stringify(adaptCandidateReply(text, tripId, draft));
    const request = service.parse(text);
    if (request.target.type !== 'trip' || request.target.id !== tripId) throw new Error('目標與目前旅程不同，請修正 JSON target；不會自動改寫目標');
    const previous = (await service.history(actor, request)).find(receipt => receipt.requestId === request.request_id);
    if (previous && previous.digest !== contentDigest(request)) throw new Error('Idempotency content conflict');
    const preview = await service.preview(actor, text, atomic);
    if ('client' in entry) await importRpc(entry.client, 'app_import_prepare', {p_trip:tripId,p_preview:preview});
    else workspaces.savePreview(entry, preview);
    return { preview, history: await service.history(actor, request) };
  });
}
export async function applyMock(tripId: string, selected: string[], hash: string, token?: string) {
  return result(async () => {
    const entry = await workspace(tripId, token), {service,actor}=entry;
    const preview = 'client' in entry ? await importRpc<Preview>(entry.client,'app_import_preview',{p_trip:tripId,p_hash:hash}) : entry.previews.get(hash);
    if (!preview) throw new Error('預覽已失效，請重新驗證');
    return service.apply(actor, preview, selected, hash);
  });
}
export async function undoMock(tripId: string, batchId: string, token?: string) {
  return result(async () => { const { service, actor } = await workspace(tripId, token); return service.undo(actor, historyRequest(tripId), batchId); });
}
function historyRequest(tripId: string): ImportRequest { return { schema_version: '1.0', request_id: 'MOCK-history', target: {type:'trip',id:tripId}, mode:'preview', items:[] }; }
export async function historyMock(tripId: string, token?: string) { return result(async () => { const {service,actor}=await workspace(tripId, token); return service.history(actor,historyRequest(tripId)); }); }
