/** Framework independent; verified actors and current permissions come from trusted adapters. */
import { createHash } from 'node:crypto';
import { canonical, contentDigest, parseImport, planImport, planMerge, makePreview } from '../domain/import-contract.ts';
import type { ImportRequest, ImportPermission, MatchPlace, PlannedImport, WriteOperation, ImportItem, UndoPlan } from '../domain/import-contract.ts';
export const classifications = ['NEW', 'FILL_BLANKS', 'DUPLICATE', 'CONFLICT', 'REQUIRES_CONFIRMATION', 'REJECTED'] as const;
export type Classification = typeof classifications[number];
export interface VerifiedActor { readonly id: string }
export interface Clock { now(): string }
export interface IdGenerator { next(): string }
export interface ExistingRecord { id: string; kind: ImportItem['kind']; payload: ImportItem['payload']; sources: ImportItem['sources'] }
export interface Snapshot { version: string; places: MatchPlace[]; records?: ExistingRecord[] }
export interface ImportAuthorizer {
  /** MUST resolve current session actor/target grants, including nested scopes and lifecycle. */
  authorize(actor: VerifiedActor, request: ImportRequest): Promise<ImportPermission>;
}
export interface PreviewItem { item: ImportItem; classification: Classification; reasons: string[]; before: Record<string, unknown>; after: Record<string, unknown>; warnings: string[]; targetId?: string; duplicateOf?: string }
export interface Preview { hash: string; request: ImportRequest; actorId: string; snapshot: Snapshot; items: PreviewItem[]; atomic: boolean; writeNowRefs: string[]; confirmableRefs: string[] }
export interface Receipt { batchId: string; actorId: string; target: ImportRequest['target']; requestId: string; digest: string; at: string; counts: Record<Classification, number>; createdIds: string[]; updatedIds: string[]; pending: PreviewItem[]; warnings: string[]; committed: Record<string, string>; appliedHashes: string[]; sources?: {client_ref:string; target_id:string; sources:ImportItem['sources']}[] }
export interface ApplyInput { preview: Preview; receipt: Receipt; operations: WriteOperation[] }
export interface ImportRepository {
  read(actor: VerifiedActor, request: ImportRequest): Promise<Snapshot>;
  /** A complete same-request history may be reused; bounded adapters must still look up the receipt. */
  find(actor: VerifiedActor, request: ImportRequest, history?: Receipt[]): Promise<Receipt | undefined>;
  /** CAS version, unique actor/target/request, row changes AND receipt in ONE transaction. */
  apply(input: ApplyInput): Promise<Receipt>;
  history(actor: VerifiedActor, target: ImportRequest['target']): Promise<Receipt[]>;
  batch(actor: VerifiedActor, target: ImportRequest['target'], batchId: string): Promise<Receipt | undefined>;
  undo(actor: VerifiedActor, batchId: string): Promise<UndoPlan>;
}
export class ImportValidationError extends Error {
  issues: { path: string; reason: string }[];
  constructor(issues: { path: string; reason: string }[]) { super(issues.map(i => `${i.path}: ${i.reason}`).join('\n')); this.issues = issues; }
}
const digest = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');
const hashPreview = (p: Omit<Preview, 'hash'>) => digest(p);
export class ImportService {
  private repository: ImportRepository; private authorizer: ImportAuthorizer; private clock: Clock; private ids: IdGenerator;
  constructor(repository: ImportRepository, authorizer: ImportAuthorizer, clock: Clock, ids: IdGenerator) { this.repository=repository;this.authorizer=authorizer;this.clock=clock;this.ids=ids; }
  parse(text: string): ImportRequest {
    const result = parseImport(text);
    if (!result.ok) throw new ImportValidationError(result.issues);
    return result.request;
  }
  private async permission(actor: VerifiedActor, request: ImportRequest) {
    const p = await this.authorizer.authorize(actor, request);
    if (!actor.id || p.actorMemberId !== actor.id || !p.canWrite || !p.allowedTargets.some(t => canonical(t) === canonical(request.target))) throw new Error('Permission denied');
    return p;
  }
  async preview(actor: VerifiedActor, text: string, atomic = false): Promise<Preview> {
    const request = this.parse(text), permission = await this.permission(actor, request);
    const snapshot = await this.repository.read(actor, request);
    const committedReceipt = await this.repository.find(actor, request);
    return this.buildPreview(actor, request, permission, snapshot, committedReceipt, atomic);
  }
  /** One request only: return the same history used for the idempotency check. */
  async previewWithHistory(actor: VerifiedActor, text: string, atomic = false): Promise<{ preview: Preview; history: Receipt[] }> {
    const request = this.parse(text), permission = await this.permission(actor, request);
    const history = await this.repository.history(actor, request.target);
    const prior = await this.repository.find(actor, request, history);
    if (prior && prior.digest !== contentDigest(request)) throw new Error('Idempotency content conflict');
    const snapshot = await this.repository.read(actor, request);
    return { preview: this.buildPreview(actor, request, permission, snapshot, prior, atomic), history };
  }
  private buildPreview(actor: VerifiedActor, request: ImportRequest, permission: ImportPermission, snapshot: Snapshot, committedReceipt: Receipt | undefined, atomic: boolean): Preview {
    atomic = atomic || permission.atomicBatch === true;
    const plan = planImport(request, { ...permission, atomicBatch: atomic }, { now: this.clock.now(), version: snapshot.version, places: snapshot.places });
    const items = request.items.map((item,index) => {
      const row = plan.response.items.find(r => r.client_ref === item.client_ref)!;
      const merge = ['place', 'candidate', 'favorite'].includes(item.kind) ? planMerge({ ...item.payload, ...(permission.candidateTarget && item.intent ? {intent:item.intent} : {}) }, snapshot.places, permission.candidateTarget) : undefined;
      // Batch-local references are not stable identity across requests. Never merge them by text.
      const repeated = request.items.slice(0,index).find(old => canonical([old.kind,old.payload,old.sources,old.depends_on,old.intent ?? null]) === canonical([item.kind,item.payload,item.sources,item.depends_on,item.intent ?? null]));
      const identical = !item.depends_on.length && merge?.result !== 'pending_review' ? snapshot.records?.find(r => r.kind === item.kind && canonical(r.payload) === canonical(item.payload) && canonical(r.sources) === canonical(item.sources)) : undefined;
      const classification: Classification = committedReceipt && Object.hasOwn(committedReceipt.committed,item.client_ref) ? 'DUPLICATE' : row.result === 'rejected' ? 'REJECTED' : (identical || repeated) ? 'DUPLICATE' : merge?.result === 'pending_review' ? 'CONFLICT' : row.result === 'pending_review' ? 'REQUIRES_CONFIRMATION' : row.result === 'filled' ? 'FILL_BLANKS' : row.result === 'skipped' ? 'DUPLICATE' : 'NEW';
      return { item, classification, ...(repeated ? {duplicateOf:repeated.client_ref} : {}), ...((identical?.id ?? merge?.targetId) ? {targetId: identical?.id ?? merge?.targetId} : {}), reasons: row.conflict_reasons, before: snapshot.places.find(p => p.id === merge?.targetId)?.fields ?? {}, after: item.payload, warnings: [...row.warnings, ...item.sources.filter(s => s.status !== 'verified').map(s => `${s.field}：待查證／推估；檢查日不是公告日`)] };
    });
    const binding = makePreview(request, permission, snapshot.version, snapshot.places);
    binding.confirmed = true;
    const confirmedPlan = planImport(request, { ...permission, atomicBatch: atomic }, { now: this.clock.now(), version: snapshot.version, places: snapshot.places, preview: binding });
    const eligible = (ops: WriteOperation[]) => ops.filter(op => !items.some(i => i.item.client_ref === op.clientRef && i.classification === 'DUPLICATE')).map(op => op.clientRef);
    const body = { request, actorId: actor.id, snapshot, items, atomic, writeNowRefs: atomic ? [] : eligible(plan.operations), confirmableRefs: eligible(confirmedPlan.operations) };
    return structuredClone({ ...body, hash: hashPreview(body) });
  }
  async apply(actor: VerifiedActor, preview: Preview, selection: string[], confirmationHash?: string): Promise<Receipt> {
    // Revalidate even replays. No file-provided identity or trust in mutable preview objects.
    const request = this.parse(JSON.stringify(preview.request)), permission = await this.permission(actor, request);
    const { hash, ...body } = preview;
    if (actor.id !== preview.actorId || hash !== hashPreview(body)) throw new Error('Invalid preview');
    if (confirmationHash && confirmationHash !== hash) throw new Error('Confirmation does not match preview');
    const prior = await this.repository.find(actor, request);
    if (prior && prior.digest !== contentDigest(request)) throw new Error('Idempotency content conflict');
    // Fresh for this apply; never reuse the browser preview or a previous request.
    const snapshot = await this.repository.read(actor, request);
    if (prior) {
      const recheck = planImport(request, permission, { now: this.clock.now(), version: snapshot.version, places: snapshot.places });
      if (recheck.response.items.some(i => i.result === 'rejected' && !preview.items.some(old => old.item.client_ref === i.client_ref && old.classification === 'REJECTED')) || (prior.updatedIds.length > 0 && !permission.canFillSharedPlaces)) throw new Error('Permission denied: scope revoked');
      if (!confirmationHash || prior.appliedHashes.includes(hash) || !prior.pending.some(i => selection.includes(i.item.client_ref))) return prior;
    }
    const fresh = this.buildPreview(actor, request, permission, snapshot, prior, preview.atomic);
    if (fresh.hash !== hash) {
      // A concurrent caller may commit this very plan between find and read.
      const raced = await this.repository.find(actor, request);
      if (raced?.digest === contentDigest(request) && raced.appliedHashes.includes(hash)) return raced;
      throw new Error('Preview invalidated; recalculate');
    }
    const confirmed = confirmationHash === hash;
    if (preview.atomic && !confirmed) throw new Error('Atomic batch requires confirmation');
    const selected = new Set(selection);
    if (selected.size !== selection.length || selection.some(ref => !request.items.some(i => i.client_ref === ref))) throw new Error('Invalid selection');
    const satisfied = (ref: string): boolean => {
      const item = preview.items.find(i => i.item.client_ref === ref);
      if (item?.duplicateOf) return satisfied(item.duplicateOf);
      return Object.hasOwn(prior?.committed ?? {},ref) || selected.has(ref) || (item?.classification === 'DUPLICATE' && !!item.targetId);
    };
    for (const item of request.items.filter(i => selected.has(i.client_ref))) {
      if (item.depends_on.some(ref => !satisfied(ref))) throw new Error(`Select dependency for ${item.client_ref}`);
    }
    const binding = makePreview(request, permission, preview.snapshot.version, preview.snapshot.places);
    binding.confirmed = confirmed;
    const plan: PlannedImport = planImport(request, { ...permission, atomicBatch: preview.atomic }, { now: this.clock.now(), version: preview.snapshot.version, places: preview.snapshot.places, preview: binding });
    const operations = plan.operations.filter(op => !Object.hasOwn(prior?.committed ?? {},op.clientRef) && selected.has(op.clientRef) && !preview.items.some(i => i.item.client_ref === op.clientRef && i.classification === 'DUPLICATE'));
    // Never turn uncertain matches into overwrite operations, even after confirmation.
    const pending = preview.items.filter(i => !Object.hasOwn(prior?.committed ?? {},i.item.client_ref) && !operations.some(op => op.clientRef === i.item.client_ref) && i.classification !== 'DUPLICATE' && i.classification !== 'REJECTED');
    if (preview.atomic && (pending.length || preview.items.some(i => i.classification === 'REJECTED'))) throw new Error('Atomic batch has unresolved items');
    const counts = Object.fromEntries(classifications.map(c => [c, preview.items.filter(i => i.classification === c).length])) as Record<Classification, number>;
    return this.repository.apply({ preview, operations, receipt: { batchId: prior?.batchId ?? this.ids.next(), actorId: actor.id, target: request.target, requestId: request.request_id, digest: contentDigest(request), at: this.clock.now(), counts, createdIds: prior?.createdIds ?? [], updatedIds: prior?.updatedIds ?? [], committed: prior?.committed ?? {}, appliedHashes: prior?.appliedHashes ?? [], pending, warnings: preview.items.flatMap(i => i.warnings) } });
  }
  async history(actor: VerifiedActor, request: ImportRequest) { await this.permission(actor, request); return this.repository.history(actor, request.target); }
  async undo(actor: VerifiedActor, request: ImportRequest, batchId: string) { const permission=await this.permission(actor, request); const receipt=await this.repository.batch(actor,request.target,batchId); if (!receipt) throw new Error('Batch not found'); if(receipt.updatedIds.length && !permission.canFillSharedPlaces) throw new Error('Permission denied: shared write revoked'); return this.repository.undo(actor, batchId); }
}
