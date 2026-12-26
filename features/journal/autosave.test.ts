import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as boundary from '../auth/sessionBoundary.ts';
// Run the real draft store with the same boundary; do not load SDKs or app env.
const drafts = {};
new Function('require', 'exports', ts.transpileModule(readFileSync('features/journal/drafts.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(() => boundary, drafts);

type Element = { type: unknown; props: Record<string, unknown> };
function journal(source: string, writes: { generation: number; content: string }[], unsafeScheduler = false) {
  // Negative control models the old timer-only protection. Bypass only R11's
  // new draft-store boundary in this deliberately unsafe fixture; all positive
  // assertions below continue to run the unmodified page with the real guards.
  if (unsafeScheduler) source = source.replace(
    '    operation.assert();\n    const savedDraft = getJournalDraft(tripId, activeDay, operation);',
    '    const savedDraft = undefined;',
  );
  const effects: (() => void | (() => void))[] = [];
  const refs: { current: unknown }[] = [];
  const jsx = (type: unknown, props: Record<string, unknown>): Element => ({ type, props });
  const exports: { default?: () => Element } = {};
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  new Function('require','exports','setTimeout','clearTimeout',compiled)((name: string) => {
    if(name.endsWith('.css')) return {};
    if(name==='@/components/ui' || name==='lucide-react') return {};
    if(name==='@/lib/scene') return {sceneFor:()=> 'coast'};
    if(name==='@/lib/featureFlags') return {DESTINATIONS:false};
    if(name==='@/features/destinations/hooks') return {useDestinations:()=>({query:{data:undefined}})};
    if(name==='@/features/journal/drafts') return drafts;
    if(name==='react/jsx-runtime') return {jsx,jsxs:jsx};
    if(name==='react') return {
      useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
      useState: (value: unknown) => [value,()=>{}],
      useRef: (value: unknown) => {const ref={current:value};refs.push(ref);return ref;},
      useMemo: (fn:()=>unknown) => fn(), useCallback: (fn:unknown) => fn,
      useEffect: (effect:()=>void|(()=>void)) => effects.push(effect),
    };
    if(name==='next/navigation') return {useParams:()=>({id:'demo-trip'})};
    if(name.includes('sessionBoundary')) return {...boundary,scheduleSessionTask:(task:()=>void)=>{
      if(!unsafeScheduler) return boundary.scheduleSessionTask(task,5);
      // Reproduce the pre-fix timer gap with an uncancellable delayed action.
      setTimeout(task,5); return ()=>{};
    }};
    if(name.includes('useTrip')) return {useTrip:()=>({data:{name:'Demo trip'}})};
    if(name.includes('useJournals')) return {useJournals:()=>({data:[{day:1,content:'Demo saved'}]})};
    if(name.includes('useSaveJournal')) return {useSaveJournal:()=>({isPending:false,mutate:(vars:{content:string})=>{
      const operation=boundary.captureSessionOperation();
      operation.assert();writes.push({generation:operation.generation,content:vars.content});
    }})};
    if(name.includes('Toast')) return {useToast:()=>({toast:()=>assert.fail('stale callback must not toast')})};
    if(name.includes('Sidebar')||name.includes('BottomTabs')) return {default:()=>null};
    throw new Error(`Unexpected dependency ${name}`);
  },exports,(task:()=>void)=>setTimeout(task,5),clearTimeout);
  let tree=exports.default!();
  while(typeof tree.type === "function") tree=tree.type(tree.props);
  const cleanups=effects.map(effect=>effect()).filter((value):value is ()=>void=>typeof value==='function');
  function find(node: unknown): Element | undefined {
    if(!node||typeof node!=='object') return;
    const element=node as Element;
    if(element.type==='textarea') return element;
    const children=element.props?.children;
    for(const child of Array.isArray(children)?children:[children]) {const result=find(child);if(result)return result;}
  }
  const editor=find(tree)!; assert.ok(editor);
  return {type:(content:string)=>(editor.props.onChange as (event:unknown)=>void)({target:{value:content}}),unmount:()=>cleanups.forEach(fn=>fn())};
}
const page='app/trip/[id]/journal/page.tsx';
const delay=()=>new Promise(resolve=>setTimeout(resolve,20));
test('RC8 actual JournalPage handler: unsafe scheduler reproduces cross-account write; fixed cancels A/B/A and unmount, refresh saves',async()=>{
  const identity=boundary.createIdentityBoundary(()=>boundary.resetSessionState());
  const current=readFileSync(page,'utf8');
  const writes:{generation:number;content:string}[]=[];
  identity('SIGNED_IN','demo-a');
  const old=journal(current,writes,true);old.type('Demo A draft');old.unmount();
  identity('SIGNED_IN','demo-b');await delay();
  assert.deepEqual(writes,[{generation:boundary.sessionGeneration(),content:'Demo A draft'}]);
  writes.length=0;
  identity('SIGNED_IN','demo-a');
  const fixed=journal(current,writes);fixed.type('Demo cancelled A');
  identity('SIGNED_IN','demo-b');identity('SIGNED_IN','demo-a');await delay();fixed.unmount();
  assert.deepEqual(writes,[]);
  const disposed=journal(current,writes);disposed.type('Demo unmounted');disposed.unmount();await delay();
  assert.deepEqual(writes,[]);
  const refreshed=journal(current,writes);refreshed.type('Demo current A');
  identity('TOKEN_REFRESHED','demo-a');await delay();refreshed.unmount();
  assert.deepEqual(writes,[{generation:boundary.sessionGeneration(),content:'Demo current A'}]);
});
