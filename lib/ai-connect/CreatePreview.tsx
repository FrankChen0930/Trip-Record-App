import type { CreateInput, FlightInput, LodgingInput, ExpenseInput } from './create-input';
export interface CreatePreviewData {
 id:string;tripId:string|null;operation:string;hash:string;version:number;
 content:CreateInput & {flight?:FlightInput;lodging?:LodgingInput;expense?:ExpenseInput};
 members?:{id:string;name:string}[];
 groups:{id:string;name:string;personal:boolean}[];
 result:{tripId:string;authorizationId:string;createdIds:string[]}|null;
}
export default function CreatePreview({data}:{data:CreatePreviewData}) {
 const i=data.content;
 const status=(s:string)=>s==='confirmed'?'已確認':'暫定';
 return <section className="space-y-3">
  {data.operation==='create_trip' && <><h2 className="text-xl">建立旅程：{i.name}</h2><p>{i.startDate} 至 {i.endDate} · {i.timezone}</p>{i.currency && <p>幣別：{i.currency}</p>}{i.travelers && <p>預計 {i.travelers} 人（僅供參考，不會邀請或加入成員）</p>}{i.note && <p>備註：{i.note}</p>}</>}
  {i.expense && <article><h2>新增支出：{i.expense.name}</h2><p>{i.expense.date} · {i.expense.currency} {i.expense.amount}</p><p>請選擇付款人與分帳對象，逐一填寫分攤金額後確認入帳。</p></article>}
  {[...(i.flights??[]),...(i.flight?[i.flight]:[])].map((f,n)=><article key={n}><h3>航班 {f.flightNumber} · {status(f.status)}</h3><p>出發：{f.departure.airport} {f.departure.date} {f.departure.time}（{f.departure.timezone}）{f.departure.terminal && ` 航廈 ${f.departure.terminal}`}</p><p>抵達：{f.arrival.airport} {f.arrival.date} {f.arrival.time}（{f.arrival.timezone}）{f.arrival.terminal && ` 航廈 ${f.arrival.terminal}`}</p></article>)}
  {[...(i.lodgings??[]),...(i.lodging?[i.lodging]:[])].map((l,n)=><article key={n}><h3>住宿 {l.name} · {status(l.status)}</h3><p>{l.checkIn} 入住 → {l.checkOut} 退房 · {(Date.parse(l.checkOut)-Date.parse(l.checkIn))/86400000} 晚 · {l.timezone}</p>{l.address && <p>{l.address}</p>}{l.url && <p className="break-all">住宿連結：{l.url}</p>}</article>)}
 </section>;
}
