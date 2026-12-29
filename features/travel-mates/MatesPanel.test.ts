import {tidyHarness} from '../../tests/helpers/mates-panel-harness.ts';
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

function renderError(error: Error, mode: 'wallet'|'mates'|'activity') {
 let retries = 0;
 const effects: (() => unknown)[] = [];
 const dependencies: Record<string, unknown> = {
  react: { useState: () => [null, () => {}], useRef:()=>({current:''}), useEffect: (effect: () => unknown) => effects.push(effect) },
  'react/jsx-runtime': require('react/jsx-runtime'),
  '@tanstack/react-query': { useQuery: () => ({ isPending: false, isError: true, error, data: {}, refetch: () => { retries++; } }) },
  '@/features/auth/hooks/useSession': { useSession: () => ({ session: { user: { id: 'demo-user' } } }) },
  '@/features/auth/sessionBoundary': {},
  '@/features/management/hooks': { membershipEnabled: true },
  '@/features/management/OneTimeLink': {},
  '@/components/ui': { Card: 'div', Button: 'button' },
  '@/components/Modal': {},
  './booking-links':{},
  './MatesProvider':{useMates:()=>({isPending:false,isError:true,error,data:{},refetch:()=>{retries++;}})},
  'next/link':{},
  'lucide-react': {}, './presentation': {}, './api': {}, './model': {}, './SummaryForm': {}, './PasteResults': {}, './mates.css': {},
 };
 const exports = {} as { default: ComponentType<{ tripId: string; mode: 'wallet'|'mates'|'activity' }> };
 new Function('require', 'exports', source)((name: string) => {
  assert.ok(name in dependencies, `Unexpected dependency ${name}`);
  return dependencies[name];
 }, exports);
 const html = renderToStaticMarkup(createElement(exports.default, { tripId: 'demo-trip', mode }));
 effects.forEach(effect => effect());
 assert.equal(retries, 0, 'rendering must not retry');
 return html;
}

test('forbidden reads report access errors without the obsolete legacy participant note', () => {
 const error=Object.assign(new Error('無此旅程資格'),{code:'MATES_FORBIDDEN'});
 for(const mode of ['wallet','mates','activity'] as const) {
  const html=renderError(error,mode);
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
   const html = renderError(error, mode);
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
