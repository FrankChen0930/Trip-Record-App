import type { ImportSource } from '../../lib/domain/import-contract.ts';
import { sourceBadges, freshnessDays, type FreshnessField } from '../../lib/domain/sources.ts';
export interface SourceClaim { id: string; source: ImportSource; recorded: boolean; claimedValue: unknown; adoptedValue: unknown }
const canonical = (value: unknown): string => {
 if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
 if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
 return JSON.stringify(value) ?? 'null';
};
export const claimValue = (value: unknown) => value === null || value === undefined ? '未記錄' : typeof value === 'string' ? value : JSON.stringify(value);
export function groupSourceClaims(rows: readonly SourceClaim[]) {
 return [...new Set(rows.map(r=>r.source.field))].map(field=>{
  const claims=rows.filter(r=>r.source.field===field);
  const values=new Set(claims.filter(c=>c.recorded).map(c=>canonical(c.claimedValue)));
  return {field,claims,adoptedValue:claims[0].adoptedValue,conflict:values.size>1};
 });
}
export function claimBadges(source: ImportSource, now: string) {
 const aliases: Record<string,FreshnessField>={name_zh:'name',name_en:'name',name_local:'name',estimated_cost:'price',reservation_required:'reservation'};
 const field=aliases[source.field] ?? (source.field in freshnessDays ? source.field as FreshnessField : 'status');
 return sourceBadges({id:'visible',platform:source.platform,obtainedOn:source.obtained_on,lastVerifiedOn:source.last_verified_on,visibility:source.visibility},field,now);
}
export const sourceBadgeLabels = { official:'官方',consistent:'來源一致',unverified:'未查證',ai_estimate:'AI 估計',user_provided:'使用者提供',stale:'過期' };
const fieldLabels: Record<string,string> = {name_zh:'中文名稱',name_local:'當地名稱',name_en:'英文名稱',branch:'分店',category:'類別',address:'地址',country:'國家',city:'城市',district:'區域',description:'說明',url:'連結',lat:'緯度',lng:'經度',timezone:'時區',map_ids:'地圖識別碼',estimated_cost:'預估費用',hours:'營業時間',reservation_required:'是否需預約',website:'官方網站'};
export const fieldLabel = (field: string) => fieldLabels[field] ?? field;
const protectionLabels: Record<string,string> = {edited_later:'之後有修改',voted:'已有人投票',listed:'已加入清單',private_notes_by_others:'有其他人的私人內容',own_private_note:'你之後寫了私人備註',referenced_note:'有筆記引用',placed:'已排入行程',referenced_plan:'方案使用中',active_plan:'位於正式方案',referenced_itinerary:'已有參與或足跡紀錄',referenced_ticket_status:'已有票券狀態',referenced:'仍被其他資料引用'};
export const protectionLabel = (reason: string) => protectionLabels[reason] ?? '已有後續資料';
