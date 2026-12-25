'use client';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { localAuthEnabled } from '@/lib/env/local.mjs';
import type { ImportSource } from '@/lib/domain/import-contract';
export default function CandidateSources({tripId,candidateId}:{tripId:string;candidateId:string}) {
 const enabled=process.env.NEXT_PUBLIC_FEATURE_AI_IMPORT==='1' && localAuthEnabled({NEXT_PUBLIC_LOCAL_AUTH:process.env.NEXT_PUBLIC_LOCAL_AUTH,NEXT_PUBLIC_SUPABASE_URL:process.env.NEXT_PUBLIC_SUPABASE_URL,NODE_ENV:process.env.NODE_ENV});
 const query=useQuery({queryKey:['import-sources',tripId,candidateId],enabled,queryFn:async()=>{
  const {data,error}=await supabase.from('import_sources').select('id,source').eq('trip_id',tripId).eq('target_id',candidateId);
  if(error)throw new Error('來源載入失敗');return data as {id:string;source:ImportSource}[];
 }});
 if(!enabled)return null;
 if(query.isError)return <p role="alert">來源載入失敗</p>;
 if(!query.data?.length)return null;
 return <details className="break-words"><summary>匯入來源（本機合成資料庫）</summary>{query.data.map(({id,source:s})=><p key={id}>{s.visibility==='personal'?'我的私人來源':'來源'}：{s.title??s.platform} · {s.field}<br/>{s.url}<br/>取得：{s.obtained_on}；最後查證：{s.last_verified_on??'未知'}；檢查：{s.checked_on??'未知'}（非公告日）</p>)}</details>;
}
