import { expect, type Page, type Response } from '@playwright/test';
export type Timing={size:number;sample:string;run:number;warm:boolean;step:string;outcome:string;real_pg_ms:number|null;pglite_ms:null;error_code:string};
export async function measureAction(page:Page,meta:Omit<Timing,'step'|'outcome'|'real_pg_ms'|'pglite_ms'|'error_code'>,step:string,action:()=>Promise<void>,rows:Timing[],save:()=>void) {
 const actions:{response:Response;start:number}[]=[];
 const starts=new Map<object,number>();
 const onRequest=(req:import('@playwright/test').Request)=>{if(req.headers()['next-action'])starts.set(req,performance.now());};
 const onResponse=(res:Response)=>{const start=starts.get(res.request());if(start!==undefined)actions.push({response:res,start});};
 page.on('request',onRequest);page.on('response',onResponse);
 const start=performance.now();
 try {
  await action();
  expect(actions.length).toBe(1);
  rows.push({...meta,step:`${step}_click_to_visible`,outcome:'success',real_pg_ms:performance.now()-start,pglite_ms:null,error_code:''});
  for(const a of actions) {
   const networkError=await a.response.finished();
   // Request timing uses the actual end of streamed action response, not UI wait completion.
   const timing=a.response.request().timing();
   rows.push({...meta,step:`${step}_server_action_http`,outcome:a.response.ok()&&!networkError?'success':'failure',real_pg_ms:a.response.ok()&&!networkError?timing.responseEnd:null,pglite_ms:null,error_code:networkError?'NETWORK':String(a.response.status())});
  }
  return true;
 } catch(error) {
  const alert=page.getByRole('alert').filter({hasText:'操作未完成，請檢查內容後重試。輸入已保留。'});
  const actionFailed=await alert.isVisible()||actions.some(a=>!a.response.ok());
  const message=await alert.isVisible()?(await alert.textContent()??'').toLowerCase():'';
  const outcome=/57014|statement timeout|canceling statement/.test(message)?'timeout':'failure';
  for(const a of actions) rows.push({...meta,step:`${step}_server_action_http`,outcome,real_pg_ms:null,pglite_ms:null,error_code:outcome==='timeout'?'57014':String(a.response.status())+'_UI_NOT_READY'});
  rows.push({...meta,step:`${step}_click_to_visible`,outcome,real_pg_ms:null,pglite_ms:null,error_code:outcome==='timeout'?'57014':'ACTION_OR_UI_FAILURE'});
  // Only a reported action error is an expected measurement failure. Keep UI/assertion regressions fatal.
  if(!actionFailed) throw error;
  return false;
 } finally {page.off('request',onRequest);page.off('response',onResponse);save();}
}
