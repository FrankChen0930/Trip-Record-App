'use server';
import { cookies } from 'next/headers';
import { randomUUID } from 'node:crypto';
import { AI_IMPORT } from '@/lib/featureFlags';
import type { ImportRequest } from '@/lib/domain/import-contract';
import { MockWorkspacePool } from '@/lib/import/workspace';
// MOCK identity is isolated by an HttpOnly cookie; it is NEVER a verified production actor.
const workspaces = new MockWorkspacePool();
// Fixed server expiry also frees idle sessions without another request.
const eviction = setInterval(() => workspaces.evictExpired(), 60_000);
eviction.unref();
async function workspace(tripId: string) {
  if (!AI_IMPORT) throw new Error('匯入功能尚未啟用');
  const jar = await cookies();
  let session = jar.get('mock-import-workspace')?.value;
  if (!session || !/^[a-f0-9-]{36}$/.test(session)) { session = randomUUID(); jar.set('mock-import-workspace', session, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 3600 }); }
  return workspaces.get(session, tripId);
}
type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };
async function result<T>(operation: () => Promise<T>): Promise<ActionResult<T>> {
  try { return {ok:true,data:await operation()}; }
  catch(error) { return {ok:false,error:error instanceof Error ? error.message : 'MOCK 操作失敗'}; }
}
export async function previewMock(tripId: string, text: string, atomic: boolean) {
  return result(async () => {
    if (Buffer.byteLength(text) > 1048576) throw new Error('MOCK 輸入超過 1 MB');
    const entry = await workspace(tripId), {service,actor}=entry;
    const request = service.parse(text);
    if (request.target.type !== 'trip' || request.target.id !== tripId) throw new Error('目標與目前旅程不同，請修正 JSON target；不會自動改寫目標');
    const preview = await service.preview(actor, text, atomic);
    workspaces.savePreview(entry, preview);
    return { preview, history: await service.history(actor, request) };
  });
}
export async function applyMock(tripId: string, selected: string[], hash: string) {
  return result(async () => {
    const { service, actor, previews } = await workspace(tripId);
    const preview = previews.get(hash);
    if (!preview) throw new Error('預覽已失效，請重新驗證');
    return service.apply(actor, preview, selected, hash);
  });
}
export async function undoMock(tripId: string, batchId: string) {
  return result(async () => { const { service, actor } = await workspace(tripId); return service.undo(actor, historyRequest(tripId), batchId); });
}
function historyRequest(tripId: string): ImportRequest { return { schema_version: '1.0', request_id: 'MOCK-history', target: {type:'trip',id:tripId}, mode:'preview', items:[] }; }
export async function historyMock(tripId: string) { return result(async () => { const {service,actor}=await workspace(tripId); return service.history(actor,historyRequest(tripId)); }); }
