import { expect, type Page, type Response, type Request } from '@playwright/test';
import { sanitizedMessage } from '../../scripts/local/perf-results.mjs';

export type Timing={size:number;sample:string;run:number;warm:boolean;step:string;outcome:string;real_pg_ms:number|null;pglite_ms:null;error_code:string;error_message:string};
export type TimingMeta=Omit<Timing,'step'|'outcome'|'real_pg_ms'|'pglite_ms'|'error_code'|'error_message'>;

export function browserPerfPlan(env:NodeJS.ProcessEnv) {
 const sizes=(env.PERF_SIZES??'5,15,50,200').split(',').map(s=>Number(s.trim()));
 if(!sizes.length||sizes.some(s=>![5,15,50,200].includes(s))||new Set(sizes).size!==sizes.length) throw new Error('LOCAL_PERF_SIZES');
 const runs=Number(env.PERF_RUNS??'6');
 if(!Number.isSafeInteger(runs)||runs<1||runs>6) throw new Error('LOCAL_PERF_RUNS');
 return {sizes,runs};
}

// Next encodeReply serializes these plain arguments as a JSON array. Compare only
// the public prefix; never retain/log the token argument or the full request body.
// previewMock: [trip, reply, false, token, draft]; historyMock: [trip, token].
export function matchesAction(req:Request,trip:string,prefix:unknown[]) {
 if(req.method()!=='POST'||!req.headers()['next-action']||new URL(req.url()).pathname!==`/trip/${trip}/import`) return false;
 try {
  const args:unknown=JSON.parse(req.postData()??'');
  return Array.isArray(args)&&args[0]===trip&&prefix.every((value,i)=>JSON.stringify(args[i+1])===JSON.stringify(value));
 } catch {return false;}
}

// 5/15 have successful real DB reads in the coordinator's baseline. Harness/UI
// assertions at these sizes invalidate every label, including original/restored.
export function invalidSmallAssertions(rows:Timing[]) {
 return rows.filter(r=>[5,15].includes(r.size)&&r.error_code==='ASSERTION');
}
export type VisibilityTarget = { kind: 'preview' | 'receipt'; count: number };
type VisibilityClock = { elapsed: number | null; stop: () => void };

// Record in the page at the actual click and the first ready animation frame.
// Playwright assertions still validate the result, but their retry cadence does
// not set the timestamp. A background/throttled tab can still delay a frame.
export async function armVisibilityClock(page: Page, target: VisibilityTarget) {
 await page.evaluate(target => {
  const host = window as typeof window & { __tripPerfClock?: VisibilityClock };
  host.__tripPerfClock?.stop();
  let clicked: number | null = null, frame = 0;
  const clock: VisibilityClock = { elapsed: null, stop: () => {
   cancelAnimationFrame(frame);
   document.removeEventListener('click', click, true);
  } };
  const visible = (node: Element | null) => !!node && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
  const ready = () => {
   if (target.kind === 'receipt') {
    const receipt = document.querySelector('.import-receipt');
    return visible(receipt) && Array.from(receipt?.querySelectorAll('h2') ?? []).some(h => h.textContent === '匯入收據') && !!receipt?.textContent?.includes(`新增 ${target.count} 筆`);
   }
   const preview = document.querySelector('.import-preview');
   const inputs = preview?.querySelectorAll<HTMLInputElement>('.import-item input[type="checkbox"]:not(:disabled)');
   return visible(preview) && Array.from(preview?.querySelectorAll('h2') ?? []).some(h => h.textContent === '匯入預覽') &&
    preview?.querySelectorAll('.import-item').length === target.count && !!inputs?.length && Array.from(inputs).every(visible);
  };
  const tick = () => {
   if (clicked !== null && ready()) {
    clock.elapsed = performance.now() - clicked;
    clock.stop();
   } else frame = requestAnimationFrame(tick);
  };
  const click = (event: MouseEvent) => {
   const button = event.target instanceof Element ? event.target.closest('button') : null;
   const label = target.kind === 'receipt' ? '套用至 本機合成資料庫' : '預覽候選';
   if (clicked === null && button?.textContent?.trim() === label) {
    clicked = performance.now();
    frame = requestAnimationFrame(tick);
   }
  };
  document.addEventListener('click', click, true);
  host.__tripPerfClock = clock;
 }, target);
}
export async function readVisibilityClock(page: Page) {
 return page.evaluate(() => (window as typeof window & { __tripPerfClock?: VisibilityClock }).__tripPerfClock?.elapsed ?? null);
}
export async function stopVisibilityClock(page: Page) {
 await page.evaluate(() => {
  const host = window as typeof window & { __tripPerfClock?: VisibilityClock };
  host.__tripPerfClock?.stop();
  delete host.__tripPerfClock;
 });
}

export async function measureAction(page:Page,meta:TimingMeta,step:string,action:()=>Promise<void>,rows:Timing[],save:()=>void,validate:()=>void|Promise<void>=()=>{},matchRequest:(req:Request)=>boolean=req=>!!req.headers()['next-action'],visibility?:VisibilityTarget,captureFailure:(error:unknown)=>void=()=>{}) {
 const actions:{response:Response;start:number}[]=[];
 const starts=new Map<object,number>();
 const onRequest=(req:import('@playwright/test').Request)=>{if(matchRequest(req))starts.set(req,performance.now());};
 const onResponse=(res:Response)=>{const start=starts.get(res.request());if(start!==undefined)actions.push({response:res,start});};
 page.on('request',onRequest);page.on('response',onResponse);
 const start=performance.now();
 let validating=false;
 try {
  if(visibility) await armVisibilityClock(page,visibility);
  await action();
  expect(starts.size,'Exactly one matching action request (history requests are excluded)').toBe(1);
  expect(actions.length,'Matching action must return a response before the UI is ready').toBe(1);
  if(visibility) await page.waitForFunction(() => (window as typeof window & { __tripPerfClock?: VisibilityClock }).__tripPerfClock?.elapsed != null,undefined,{polling:'raf'});
  const elapsed=visibility ? await readVisibilityClock(page) : performance.now()-start;
  expect(elapsed,'Visibility clock must observe the actual click and a ready frame').not.toBeNull();
  const pending:Timing[]=[];
  for(const a of actions) {
   const networkError=await a.response.finished();
   // Request timing uses the actual end of streamed action response, not UI wait completion.
   const timing=a.response.request().timing();
   pending.push({...meta,step:`${step}_server_action_http`,outcome:a.response.ok()&&!networkError?'success':'failure',real_pg_ms:a.response.ok()&&!networkError?timing.responseEnd:null,pglite_ms:null,error_code:networkError?'NETWORK':String(a.response.status()),error_message:networkError?sanitizedMessage(networkError.message):a.response.ok()?'':`HTTP ${a.response.status()}`});
  }
  validating=true;
  await validate();
  validating=false;
  rows.push({...meta,step:`${step}_click_to_visible`,outcome:'success',real_pg_ms:elapsed,pglite_ms:null,error_code:'',error_message:''},...pending);
  return true;
 } catch(error) {
  captureFailure(error);
  const alert=page.getByRole('alert').filter({hasText:'操作未完成，請檢查內容後重試。輸入已保留。'});
  const actionFailed=await alert.isVisible()||actions.some(a=>!a.response.ok());
  const message=await alert.isVisible()?(await alert.textContent()??'').toLowerCase():'';
  const assertion=validating||(error instanceof Error&&('matcherResult' in error||error.name==='AssertionError'));
  const outcome=!validating&&/57014|statement timeout|canceling statement/.test(message)?'timeout':'failure';
  const error_message=sanitizedMessage([error instanceof Error?error.message:String(error),message].filter(Boolean).join(' | ').replace(/\u001b\[[0-9;]*m/g,''));
  rows.push({...meta,step:`${step}_server_action_http`,outcome,real_pg_ms:null,pglite_ms:null,error_code:outcome==='timeout'?'57014':assertion?'ASSERTION':actions.length?String(actions[0].response.status())+'_UI_NOT_READY':'ACTION_NOT_OBSERVED',error_message});
  rows.push({...meta,step:`${step}_click_to_visible`,outcome,real_pg_ms:null,pglite_ms:null,error_code:outcome==='timeout'?'57014':assertion?'ASSERTION':'ACTION_OR_UI_FAILURE',error_message});
  // Assertion failures remain failed evidence; continue collecting the remaining samples.
  if(!actionFailed&&!assertion) throw error;
  return false;
 } finally {page.off('request',onRequest);page.off('response',onResponse);if(visibility)await stopVisibilityClock(page);save();}
}
