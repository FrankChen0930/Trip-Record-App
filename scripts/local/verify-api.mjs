import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { entry, options, status, sql, request, root } from './common.mjs';
import { tables, fingerprintQuery } from './local-health.mjs';
import { fixture, rpc, report, literal as q } from './verify-support.mjs';
import { png } from './seed-data.mjs';

// Layer p uses C's upgrade manifest; phase4a1 changes functions, not policies or
// publication membership. Compare with the reviewed C baseline, never snapshot p.
export function policySnapshotLayer(layer) {
  if (!['b','c','p'].includes(layer)) throw new Error('LOCAL_POLICY_LAYER');
  return {b:'b',c:'c',p:'c'}[layer];
}

const denied = r => assert.ok([400,401,403,404].includes(r.status), 'LOCAL_EXPECT_DENIED');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function rows(s, actor, table, filter = '') {
  const r = await request(s.API_URL, `/rest/v1/${table}?select=id${filter}`, s.ANON_KEY, {token:actor.session.access_token});
  assert.equal(r.status,200); return r.json();
}
export async function realtime(s, actor, mutate) {
  const client = createClient(s.API_URL, s.ANON_KEY, {auth:{persistSession:false,autoRefreshToken:false},realtime:{heartbeatIntervalMs:1000}});
  await client.realtime.setAuth(actor.session.access_token);
  let changes = 0, echo = false;
  const control = client.channel(`local-control-${randomUUID()}`, { config:{broadcast:{self:true,ack:true}} })
    .on('broadcast',{event:'positive'},()=>{echo=true;});
  let data;
  try {
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('LOCAL_WS_CONNECT')),10000);
      control.subscribe(state=>{if(state==='SUBSCRIBED'){clearTimeout(timer);resolve();} if(state==='CHANNEL_ERROR'){clearTimeout(timer);reject(new Error('LOCAL_WS_CONNECT'));}});
    });
    assert.equal(await control.send({type:'broadcast',event:'positive',payload:{synthetic:true}}),'ok');
    for(let i=0;i<40&&!echo;i++) await pause(50);
    assert.ok(echo && client.realtime.isConnected(), 'LOCAL_WS_POSITIVE_CONTROL');
    data = client.channel(`local-table-${randomUUID()}`).on('postgres_changes',{event:'*',schema:'public',table:'trip_itinerary'},()=>{changes++;});
    // A table removed from the publication may reject this subscription. A timeout
    // is a failure, never evidence of confidentiality. The control stays connected.
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('LOCAL_WS_SUBSCRIPTION_TIMEOUT')),10000);
      data.subscribe(state=>{if(['SUBSCRIBED','CHANNEL_ERROR'].includes(state)){clearTimeout(timer);resolve();}});
    });
    await mutate(); await pause(2000);
    assert.ok(client.realtime.isConnected()); assert.equal(changes,0);
  } finally { await client.removeAllChannels(); client.realtime.disconnect(); }
}
export async function verifyApi(o) {
  const s=status(o.layer), f=await fixture(s,o.layer);
  const outsider=await f.actor('outsider',{bound:false});
  const foreign=await f.actor('foreign');
  const item=randomUUID(), bucket='trip-photos', path=`local-verification/${randomUUID()}.png`;
  let uploaded=false, coverUploaded=false;
  const get=(actor,path,opts={})=>request(s.API_URL,path,s.ANON_KEY,{token:actor.session.access_token,...opts});
  try {
    sql(s.DB_URL,`insert into trip_itinerary(id,trip_id,day,location,item_type) values(${q(item)},${q(f.trip)},1,'LOCAL API activity','activity');`);
    await report('LOCAL_API_01_BOUND_UUID',async()=>{
      const r=await rpc(s,f.member,'app_current_member_id');assert.equal(r.status,200);assert.equal(await r.json(),f.member.member);
      const c=await rpc(s,f.member,'app_claim_member_by_verified_email');assert.equal(c.status,200);
      assert.equal(await c.json(),o.layer==='b'?'ALREADY_BOUND':'INVITATION_REQUIRED');
      assert.equal((await rows(s,f.member,'trip_members',`&id=eq.${f.member.member}`))[0].id,f.member.member);
    });
    await report('LOCAL_API_02_CLAIM_IDENTITY',async()=>{
      const unverified=await rpc(s,outsider,'app_claim_member_by_verified_email');assert.equal(unverified.status,200);
      assert.equal(await unverified.json(),o.layer==='b'?'EMAIL_UNVERIFIED':'INVITATION_REQUIRED');
      const a=await f.actor('claim',{bound:false,google:true});
      const mismatch=await rpc(s,a,'app_claim_member_by_verified_email');assert.equal(mismatch.status,200);
      assert.equal(await mismatch.json(),o.layer==='b'?'EMAIL_MISMATCH':'INVITATION_REQUIRED');
      sql(s.DB_URL,`insert into trip_members(id,nickname,email) values(${q(a.member)},'LOCAL unbound',${q(a.email)});`);
      try {
        const r=await rpc(s,a,'app_claim_member_by_verified_email');assert.equal(r.status,200);
        assert.equal(await r.json(),o.layer==='b'?'CLAIMED':'INVITATION_REQUIRED');
        const bound=sql(s.DB_URL,`select coalesce(user_id::text,'unbound') from trip_members where id=${q(a.member)};`,{readonly:true}).trim();
        assert.equal(bound,o.layer==='b'?a.user:'unbound');
      } finally {sql(s.DB_URL,`delete from trip_members where id=${q(a.member)};`);}
    });
    await report('LOCAL_API_03_UNINVITED',async()=>{for(const table of tables) assert.deepEqual(await rows(s,outsider,table),[]);});
    await report('LOCAL_API_04_ANON_13_TABLES',async()=>{
      for(const table of tables){const r=await request(s.API_URL,`/rest/v1/${table}?select=id&limit=1`,s.ANON_KEY);assert.ok([401,403].includes(r.status));}
    });
    await report('LOCAL_API_05_ANON_STORAGE',async()=>{
      denied(await request(s.API_URL,`/storage/v1/object/${bucket}/${path}`,s.ANON_KEY));
      const r=await request(s.API_URL,`/storage/v1/object/list/${bucket}`,s.ANON_KEY,{method:'POST',body:{prefix:''}});
      if(r.ok) assert.deepEqual(await r.json(),[]); else denied(r);
    });
    await report('LOCAL_API_06_ADMIN_MEMBER',async()=>{
      sql(s.DB_URL,`update trip_members set ${o.layer==='b'?"role='admin'":"platform_role='owner'"} where id=${q(f.owner.member)};`);
      for(const [actor,expected] of [[f.owner,true],[f.member,false]]){const r=await rpc(s,actor,'app_is_admin');assert.equal(r.status,200);assert.equal(await r.json(),expected);}
      const r=await rpc(s,f.member,'app_admin_update_member',{member:f.owner.member,new_email:null,new_role:'admin',new_user_id:null});assert.equal(r.status,403);
      if(o.layer==='b') {
        const allowed=await rpc(s,f.owner,'app_admin_update_member',{member:f.member.member,new_email:f.member.email,new_role:'member',new_user_id:f.member.user});assert.ok(allowed.ok);
      } else {
        const no=await rpc(s,f.member,'app_set_group_admin',{p_group:f.group,p_member:f.owner.member,p_admin:true});assert.equal(no.status,403);
        const yes=await rpc(s,f.owner,'app_set_group_admin',{p_group:f.group,p_member:f.member.member,p_admin:true});assert.ok(yes.ok);
        const restore=await rpc(s,f.owner,'app_set_group_admin',{p_group:f.group,p_member:f.member.member,p_admin:false});assert.ok(restore.ok);
      }
    });
    await report('LOCAL_API_07_CROSS_CIRCLE',async()=>{
      assert.equal((await rows(s,f.member,'trips',`&id=eq.${f.trip}`)).length,1);
      assert.equal((await rows(s,f.member,'trip_itinerary',`&trip_id=eq.${f.trip}`)).length,1);
      for(const table of ['trips','trip_itinerary']) assert.deepEqual(await rows(s,foreign,table,table==='trips'?`&id=eq.${f.trip}`:`&trip_id=eq.${f.trip}`),[]);
    });
    await report('LOCAL_API_08_PRIVATE_MEDIA',async()=>{
      const b=await request(s.API_URL,`/storage/v1/bucket/${bucket}`,s.SERVICE_ROLE_KEY);assert.equal(b.status,200);assert.equal((await b.json()).public,false);
      const upload=await fetch(`${s.API_URL}/storage/v1/object/${bucket}/${path}`,{method:'POST',headers:{apikey:s.SERVICE_ROLE_KEY,Authorization:`Bearer ${s.SERVICE_ROLE_KEY}`,'Content-Type':'image/png'},body:png,redirect:'error',signal:AbortSignal.timeout(15000)});
      assert.ok(upload.ok);uploaded=true;
      denied(await request(s.API_URL,`/storage/v1/object/public/${bucket}/${path}`,s.ANON_KEY));
      denied(await get(f.member,`/storage/v1/object/${bucket}/${path}`));
    });
    let signed;
    await report('LOCAL_API_09_SIGNED_URL',async()=>{
      assert.ok(uploaded);
      const r=await request(s.API_URL,`/storage/v1/object/sign/${bucket}/${path}`,s.SERVICE_ROLE_KEY,{method:'POST',body:{expiresIn:2}});assert.equal(r.status,200);
      const body=await r.json(); signed=body.signedURL;
      assert.ok(signed.startsWith('/object/sign/'));
      const good=await fetch(s.API_URL+'/storage/v1'+signed,{redirect:'error',signal:AbortSignal.timeout(10000)});assert.equal(good.status,200);assert.equal((await good.arrayBuffer()).byteLength,png.length);
    });
    await report('LOCAL_API_10_BAD_SIGNATURE',async()=>{
      assert.ok(signed);const url=new URL(s.API_URL+'/storage/v1'+signed);url.searchParams.set('token',url.searchParams.get('token')+'x');
      denied(await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)}));
    });
    await report('LOCAL_API_11_EXPIRED_SIGNATURE',async()=>{assert.ok(signed);await pause(3500);denied(await fetch(s.API_URL+'/storage/v1'+signed,{redirect:'error',signal:AbortSignal.timeout(10000)}));});
    await report('LOCAL_API_12_COVERS_LOCKDOWN',async()=>{
      const b=await request(s.API_URL,'/storage/v1/bucket/trip-covers',s.SERVICE_ROLE_KEY);assert.equal(b.status,200);assert.equal((await b.json()).public,false);
      const upload=await fetch(`${s.API_URL}/storage/v1/object/trip-covers/${path}`,{method:'POST',headers:{apikey:s.SERVICE_ROLE_KEY,Authorization:`Bearer ${s.SERVICE_ROLE_KEY}`,'Content-Type':'image/png'},body:png,redirect:'error',signal:AbortSignal.timeout(15000)});
      assert.ok(upload.ok);coverUploaded=true;
      for(const actor of [f.owner,f.member,outsider]){
        denied(await get(actor,`/storage/v1/object/trip-covers/${path}`));
        const r=await get(actor,`/storage/v1/object/sign/trip-covers/${path}`,{method:'POST',body:{expiresIn:60}});denied(r);
      }
      denied(await request(s.API_URL,`/storage/v1/object/public/trip-covers/${path}`,s.ANON_KEY));
      const r=await get(f.member,`/rest/v1/trips?id=eq.${f.trip}`,{method:'PATCH',body:{cover_url:'https://example.test/forbidden.png'}});assert.ok([400,403].includes(r.status));
    });
    const mutate=async()=>{sql(s.DB_URL,`update trip_itinerary set note=coalesce(note,'')||'x' where id=${q(item)};`);};
    await report('LOCAL_API_13_REALTIME_OUTSIDER',()=>realtime(s,outsider,mutate));
    await report('LOCAL_API_14_REALTIME_PARTICIPANT',()=>realtime(s,f.member,mutate));
    await report('LOCAL_API_15_ACL_RLS',async()=>{
      const result=JSON.parse(sql(s.DB_URL,`select json_agg(json_build_object('rls',c.relrowsecurity,'anon',has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('anon',c.oid,'DELETE,TRUNCATE,TRIGGER'),'auth',has_any_column_privilege('authenticated',c.oid,'SELECT'))) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in (${tables.map(q).join(',')});`,{readonly:true}));
      assert.equal(result.length,13);for(const row of result){assert.equal(row.rls,true);assert.equal(row.anon,false);assert.equal(row.auth,true);}
    });
    await report('LOCAL_API_16_POLICIES_PUBLICATION',async()=>{
      assert.deepEqual(JSON.parse(sql(s.DB_URL,fingerprintQuery+';',{readonly:true})),JSON.parse(readFileSync(join(root,`scripts/local/policies-${policySnapshotLayer(o.layer)}.json`),'utf8')));
      assert.equal(sql(s.DB_URL,"select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public';",{readonly:true}).trim(),'0');
    });
  } finally {
    try {
      for(const target of [...(uploaded?[bucket]:[]),...(coverUploaded?['trip-covers']:[])]) {
        const r=await request(s.API_URL,`/storage/v1/object/${target}`,s.SERVICE_ROLE_KEY,{method:'DELETE',body:{prefixes:[path]}});assert.ok(r.ok);
      }
    } finally {await f.cleanup();}
  }
}
entry({url:import.meta.url,run:()=>verifyApi(options())});
