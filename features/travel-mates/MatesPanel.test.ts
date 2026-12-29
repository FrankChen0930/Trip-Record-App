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

function renderError(error: Error, date?: string) {
 let registrations = 0, retries = 0;
 const effects: (() => unknown)[] = [];
 const dependencies: Record<string, unknown> = {
  react: { useState: () => [null, () => {}], useEffect: (effect: () => unknown) => effects.push(effect) },
  'react/jsx-runtime': require('react/jsx-runtime'),
  '@tanstack/react-query': { useQuery: () => ({ isPending: false, isError: true, error, data: {}, refetch: () => { retries++; } }) },
  '@/features/auth/hooks/useSession': { useSession: () => ({ session: { user: { id: 'demo-user' } } }) },
  '@/features/auth/sessionBoundary': {},
  '@/features/management/hooks': { membershipEnabled: true },
  '@/features/management/OneTimeLink': {},
  '@/components/ui': { Card: 'div', Button: 'button' },
  '@/components/Modal': {},
  './webmcp': { installMatesTools: () => { registrations++; } },
  './api': {}, './model': {}, './SummaryForm': {}, './PasteResults': {}, './mates.css': {},
 };
 const exports = {} as { default: ComponentType<{ tripId: string; date?: string }> };
 new Function('require', 'exports', source)((name: string) => {
  assert.ok(name in dependencies, `Unexpected dependency ${name}`);
  return dependencies[name];
 }, exports);
 const html = renderToStaticMarkup(createElement(exports.default, { tripId: 'demo-trip', date }));
 effects.forEach(effect => effect());
 assert.equal(registrations, 0, 'errors must not register WebMCP tools, even with stale data');
 assert.equal(retries, 0, 'rendering must not retry');
 return html;
}

test('forbidden reads show one muted note across the trip and date panels', () => {
 const error = Object.assign(new Error('A different localized message'), { code: 'MATES_FORBIDDEN' });
 const html = renderError(error);
 assert.match(html, /class="mates-muted"/);
 assert.equal((html.match(/這趟旅程沒有你的參加者資料，旅伴分工不會顯示。/g) ?? []).length, 1);
 assert.doesNotMatch(html, /role="alert"|<button|A different localized message/);
 assert.equal(renderError(error, '2035-01-16'), '');
});

test('other errors retain the alert and retry button in both panels, regardless of message', () => {
 for (const error of [
  Object.assign(new Error('資料衝突'), { code: 'MATES_CONFLICT' }),
  new Error('你已無此旅程的參與資格，請返回旅程列表。'),
 ]) {
  for (const date of [undefined, '2035-01-16']) {
   const html = renderError(error, date);
   assert.ok(html.includes(`<p role="alert">${error.message}</p>`));
   assert.match(html, /<button[^>]*>重新確認旅程資格<\/button>/);
  }
 }
});
