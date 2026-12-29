'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/auth/hooks/useSession';
import { captureSessionOperation, isSessionChangedError } from '@/features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';
import { invitationsApi } from '@/features/invitations/api';
import { membershipEnabled } from '@/features/management/hooks';
import { Button, Card, PageHead } from '@/components/ui';
import { matesApi } from './api';
// Only a non-bearer fingerprint plus expiry survives the popup/account remount.
async function fingerprint(token:string) {
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
}
const intentKey='mates-join-intent';
export default function TripInviteLanding({token}:{token:string}) {
 const {session,loading}=useSession();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const started=useRef(false),instance=useId();
 const preview=useQuery({queryKey:['mates-invite',session?.user.id,instance],queryFn:()=>invitationsApi.preview(token),enabled:membershipEnabled && !!session,retry:false,gcTime:0});
 async function accept() {
  const op=captureSessionOperation();setBusy(true);setError('');
  try {
   const r=await matesApi.accept(token,op);
   op.assert();
   // Reload the bridge: membership was just created under the same login identity.
   window.location.replace(`/trip/${r.tripId}`);
  } catch(e) {if(!isSessionChangedError(e)){setError((e as Error).message);setBusy(false);}}
 }
 useEffect(()=>{
  if(!session || started.current)return;
  let live=true;
  void (async()=>{
   try {
    const raw=sessionStorage.getItem(intentKey);if(!raw)return;
    const intent=JSON.parse(raw) as {fingerprint:string;expires:number};
    if(intent.expires<Date.now()){sessionStorage.removeItem(intentKey);return;}
    const digest=await fingerprint(token);
    if(!live || intent.fingerprint!==digest || started.current)return;
    started.current=true;sessionStorage.removeItem(intentKey);await accept();
   }catch{if(live)setError('登入已完成，請再次按「加入旅程」。');}
  })();
  return ()=>{live=false;};
  // The only automatic acceptance is the short-lived explicit join intent from this tab.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[session?.user.id,token]);
 async function join() {
  if(session){await accept();return;}
  setBusy(true);setError('');
  const popup=window.open('about:blank','trip-record-google-login','popup,width=500,height=700');
  if(!popup){setBusy(false);setError('請允許登入彈出視窗，再按「加入旅程」。');return;}
  try {
   sessionStorage.setItem(intentKey,JSON.stringify({fingerprint:await fingerprint(token),expires:Date.now()+5*60_000}));
   const {data,error}=await supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:window.location.origin+'/login',skipBrowserRedirect:true,queryParams:{prompt:'select_account'}}});
   if(error || !data.url)throw new Error();
   popup.opener=null;popup.location.href=data.url;
   setBusy(false);
  }catch{popup.close();sessionStorage.removeItem(intentKey);setBusy(false);setError('無法開啟登入，請重試。');}
 }
 return <div className="mgmt min-h-screen"><main className="mgmt-main"><PageHead scene="coast" title="一起出發">登入後加入朋友邀請的這趟旅程。</PageHead><Card>
  <h2>加入這趟旅程</h2><p>按下加入即表示你接受此單次邀請。登入完成後會返回旅程；其他旅伴可看到你的暱稱與共享行程。私人票夾需由本人另行分享摘要。</p>
  {!membershipEnabled?<p>旅伴功能尚未開放。</p>:loading?<p role="status">確認登入中…</p>:<>
   {session && preview.isError && <p role="alert">{preview.error.message}</p>}
   {session && preview.data && <p>有效至 {new Date(preview.data.expiresAt).toLocaleString('zh-TW')}，{preview.data.available?'僅限一人使用':'此邀請已使用'}。</p>}
   <Button disabled={busy || (!!session && (preview.isError || preview.isPending))} onClick={()=>void join()}>{busy?'加入中…':'加入旅程'}</Button>
   {!session && <p>會開啟 Google 登入視窗。完成登入後回到此頁即可。</p>}
  </>}
  {error && <p role="alert">{error}</p>}
 </Card></main></div>;
}
