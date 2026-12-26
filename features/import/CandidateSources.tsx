'use client';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Lock } from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import { localAuthEnabled } from '@/lib/env/local.mjs';
import { claimBadges, claimValue, fieldLabel, groupSourceClaims, sourceBadgeLabels, type SourceClaim } from './sourceClaims';
function domain(url?: string | null) {
  try {
    return new URL(url ?? '').hostname;
  }
  catch {
    return '來源連結';
  }
}
export default function CandidateSources({ tripId, candidateId }: {
  tripId: string;
  candidateId: string;
}) {
  const enabled = process.env.NEXT_PUBLIC_FEATURE_AI_IMPORT === '1' && localAuthEnabled({ NEXT_PUBLIC_LOCAL_AUTH: process.env.NEXT_PUBLIC_LOCAL_AUTH, NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL, NODE_ENV: process.env.NODE_ENV });
  const query = useQuery({
    queryKey: ['import-sources', tripId, candidateId], enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('app_candidate_source_claims', { p_trip: tripId, p_candidate: candidateId });
      if (error)
        throw new Error('來源載入失敗');
      return data as SourceClaim[];
    },
  });
  if (!enabled)
    return null;
  if (query.isError)
    return <p role="alert">來源載入失敗</p>;
  if (!query.data?.length)
    return null;
  const now = new Date().toLocaleDateString('sv-SE');
  return (<details className="ui-disclosure break-words">
    <summary aria-label="匯入來源（本機合成資料庫）">匯入來源</summary>
    <div>
      <p className="ui-muted">僅顯示已套用且目前可見的來源；衝突匯入遭拒絕時不會儲存來源，也不會覆寫既有值。</p>
      {groupSourceClaims(query.data).map(group => (<section key={group.field} aria-label={`欄位 ${fieldLabel(group.field)}`}>
        <h4 className="font-bold">{fieldLabel(group.field)} {group.conflict && <strong className="plan-category">來源衝突</strong>}</h4>
        <p>目前採用值：{claimValue(group.adoptedValue)}</p>
        {group.claims.map(claim => {
          const s = claim.source;
          return (<div key={claim.id} className="plan-source-row">
            {s.visibility === 'personal' ? <Lock aria-hidden="true" /> : <ExternalLink aria-hidden="true" />}
            <div>
              <p>
                <strong>{s.visibility === 'personal' ? '我的私人來源' : '來源'}：{s.title ?? '匯入資料'}</strong>
              </p>
              <p className="ui-muted">{domain(s.url)} · {s.obtained_on}</p>
              <p>{s.description}</p>
              <p>宣稱值：{claim.recorded ? claimValue(claim.claimedValue) : '未記錄'}</p>
              <div className="flex flex-wrap gap-1">
                {claimBadges(s, now).map(b => <span className="plan-category" key={b}>【{sourceBadgeLabels[b]}】</span>)}
              </div>
              <details>
                <summary>查證資料</summary>
                <p>{s.url}</p>
                <p>取得：{s.obtained_on}；最後查證：{s.last_verified_on ?? '未知'}；檢查：{s.checked_on ?? '未知'}（非公告日）</p>
              </details>
            </div>
          </div>);
        })}
      </section>))}
    </div>
  </details>);
}
