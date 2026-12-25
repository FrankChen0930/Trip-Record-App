import type { RefType } from './types.ts';
export interface PaymentEvent {
 id:string; trip_id:string; ref_type:RefType; ref_id:string; created_by:string;
 phase:'deposit'|'balance'; amount_minor:number; currency:'KRW'|'TWD'; total_minor:number;
 decision:'accept'|'later'|'reject'; payer_member_id:string; participant_ids:string[];
 fx_rate_to_base:number|null; fx_recorded_at:string|null;
}
/** Original currencies never share a total. Accepted payments already appear in expenses. */
export function paymentTotals(events: readonly PaymentEvent[]) {
 const currencies=[...new Set(events.map(e=>e.currency))];
 return currencies.map(currency=>{
  const rows=events.filter(e=>e.currency===currency);
  const paid=rows.reduce((n,e)=>n+BigInt(e.amount_minor),BigInt(0));
  // Each event carries the booking total snapshot; latest event controls its displayed total.
  const total=BigInt(rows.at(-1)?.total_minor??0);
  const actual=rows.filter(e=>e.decision==='accept').reduce((n,e)=>n+BigInt(e.amount_minor),BigInt(0));
  return {currency,total,paid,pending:total-paid,actual};
 });
}
export function hotelChanges(stays: readonly {id:string;name:string;check_in_local:string;check_out_local:string}[], guests:readonly {stay_id:string;member_id:string}[]) {
 return stays.flatMap(a=>stays.filter(b=>b.id!==a.id && a.check_out_local.slice(0,10)===b.check_in_local.slice(0,10) && guests.some(g=>g.stay_id===a.id&&guests.some(h=>h.stay_id===b.id&&h.member_id===g.member_id))).map(b=>({date:b.check_in_local.slice(0,10),from:a.name,to:b.name,key:`${a.id}:${b.id}`})));
}
