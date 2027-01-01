import { compareBookingStarts } from '../../features/travel/booking-order.ts';
import {tidyHarness} from '../../tests/helpers/mates-panel-harness.ts';
import { historyGroups } from './booking-links.ts';
import * as presentation from './presentation.ts';
import * as model from './model.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = ts.transpileModule(readFileSync(new URL('./MatesPanel.tsx', import.meta.url), 'utf8'), {
 compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function renderPanel(error: Error|null, mode: 'wallet'|'mates'|'activity', data: unknown = {}, preview: unknown = {isLoading:false,isError:false,data:{rows:[]}}, bookings = false, addEntries: unknown = null) {
 let retries = 0;
 const effects: (() => unknown)[] = [];
 const dependencies: Record<string, unknown> = {
  react: { useState: () => [null, () => {}], useRef:()=>({current:''}), useEffect: (effect: () => unknown) => effects.push(effect) },
  'react/jsx-runtime': require('react/jsx-runtime'),
  '@tanstack/react-query': { useQuery: () => preview },
  '@/features/auth/hooks/useSession': { useSession: () => ({ session: { user: { id: 'demo-user' } } }) },
  '@/features/auth/sessionBoundary': {},
  '@/features/management/hooks': { membershipEnabled: true },
  '@/features/management/OneTimeLink': {},
  '@/components/ui': { Card: 'div', Button: 'button', Disclosure: 'div' },
  '@/components/Modal': {default:()=>null},
  '../travel/booking-order':{compareBookingStarts},
  './booking-links':{historyGroups},
  './MatesProvider':{useMates:()=>({isPending:false,isError:!!error,error,data,refetch:()=>{retries++;}})},
  'next/link':{},
  'lucide-react': {}, './presentation': presentation, './api': {}, './model': model, './SummaryForm': {}, './PasteResults': {}, './mates.css': {},
 };
 const exports = {} as { default: ComponentType<{ tripId: string; mode: 'wallet'|'mates'|'activity' }> };
 new Function('require', 'exports', source)((name: string) => {
  assert.ok(name in dependencies, `Unexpected dependency ${name}`);
  return dependencies[name];
 }, exports);
 const html = renderToStaticMarkup(createElement(exports.default, { tripId: 'demo-trip', mode, hasBookings:bookings, bookings:bookings?createElement('h3',null,'原訂位'):null, addEntries } as never));
 if(error)effects.forEach(effect => effect());
 assert.equal(retries, 0, 'rendering must not retry');
 return html;
}

test('forbidden reads report access errors without the obsolete legacy participant note', () => {
 const error=Object.assign(new Error('無此旅程資格'),{code:'MATES_FORBIDDEN'});
 for(const mode of ['wallet','mates','activity'] as const) {
  const html=renderPanel(error,mode);
  assert.match(html,/role="alert"/);
  assert.doesNotMatch(html,/沒有你的參加者資料/);
 }
});

test('other errors retain the alert and retry button in both panels, regardless of message', () => {
 for (const error of [
  Object.assign(new Error('資料衝突'), { code: 'MATES_CONFLICT' }),
  new Error('你已無此旅程的參與資格，請返回旅程列表。'),
 ]) {
  for (const mode of ['wallet','mates','activity'] as const) {
   const html = renderPanel(error, mode);
   assert.ok(html.includes(`<p role="alert">${error.message}</p>`));
   assert.match(html, /<button[^>]*>重新確認旅程資格<\/button>/);
  }
 }
});
test('tidy success reports committed flight/lodging counts',async()=>{
 const h=tidyHarness();await h.click('整理既有航班與住宿');await h.click('確認整理全部摘要');
 assert.match(h.text(),/已整理 2 班航班、1 間住宿/);assert.equal(h.writes(),1);assert.equal(h.open(),0);assert.equal(h.entry(),false);
});
test('tidy commit success then reload failure closes confirmation and offers reload only',async()=>{
 const h=tidyHarness(true);await h.click('整理既有航班與住宿');await h.click('確認整理全部摘要');
 assert.match(h.text(),/已儲存，重新載入失敗/);assert.equal(h.open(),0);assert.equal(h.entry(),false);
 await h.click('重新載入摘要');assert.equal(h.writes(),1);assert.equal(h.reads(),2);
});

test('tidy double click sends one request before React rerenders',async()=>{
 const h=tidyHarness();await h.click('整理既有航班與住宿');await h.clickTwice('確認整理全部摘要');assert.equal(h.writes(),1);
});
test('tidy unknown outcome retains preview and original request for receipt replay',async()=>{
 const h=tidyHarness(false,true);await h.click('整理既有航班與住宿');await h.click('確認整理全部摘要');
 assert.match(h.text(),/整理結果尚未確認/);assert.equal(h.open(),1);await h.click('查核並重試整理');
 assert.equal(h.writes(),2);assert.equal(h.requests()[0],h.requests()[1]);assert.match(h.text(),/已整理 2 班航班、1 間住宿/);
});

test('known confirm rejection keeps specific cause and can preview again with a fresh request',async()=>{
 let previews=0;
 const h=tidyHarness(false,false,{preview:async()=>{previews++;return {rows:[{kind:'flight',source_id:'f1'}],token:'a'.repeat(64)};},submit:async()=>{throw Object.assign(new Error('資料已在預覽後變更，請重新預覽。（MATES_CONFLICT）'),{code:'MATES_CONFLICT'});},reload:async()=>{}});
 await h.click('整理既有航班與住宿');await h.click('確認整理全部摘要');
 assert.match(h.text(),/MATES_CONFLICT/);assert.equal(h.open(),1);
 await h.click('重新預覽');assert.equal(previews,2);
 await h.click('確認整理全部摘要');assert.notEqual(h.requests()[0],h.requests()[1]);
});
test('unacknowledged timeout exposes safe code and retains original request on retry',async()=>{
 const h=tidyHarness(false,false,{preview:async()=>({rows:[{kind:'flight',source_id:'f1'}],token:'a'.repeat(64)}),submit:async()=>{throw Object.assign(new Error('整理等待逾時，請稍後查核並重試。（57014）'),{code:'57014'});},reload:async()=>{}});
 await h.click('整理既有航班與住宿');await h.click('確認整理全部摘要');assert.match(h.text(),/逾時.*57014/);
 await h.click('查核並重試整理');assert.equal(h.requests()[0],h.requests()[1]);
});

const item:model.SharedItem={id:'shared',trip_id:'demo-trip',kind:'flight',version:2,source_id:null,status:'pending',assignee:'me',summary:{name:'ZZ101',flight_no:'ZZ101',dep_airport:'TPE',arr_airport:'PUS',dep_local:'2035-01-16T09:00:00',arr_local:'2035-01-16T12:00:00',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul'}};
const snapshot={me:'me',participants:[{id:'me',nickname:'旅主'}],planner:{version:0,member_id:null},items:[item],history:[],invites:[]};
test('activity assignment edit drops unchanged status and summary fields while retaining actor/source/undo',()=>{
 const event={id:'h',entity_id:item.id,entity_kind:'item',actor:'me',origin:'manual',confirmed_at:'2035-01-10T00:00:00Z',before:{...item,assignee:null,version:1},after:item};
 const html=renderPanel(null,'activity',{...snapshot,history:[event]});
 assert.match(html,/負責人：未指派 → 旅主/);assert.doesNotMatch(html,/狀態：|出發機場：|未填 →/);
 assert.match(html,/手動更新/);assert.match(html,/2035/);assert.match(html,/復原我的變更/);
});
test('activity creation and share use compact route/date/status/assignee summaries in one operation',()=>{
 const events=['tidy','share'].map((origin,n)=>({id:'h'+n,entity_id:item.id,entity_kind:'item',actor:'me',origin,confirmed_at:'2035-01-10T00:00:00Z',before:null,after:item}));
 const html=renderPanel(null,'activity',{...snapshot,history:events});
 assert.doesNotMatch(html,/未填 →|新增 →|未指派 →/);assert.match(html,/TPE→PUS/);assert.match(html,/1\/16/);assert.match(html,/待確認/);assert.match(html,/負責人：旅主/);
 assert.equal((html.match(/class="mates-operation"/g)||[]).length,2);
});
test('wallet zero preview removes loading/tidy entry; failed preview offers retry; empty bookings have no disclosure',()=>{
 const empty={...snapshot,items:[]};
 const html=renderPanel(null,'wallet',empty);
 assert.doesNotMatch(html,/確認待整理項目中|整理既有航班與住宿|航班、住宿與交通/);
 const failed=renderPanel(null,'wallet',empty,{isLoading:false,isError:true});
 assert.match(failed,/重試讀取待整理項目/);assert.doesNotMatch(failed,/確認待整理項目中/);
 const loading=renderPanel(null,'wallet',empty,{isLoading:true,isError:false});assert.match(loading,/確認待整理項目中/);
 const withBookings=renderPanel(null,'wallet',empty,undefined,true);assert.match(withBookings,/<summary>航班、住宿與交通<\/summary>.*<h3>原訂位<\/h3>/);
});

test('wallet has one add menu after bookings and retains all booking and standalone summary entries',()=>{
 const entries=createElement('section',null,...['航班','住宿','交通','票券'].map(kind=>createElement('button',{key:kind},'新增'+kind)));
 const html=renderPanel(null,'wallet',snapshot,undefined,true,entries);
 assert.equal((html.match(/summary="新增"/g)||[]).length,1);
 assert.ok(html.indexOf('原訂位')<html.indexOf('summary="新增"'));
 for(const name of ['航班','住宿','交通','票券','共享航班','共享住宿'])assert.match(html,new RegExp('新增'+name));
 assert.doesNotMatch(html,/新增獨立共同項目/);
 assert.match(html,/ZZ101 負責人/);assert.match(html,/ZZ101 預訂狀態/);assert.match(html,/編輯摘要/);
});

test('wallet sorts rendered shared cards by start without mutating query items',()=>{
 const items=[{...item,id:'return',summary:{...item.summary,name:'ZZ102',dep_local:'2035-01-20T17:00:00'}},{...item,id:'hotel',kind:'lodging' as const,summary:{name:'Hotel',check_in:'2035-01-16',check_out:'2035-01-20'}},{...item,id:'outbound'}];
 const html=renderPanel(null,'wallet',{...snapshot,items});
 assert.ok(html.indexOf('id="shared-outbound"')<html.indexOf('id="shared-hotel"'));
 assert.ok(html.indexOf('id="shared-hotel"')<html.indexOf('id="shared-return"'));
 assert.deepEqual(items.map(i=>i.id),['return','hotel','outbound']);
});

test('shared airport city labels never inherit Asia/Seoul geography', () => {
 for (const [code, city] of [['CJU','濟州'], ['PUS','釜山'], ['ZZZ','']]) {
  const flight={...item,summary:{...item.summary,dep_airport:code,arr_airport:code,dep_tz:'Asia/Seoul',arr_tz:'Asia/Seoul'}};
  const html=renderPanel(null,'wallet',{...snapshot,items:[flight]});
  assert.doesNotMatch(html,/首爾/);
  if(city)assert.ok(html.includes(`<span>${city}</span>`));
  else assert.equal((html.match(/<span><\/span>/g)??[]).length,2);
  assert.match(html,/title="Asia\/Seoul"/);
 }
});
