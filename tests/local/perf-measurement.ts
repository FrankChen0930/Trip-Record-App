import { expect, type Page, type Response } from '@playwright/test';
export type Timing={size:number;sample:string;run:number;warm:boolean;step:string;outcome:string;real_pg_ms:number|null;pglite_ms:null;error_code:string};
export async function measureAction(page:Page,meta:Omit<Timing,'step'|'outcome'|'real_pg_ms'|'pglite_ms'|'error_code'>,step:string,action:()=>Promise<void>,rows:Timing[],save:()=>void,validate:()=>void|Promise<void>=()=>{}) {
 const actions:{response:Response;start:number}[]=[];
 const starts=new Map<object,number>();
 const onRequest=(req:import('@playwright/test').Request)=>{if(req.headers()['next-action'])starts.set(req,performance.now());};
 const onResponse=(res:Response)=>{const start=starts.get(res.request());if(start!==undefined)actions.push({response:res,start});};
 page.on('request',onRequest);page.on('response',onResponse);
 const start=performance.now();
 let validating=false;
 try {
  await action();
  expect(actions.length).toBe(1);
  const elapsed=performance.now()-start;
  const pending:Timing[]=[];
  for(const a of actions) {
   const networkError=await a.response.finished();
   // Request timing uses the actual end of streamed action response, not UI wait completion.
   const timing=a.response.request().timing();
   pending.push({...meta,step:`${step}_server_action_http`,outcome:a.response.ok()&&!networkError?'success':'failure',real_pg_ms:a.response.ok()&&!networkError?timing.responseEnd:null,pglite_ms:null,error_code:networkError?'NETWORK':String(a.response.status())});
  }
  validating=true;
  await validate();
  validating=false;
  rows.push({...meta,step:`${step}_click_to_visible`,outcome:'success',real_pg_ms:elapsed,pglite_ms:null,error_code:''},...pending);
  return true;
 } catch(error) {
  const alert=page.getByRole('alert').filter({hasText:'操作未完成，請檢查內容後重試。輸入已保留。'});
  const actionFailed=await alert.isVisible()||actions.some(a=>!a.response.ok());
  const message=await alert.isVisible()?(await alert.textContent()??'').toLowerCase():'';
  const assertion=validating||(error instanceof Error&&('matcherResult' in error||error.name==='AssertionError'));
  const outcome=/57014|statement timeout|canceling statement/.test(message)?'timeout':'failure';
  for(const a of actions) rows.push({...meta,step:`${step}_server_action_http`,outcome,real_pg_ms:null,pglite_ms:null,error_code:outcome==='timeout'?'57014':assertion?'ASSERTION':String(a.response.status())+'_UI_NOT_READY'});
  rows.push({...meta,step:`${step}_click_to_visible`,outcome,real_pg_ms:null,pglite_ms:null,error_code:outcome==='timeout'?'57014':assertion?'ASSERTION':'ACTION_OR_UI_FAILURE'});
  // Assertion failures remain failed evidence; continue collecting the remaining samples.
  if(!actionFailed&&!assertion) throw error;
  return false;
 } finally {page.off('request',onRequest);page.off('response',onResponse);save();}
}
