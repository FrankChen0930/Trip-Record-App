import { expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Session } from '@supabase/supabase-js';
import { status, request as rawRequest, loopback, sql } from '../../scripts/local/common.mjs';
import { fixture, login, storageKey, literal } from '../../scripts/local/verify-support.mjs';

export const layer = () => {
  const value=process.env.LOCAL_LAYER;
  if(value!=='b'&&value!=='c'&&value!=='p') throw new Error('LOCAL_BROWSER_LAYER');
  return value;
};
export const localStatus = () => status(layer()) as Record<string,string>;
export interface Actor {user:string;email:string;member:string;nickname:string;session:Session;freshSession:()=>Promise<Session>;}
export interface LocalFixture {group:string;trip:string;owner:Actor;member:Actor;actors:Actor[];cleanup:()=>Promise<void>;actor:(tag:string,options?:{bound?:boolean;google?:boolean})=>Promise<Actor>;}
export const makeFixture = () => fixture(localStatus(),layer()) as unknown as Promise<LocalFixture>;
const request=rawRequest as unknown as (api:string,path:string,key:string,options?:{method?:string;body?:unknown;token?:string})=>Promise<Response>;

// Real GoTrue password session, installed under supabase-js's default storage key.
// This bypasses the Google-only login UI; it does NOT exercise Google OAuth.
export async function installPasswordSession(page:Page,session:Session) {
  const origin=loopback(process.env.LOCAL_APP_URL ?? '').origin;
  const key=storageKey(localStatus().API_URL);
  await page.goto('/login');
  await page.evaluate(({key,session})=>{localStorage.clear();sessionStorage.clear();localStorage.setItem(key,JSON.stringify(session));},{key,session});
  await page.goto(origin+'/');
}
export async function signIn(page:Page,actor:Actor) {actor.session=await actor.freshSession();await installPasswordSession(page,actor.session);}
export async function logout(page:Page) {
  // Settings and other sheets cover the page; close them as a person would before opening the menu.
  while(await page.getByRole('dialog').count()) {await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);}
  if(!await page.getByRole('button',{name:'開啟選單',exact:true}).count()) await page.goto('/members');
  await page.getByRole('button',{name:'開啟選單',exact:true}).click();
  await page.getByRole('button',{name:'登出',exact:true}).click();
  await expect(page.getByRole('button',{name:'使用 Google 帳號登入',exact:true})).toBeVisible();
  expect(await page.evaluate(key=>localStorage.getItem(key),storageKey(localStatus().API_URL))).toBeNull();
}
export async function shot(page:Page,name:string) {
  if(!process.env.LOCAL_SHOTS) throw new Error('LOCAL_SHOTS_REQUIRED');
  const dir=resolve(process.env.LOCAL_SHOTS);mkdirSync(dir,{recursive:true});
  // Screenshot artifacts must not expose ticket codes, seats or editable private fields.
  await page.screenshot({path:join(dir,`${name}.png`),fullPage:true,animations:'disabled',mask:[page.locator('.travel-private-fields, .travel-details form')]});
}
export function markerPath() {return resolve(process.env.LOCAL_MARKER ?? 'test-results/local-korea-marker.json');}
export interface Marker {schema:1;layer:'c';api:string;trip:string;group:string;user:string;member:string;email:string;name:string;candidate:string;expense:string;ticket:string;startedAt:string;finishedAt:string;state:string;fingerprint:string;}
export function saveMarker(marker:Marker) {const file=markerPath();mkdirSync(dirname(file),{recursive:true});writeFileSync(file,JSON.stringify(marker,null,2)+'\n',{mode:0o600});}
export function readMarker():Marker {
  const m:Marker=JSON.parse(readFileSync(markerPath(),'utf8'));
  if(m.schema!==1||m.layer!=='c'||m.api!==localStatus().API_URL||!m.finishedAt||!/^[0-9a-f]{64}$/.test(m.fingerprint)) throw new Error('LOCAL_PERSISTENCE_MARKER');
  for(const id of [m.trip,m.group,m.user,m.member]) if(!/^[0-9a-f-]{36}$/.test(id)) throw new Error('LOCAL_PERSISTENCE_MARKER');
  return m;
}
export async function resumeSession(marker:Marker) {
  const s=localStatus(), user=await request(s.API_URL,`/auth/v1/admin/users/${marker.user}`,s.SERVICE_ROLE_KEY);
  expect(user.status).toBe(200);const body=await user.json();expect(body.user_metadata.synthetic).toBe(true);expect(body.email).toBe(marker.email);
  const password=randomBytes(24).toString('base64url');
  const reset=await request(s.API_URL,`/auth/v1/admin/users/${marker.user}`,s.SERVICE_ROLE_KEY,{method:'PUT',body:{password}});expect(reset.ok).toBe(true);
  return login(s,marker.email,password);
}
export function dataSnapshot(trip:string) {
  const s=localStatus();
  return JSON.parse(sql(s.DB_URL,`select json_build_object('trip',(select row_to_json(t) from trips t where id=${literal(trip)}),'candidates',(select json_agg(t) from trip_bucket_list t where trip_id=${literal(trip)}),'expenses',(select json_agg(t) from trip_expenses t where trip_id=${literal(trip)}),'visits',(select json_agg(t) from actual_visits t where trip_id=${literal(trip)}),'plans',(select json_agg(t) from trip_plans t where trip_id=${literal(trip)}),'votes',(select json_agg(t) from candidate_votes t where trip_id=${literal(trip)}),'tickets',(select json_agg(t) from wallet_items t where trip_id=${literal(trip)}),'events',(select json_agg(t) from trip_lifecycle_events t where trip_id=${literal(trip)}));`,{readonly:true}));
}
export async function preventExternalTraffic(page:Page) {
  // Abort external requests without supplying mocked responses. Local requests
  // continue unchanged to the real app/API. No page.route handlers are installed.
  const session=await page.context().newCDPSession(page);
  await session.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  session.on('Fetch.requestPaused',async event=>{
    const url=new URL(event.request.url);
    const local=['data:','blob:','about:'].includes(url.protocol)||['127.0.0.1','localhost'].includes(url.hostname);
    try {
      if(local) await session.send('Fetch.continueRequest',{requestId:event.requestId});
      else await session.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});
    } catch(error) {
      // A navigation can cancel a paused request first; it was never sent, so nothing escaped.
      if(!/Invalid InterceptionId|closed/.test(String(error))) throw error;
    }
  });
}
