/** MOCK process-local safety limits. These are lab resource guards, not product storage quotas (§2.2). */
import { randomUUID } from 'node:crypto';
import { ImportService, type Preview } from './service.ts';
import { InMemoryImportRepository, MockImportAuthorizer, MOCK_LIMITS, enforceMemory, memoryBytes, type MemoryLimits, type MemoryUsage } from './memory.ts';
interface Workspace {
  service: ImportService; actor: {id:string}; repository: InMemoryImportRepository;
  previews: Map<string,Preview>; createdAt:number; rateAt:number; requests:number;
}
interface Options {
  now:()=>number; ttlMs:number; maxWorkspaces:number; previewCount:number;
  rateRequests:number; rateWindowMs:number; local:Partial<MemoryLimits>; global:Partial<MemoryUsage>;
}
const GLOBAL_LIMITS: MemoryUsage={rows:5000,places:2500,receipts:500,changes:10000,bytes:32*1024*1024};
export class MockWorkspacePool {
  private entries=new Map<string,Workspace>();
  private options:Options;
  constructor(options:Partial<Options>={}) {
    this.options={now:Date.now,ttlMs:3600000,maxWorkspaces:50,previewCount:8,rateRequests:60,rateWindowMs:60000,local:{},global:{},...options};
  }
  get size(){return this.entries.size;}
  evictExpired(){const now=this.options.now();for(const [key,e] of this.entries) if(now-e.createdAt>=this.options.ttlMs)this.entries.delete(key);}
  private alive(entry:Workspace){this.evictExpired();if(![...this.entries.values()].includes(entry))throw new Error('MOCK 工作區已到期，請重新預覽');}
  usage(replace?:Workspace,next?:MemoryUsage,previews?:Map<string,Preview>):MemoryUsage {
    const total:MemoryUsage={rows:0,places:0,receipts:0,changes:0,bytes:0};
    for(const [key,e] of this.entries){const u=e===replace&&next?next:e.repository.usage();for(const k of Object.keys(total) as (keyof MemoryUsage)[])total[k]+=u[k];total.bytes+=memoryBytes([key,[...(e===replace&&previews?previews:e.previews)]]);}
    return total;
  }
  private reserve(entry:Workspace,next:MemoryUsage,previews=entry.previews){
    this.alive(entry);
    enforceMemory({...next,bytes:next.bytes+memoryBytes([...previews])},{...MOCK_LIMITS,...this.options.local});
    enforceMemory(this.usage(entry,next,previews),{...GLOBAL_LIMITS,...this.options.global});
  }
  get(session:string,tripId:string):Workspace {
    this.evictExpired();
    if(!session || !tripId || session.length>200 || tripId.length>200)throw new Error('MOCK 工作區識別無效');
    const key=JSON.stringify([session,tripId]);let entry=this.entries.get(key);const now=this.options.now();
    if(!entry){
      if(this.entries.size>=this.options.maxWorkspaces)throw new Error('MOCK 工作區容量已滿，請稍後重新開始');
      const actor={id:`MOCK-${session}`},target={type:'trip' as const,id:tripId};
      const repository=new InMemoryImportRepository(this.options.local,usage=>this.reserve(created,usage));
      const service=new ImportService(repository,new MockImportAuthorizer(actor.id,target),{now:()=>new Date(this.options.now()).toISOString()},{next:()=>`MOCK-${randomUUID()}`});
      const created:Workspace={actor,repository,service,previews:new Map(),createdAt:now,rateAt:now,requests:0};
      this.entries.set(key,created);
      try{this.reserve(created,repository.usage());}catch(error){this.entries.delete(key);throw error;}
      entry=created;
    }
    if(now-entry.rateAt>=this.options.rateWindowMs){entry.rateAt=now;entry.requests=0;}
    if(entry.requests>=this.options.rateRequests)throw new Error('MOCK 操作過於頻繁，請稍後重試');
    entry.requests++;return entry;
  }
  savePreview(entry:Workspace,preview:Preview){
    const next=new Map(entry.previews);next.delete(preview.hash);
    while(next.size>=this.options.previewCount)next.delete(next.keys().next().value!);
    next.set(preview.hash,structuredClone(preview));this.reserve(entry,entry.repository.usage(),next);entry.previews=next;
  }
}
