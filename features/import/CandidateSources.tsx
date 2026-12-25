'use client';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { localAuthEnabled } from '@/lib/env/local.mjs';
import { claimBadges, claimValue, fieldLabel, groupSourceClaims, sourceBadgeLabels, type SourceClaim } from './sourceClaims';
export default function CandidateSources({tripId,candidateId}:{tripId:string;candidateId:string}) {
 const enabled=process.env.NEXT_PUBLIC_FEATURE_AI_IMPORT==='1' && localAuthEnabled({NEXT_PUBLIC_LOCAL_AUTH:process.env.NEXT_PUBLIC_LOCAL_AUTH,NEXT_PUBLIC_SUPABASE_URL:process.env.NEXT_PUBLIC_SUPABASE_URL,NODE_ENV:process.env.NODE_ENV});
 const query=useQuery({queryKey:['import-sources',tripId,candidateId],enabled,queryFn:async()=>{
  const {data,error}=await supabase.rpc('app_candidate_source_claims',{p_trip:tripId,p_candidate:candidateId});
  if(error)throw new Error('來源載入失敗');return data as SourceClaim[];
 }});
 if(!enabled)return null;
 if(query.isError)return <p role="alert">來源載入失敗</p>;
 if(!query.data?.length)return null;
 const now=new Date().toLocaleDateString('sv-SE');
 return <details className="break-words"><summary>匯入來源（本機合成資料庫）</summary><p>僅顯示已套用且目前可見的來源；衝突匯入遭拒絕時不會儲存來源，也不會覆寫既有值。</p>{groupSourceClaims(query.data).map(group=><section key={group.field} aria-label={`欄位 ${fieldLabel(group.field)}`}><h4>{fieldLabel(group.field)} {group.conflict && <strong>來源衝突</strong>}</h4><p>目前採用值：{claimValue(group.adoptedValue)}</p>{group.claims.map(claim=>{const s=claim.source;return <div key={claim.id}><p>{s.visibility==='personal'?'我的私人來源':'來源'}：{s.title??s.platform}<br/>宣稱值：{claim.recorded?claimValue(claim.claimedValue):'未記錄'}<br/>{claimBadges(s,now).map(b=><span key={b}>【{sourceBadgeLabels[b]}】</span>)}<br/>{s.url}<br/>取得：{s.obtained_on}；最後查證：{s.last_verified_on??'未知'}；檢查：{s.checked_on??'未知'}（非公告日）</p></div>;})}</section>)}</details>;
}
