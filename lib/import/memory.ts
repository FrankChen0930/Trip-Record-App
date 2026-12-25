/** MOCK ONLY. Volatile memory, never a production persistence adapter. */
import { canonical, contentDigest, planUndo, planMerge } from '../domain/import-contract.ts';
import type { ImportRequest, ImportTarget, MatchPlace, Payload, ImportPermission, ImportKind, UndoRow } from '../domain/import-contract.ts';
import type { ApplyInput, ImportAuthorizer, ImportRepository, Receipt, VerifiedActor } from './service.ts';
interface Row { id: string; payload: Payload; sources: unknown[]; version: number; kind: ImportKind; target: ImportTarget; inputPayload: Payload }
interface Change { id: string; before?: Row; beforePlace?: MatchPlace; written: Row; undone: boolean }
export interface MemoryUsage { rows: number; places: number; receipts: number; changes: number; bytes: number }
export interface MemoryLimits extends MemoryUsage { history: number }
export const MOCK_LIMITS: MemoryLimits = { rows: 1000, places: 500, receipts: 100, changes: 2000, bytes: 8 * 1024 * 1024, history: 20 };
export const memoryBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
export function enforceMemory(usage: MemoryUsage, limits: MemoryUsage) {
  if ((['rows','places','receipts','changes','bytes'] as const).some(k => usage[k] > limits[k])) throw new Error('MOCK 工作區容量已滿，請稍後重新開始');
}
export class InMemoryImportRepository implements ImportRepository {
  private limits: MemoryLimits;
  private reserve?: (usage: MemoryUsage) => void;
  constructor(limits: Partial<MemoryLimits> = {}, reserve?: (usage: MemoryUsage) => void) { this.limits={...MOCK_LIMITS,...limits}; this.reserve=reserve; }
  usage(rows=this.rows, places=this.places, receipts=this.receipts, changes=this.changes): MemoryUsage {
    return { rows:rows.size,places:places.length,receipts:receipts.size,changes:[...changes.values()].reduce((n,c)=>n+c.length,0),bytes:memoryBytes([[...rows],places,[...receipts],[...changes],[...this.usageFlags]]) };
  }
  rows = new Map<string, Row>();
  places: MatchPlace[] = [];
  private usageFlags = new Map<string, Partial<Pick<UndoRow, 'scheduled' | 'hasNotes' | 'referenced' | 'hasPayment'>>>();
  private revision = 0;
  private receipts = new Map<string, Receipt>();
  private changes = new Map<string, Change[]>();
  private key(actor: VerifiedActor, r: ImportRequest) { return canonical([actor.id, r.target, r.request_id]); }
  async read(_actor: VerifiedActor, request: ImportRequest) { return JSON.parse(JSON.stringify({ version: String(this.revision), places: this.places, records: [...this.rows.values()].filter(r => canonical(r.target) === canonical(request.target)).map(r => ({id:r.id,kind:r.kind,payload:r.inputPayload,sources:r.sources})) })); }
  async find(actor: VerifiedActor, request: ImportRequest) { return structuredClone(this.receipts.get(this.key(actor, request))); }
  async apply({ preview, operations, receipt }: ApplyInput) {
    const key = this.key({ id: receipt.actorId }, preview.request), old = this.receipts.get(key);
    if (old) {
      if (old.digest !== contentDigest(preview.request)) throw new Error('Idempotency content conflict');
      if (old.appliedHashes.includes(preview.hash) || operations.every(op => Object.hasOwn(old.committed,op.clientRef))) return structuredClone(old);
      if (receipt.batchId !== old.batchId || canonical(receipt.committed) !== canonical(old.committed)) throw new Error('Preview invalidated');
    }
    receipt=structuredClone(receipt);
    operations=operations.filter(op=>!Object.hasOwn(old?.committed ?? {},op.clientRef));
    if (preview.snapshot.version !== String(this.revision)) throw new Error('Preview invalidated');
    // Stage copies; no awaits between CAS and publishing all maps.
    const next = structuredClone(this.rows), places = structuredClone(this.places), changes: Change[] = structuredClone(this.changes.get(receipt.batchId) ?? []);
    for (const op of operations) {
      const originalItem = preview.request.items.find(i => i.client_ref === op.clientRef)!;
      if (op.targetId && ['fill','link'].includes(op.action)) {
        const merge = planMerge(originalItem.payload, places);
        if (merge.result === 'pending_review') throw new Error('Concurrent field conflict within batch');
        if (op.action === 'link' && Object.keys(merge.fills).length) {
          const objective = places.find(p => p.id === op.targetId);
          if (!objective) throw new Error('Missing shared place');
          const before = next.get(objective.id) ?? {id:objective.id,kind:'place' as const,target:preview.request.target,inputPayload:{},payload:Object.fromEntries(Object.entries(objective.fields).map(([k,c])=>[k,c.value])),sources:[],version:0};
          const written = { ...structuredClone(before), payload:{...before.payload,...merge.fills}, sources:[...before.sources,...structuredClone(op.sources)],version:before.version+1 };
          changes.push({id:objective.id,before:structuredClone(before),beforePlace:structuredClone(objective),written:structuredClone(written),undone:false});
          next.set(objective.id,written);receipt.updatedIds.push(objective.id);
          for(const [key,value] of Object.entries(merge.fills)) objective.fields[key]={value};
        }
      }
      const id = op.action === 'fill' && op.targetId ? op.targetId : `${receipt.batchId}:${op.clientRef}`;
      let before = next.get(id);
      const place = places.find(p => p.id === id);
      if (!before && place) before = { id, payload: Object.fromEntries(Object.entries(place.fields).map(([k,c]) => [k,c.value])), sources: [], version: 0, kind: 'place', target: preview.request.target, inputPayload: {} };
      if (op.action === 'fill' && !before) throw new Error('Missing fill target');
      const payload = structuredClone(op.payload);
      const resolve = (ref: string): string => {
        if (Object.hasOwn(receipt.committed,ref)) return receipt.committed[ref];
        const dependency = operations.find(o => o.clientRef === ref);
        if (dependency) return dependency.action === 'fill' && dependency.targetId ? dependency.targetId : `${receipt.batchId}:${dependency.clientRef}`;
        const duplicate = preview.items.find(i => i.item.client_ref === ref && i.classification === 'DUPLICATE');
        if (duplicate?.targetId) return duplicate.targetId;
        if (duplicate?.duplicateOf) return resolve(duplicate.duplicateOf);
        throw new Error('Unresolved dependency');
      };
      for (const field of ['place_ref','item_ref']) if (typeof payload[field] === 'string') payload[field] = resolve(payload[field]);
      const written = { id, kind: op.kind, target: structuredClone(preview.request.target), inputPayload: structuredClone(preview.request.items.find(i=>i.client_ref===op.clientRef)!.payload), payload: { ...before?.payload, ...payload }, sources: [...(before?.sources ?? []), ...structuredClone(op.sources)], version: (before?.version ?? 0) + 1 };
      Object.defineProperty(receipt.committed,op.clientRef,{value:id,enumerable:true,writable:true,configurable:true});
      next.set(id, written); changes.push({ id, before: structuredClone(before), beforePlace: structuredClone(place), written: structuredClone(written), undone: false });
      (before ? receipt.updatedIds : receipt.createdIds).push(id);
      if (place) for (const [key,value] of Object.entries(op.payload)) place.fields[key] = { value };
      else if (op.kind === 'place') places.push({ id, name: String(op.payload.name_zh ?? op.payload.name_local ?? ''), address: typeof op.payload.address === 'string' ? op.payload.address : undefined, mapIds: op.payload.map_ids as Record<string,string> | undefined, officialBranchId: typeof op.payload.official_branch_id === 'string' ? op.payload.official_branch_id : undefined, fields: Object.fromEntries(Object.entries(op.payload).map(([k,value]) => [k,{value}])) });
    }
    receipt.createdIds = [...new Set(receipt.createdIds)]; receipt.updatedIds = [...new Set(receipt.updatedIds)];
    if (operations.length) receipt.appliedHashes.push(preview.hash);
    const nextChanges = new Map(this.changes), nextReceipts = new Map(this.receipts);
    nextChanges.set(receipt.batchId, [...changes.reduce((all,change) => {
      const previous=all.get(change.id);
      all.set(change.id,previous ? {...previous,written:change.written} : change);
      return all;
    },new Map<string,Change>()).values()]);
    nextReceipts.set(key,structuredClone(receipt));
    const usage=this.usage(next,places,nextReceipts,nextChanges);
    enforceMemory(usage,this.limits); this.reserve?.(usage);
    this.rows=next; this.places=places; this.changes=nextChanges; this.receipts=nextReceipts; this.revision++;
    return structuredClone(receipt);
  }
  async batch(actor: VerifiedActor, target: ImportTarget, batchId: string) { return structuredClone([...this.receipts.values()].find(r=>r.batchId===batchId && r.actorId===actor.id && canonical(r.target)===canonical(target))); }
  async history(actor: VerifiedActor, target: ImportTarget) { return structuredClone([...this.receipts.values()].filter(r => r.actorId === actor.id && canonical(r.target) === canonical(target)).slice(-this.limits.history).reverse()); }
  /** Test fixture edit simulates another person's work and invalidates previews. */
  edit(id: string, patch: Payload) { const row = this.rows.get(id); if (!row) throw new Error('Row not found'); row.payload = { ...row.payload, ...patch }; row.inputPayload={...row.inputPayload,...patch};const place=this.places.find(p=>p.id===id);if(place) for(const [key,value] of Object.entries(patch)) place.fields[key]={value};row.version++; this.revision++; }
  markUsage(id: string, usage: Partial<Pick<UndoRow, 'scheduled' | 'hasNotes' | 'referenced' | 'hasPayment'>>) { this.usageFlags.set(id, usage); this.revision++; }
  async undo(actor: VerifiedActor, batchId: string) {
    if (![...this.receipts.values()].some(r => r.batchId === batchId && r.actorId === actor.id)) throw new Error('Permission denied');
    const changes = this.changes.get(batchId) ?? [];
    const rows: UndoRow[] = changes.map(c => ({ id: c.id, batchId, scheduled: false, hasNotes: false, referenced: [...this.rows.values()].some(r => !changes.some(change => change.id === r.id) && ['place_ref','item_ref','place_id'].some(k => r.payload[k] === c.id)), hasPayment: false, ...this.usageFlags.get(c.id), changedByOthers: canonical(this.rows.get(c.id) ?? null) !== canonical(c.written), undone: c.undone }));
    // Keep parent rows referenced by a protected survivor, including same-batch rows.
    let result = planUndo(rows, batchId, true);
    for (;;) {
      const survivors = [...this.rows.values()].filter(r => !result.undoableIds.includes(r.id));
      let changed = false;
      for (const row of rows) if (!row.referenced && survivors.some(r => r.id !== row.id && ['place_ref','item_ref','place_id'].some(k => r.payload[k] === row.id))) { row.referenced = true; changed = true; }
      if (!changed) break;
      result = planUndo(rows, batchId, true);
    }
    const next=structuredClone(this.rows), places=structuredClone(this.places), nextChanges=new Map(this.changes);
    const staged=structuredClone(changes);
    for (const change of staged.filter(c => result.undoableIds.includes(c.id))) {
      if (change.before) next.set(change.id, structuredClone(change.before)); else next.delete(change.id);
      const placeIndex = places.findIndex(p => p.id === change.id);
      if (placeIndex >= 0) {
        if (!change.before) places.splice(placeIndex, 1);
        else if (change.beforePlace) places[placeIndex] = structuredClone(change.beforePlace);
      }
      change.undone = true;
    }
    nextChanges.set(batchId,staged);
    const usage=this.usage(next,places,this.receipts,nextChanges);
    enforceMemory(usage,this.limits);this.reserve?.(usage);
    this.rows=next;this.places=places;this.changes=nextChanges;
    if (result.undoableIds.length) this.revision++;
    return result;
  }
}
export class MockImportAuthorizer implements ImportAuthorizer {
  enabled = true;
  private actorId: string; private target: ImportTarget; private scopes: { listIds: string[]; planIds: string[]; memberIds: string[] };
  constructor(actorId: string, target: ImportTarget, scopes = { listIds: [] as string[], planIds: [] as string[], memberIds: [] as string[] }) { this.actorId=actorId;this.target=target;this.scopes=scopes; }
  async authorize(actor: VerifiedActor): Promise<ImportPermission> {
    return { actorMemberId: actor.id, canWrite: this.enabled && actor.id === this.actorId, allowedTargets: [this.target], scopes: [{ target: this.target, ...this.scopes }], canFillSharedPlaces: true, allowPersonalPreferences: false };
  }
}
