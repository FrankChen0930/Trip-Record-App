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
 let registrations = 0, retries = 0;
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
  './webmcp': { installMatesTools: () => { registrations++; } },
  'lucide-react': {}, './presentation': {}, './api': {}, './model': {}, './SummaryForm': {}, './PasteResults': {}, './mates.css': {},
 };
 const exports = {} as { default: ComponentType<{ tripId: string; mode: 'wallet'|'mates'|'activity' }> };
 new Function('require', 'exports', source)((name: string) => {
  assert.ok(name in dependencies, `Unexpected dependency ${name}`);
  return dependencies[name];
 }, exports);
 const html = renderToStaticMarkup(createElement(exports.default, { tripId: 'demo-trip', mode }));
 effects.forEach(effect => effect());
 assert.equal(registrations, 0, 'errors must not register WebMCP tools, even with stale data');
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
