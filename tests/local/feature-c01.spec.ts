import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {makeFixture,signIn,logout,preventExternalTraffic,localStatus,shot} from './support';
import {sql} from '../../scripts/local/common.mjs';
import {literal,rpc} from '../../scripts/local/verify-support.mjs';
// Real JWT/PostgREST apply and undo; no intercepted or mocked data.
test('C01 real applied claims, freshness, private isolation, undo and reload',async({page})=>{
 const f=await makeFixture(),s=localStatus();let candidate='';
 const call=async(name:string,body:Record<string,unknown>)=>{const r=await rpc(s,f.owner,name,body);expect(r.ok).toBe(true);const text=await r.text();return text?JSON.parse(text):null;};
 const apply=async(name:string,visibility:string,fill=false)=>{
  const source={platform:'official',title:visibility==='personal'?'秘密來源':'公開合成來源',field:'name_zh',visibility,obtained_on:'2020-01-01',last_verified_on:'2020-01-01',checked_on:'2026-12-26',status:'unconfirmed'};
  const item={client_ref:'c',kind:'candidate',payload:{name_zh:name,map_ids:{google:`synthetic-${f.trip}`}},sources:[source],depends_on:[]};
  const snapshot=await call('app_import_read',{p_trip:f.trip});
  const preview={hash:createHash('sha256').update(JSON.stringify([item,snapshot])).digest('hex'),actorId:f.owner.member,request:{schema_version:'1.0',request_id:`${f.trip}-${visibility}`,target:{type:'trip',id:f.trip},mode:'preview',items:[item]},snapshot,items:[],atomic:false,confirmableRefs:['c'],writeNowRefs:[]};
  await call('app_import_prepare',{p_trip:f.trip,p_preview:preview});
  return call('app_import_apply',{p_trip:f.trip,p_input:{preview,operations:[{clientRef:'c',kind:'candidate',action:fill?'fill':'add',...(fill?{targetId:candidate}:{}),payload:fill?{}:item.payload,sources:item.sources}],receipt:{pending:[],warnings:[]}}});
 };
 try{
  const first=await apply('舊合成值','trip');candidate=first.createdIds[0];
  sql(s.DB_URL,`update trip_bucket_list set title='新合成值' where id=${literal(candidate)};`);
  const second=await apply('新合成值','personal',true);
  await preventExternalTraffic(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}/plan`);
  const card=page.getByTestId(`candidate-${candidate}`);await card.getByText('更多',{exact:true}).click();await card.getByText('匯入來源',{exact:true}).click();
  await expect(card.getByText('來源衝突',{exact:true})).toBeVisible();await shot(page,'C01-source-conflict');await expect(card.getByText('目前採用值：新合成值',{exact:true})).toBeVisible();
  await expect(card.getByText('宣稱值：舊合成值',{exact:false})).toBeVisible();await expect(card.getByText('【過期】').first()).toBeVisible();await expect(card.getByText('【官方】').first()).toBeVisible();
  await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/plan`);await card.getByText('更多',{exact:true}).click();await card.getByText('匯入來源',{exact:true}).click();
  await expect(card.getByText('秘密來源',{exact:false})).toHaveCount(0);await expect(card.getByText('來源衝突',{exact:true})).toHaveCount(0);
  const visible=await rpc(s,f.member,'app_candidate_source_claims',{p_trip:f.trip,p_candidate:candidate});expect((await visible.json()).length).toBe(1);
  await call('app_import_undo',{p_trip:f.trip,p_batch:second.batchId});
  await logout(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}/plan`);await card.getByText('更多',{exact:true}).click();await card.getByText('匯入來源',{exact:true}).click();
  await expect(card.getByText('秘密來源',{exact:false})).toHaveCount(0);await expect(card.getByText('來源衝突',{exact:true})).toHaveCount(0);
  await page.reload();await card.getByText('更多',{exact:true}).click();await card.getByText('匯入來源',{exact:true}).click();await expect(card.getByText('目前採用值：新合成值',{exact:true})).toBeVisible();
 }finally{await f.cleanup();}
});
