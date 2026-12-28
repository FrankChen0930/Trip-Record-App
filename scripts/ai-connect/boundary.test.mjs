import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, dirname, relative } from 'node:path';
import ts from 'typescript';
const root=resolve(new URL('../..',import.meta.url).pathname);
export async function deploymentGraph() {
 const seen=new Set();
 async function walk(file) {
  if(seen.has(file)) return;seen.add(file);
  const source=await readFile(file,'utf8');
  const emitted=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  const ast=ts.createSourceFile(file,emitted,ts.ScriptTarget.Latest,true);
  const paths=[];
  function visit(node) {
   if(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    if(node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) paths.push(node.moduleSpecifier.text);
   }
   if(ts.isCallExpression(node) && node.expression.kind===ts.SyntaxKind.ImportKeyword) {
    assert.ok(ts.isStringLiteral(node.arguments[0]),'dynamic imports must be statically inspectable');paths.push(node.arguments[0].text);
   }
   ts.forEachChild(node,visit);
  }
  visit(ast);
  for(const p of paths) if(p.startsWith('.')) await walk(resolve(dirname(file),p));
 }
 await walk(resolve(root,'app/api/ai/v1/operations/route.ts'));
 return [...seen];
}
test('deployment import graph excludes local login, fixture/admin paths, test issuer and gateway',async()=>{
 const graph=await deploymentGraph();assert.ok(graph.length>5);
 for(const file of graph) {
  assert.ok(!/^(scripts|tests|\.local-supabase)\//.test(relative(root,file)),file);
  assert.ok(!/\.(test|spec)\./.test(file),file);
  assert.ok(!file.endsWith('/lib/serverAuth.ts') && !file.endsWith('/lib/ai-ops/app.ts'),file);
  const source=await readFile(file,'utf8');
  assert.doesNotMatch(source,/signInWithPassword|\.auth\.admin\b|SERVICE_ROLE_KEY|offlineResolver|pgliteFixture|runnerBearer|source-mock|\/fixture\/reset/);
 }
 const runtime=await readFile(resolve(root,'lib/ai-connect/runtime.ts'),'utf8');
 assert.match(runtime,/role: 'authenticated'/);assert.match(runtime,/exp: now \+ 60/);
 const route=await readFile(resolve(root,'app/api/ai/v1/operations/route.ts'),'utf8');
 assert.match(route,/operationsHandler\(productionResolver\(\)\)/);
 const configured=await readFile(resolve(root,'lib/ai-connect/configured.ts'),'utf8');
 assert.match(configured,/process\.env\.AI_CONNECT_ENABLED!=='true'/);
 const oauth=await readFile(resolve(root,'lib/ai-connect/oauth.ts'),'utf8');
 assert.match(oauth,/env\.AI_CONNECT_ENABLED !== 'true'/);
 const operations=await readFile(resolve(root,'lib/ai-connect/operations.ts'),'utf8');
 assert.match(operations,/authorizedConnection\(request,resolver\)/);
 assert.doesNotMatch(operations,/service\.(confirm|execute)\(/);
 assert.match(operations,/AI_CONNECT_WRITES_ENABLED !== 'true'/);
 assert.doesNotMatch(route,/NODE_ENV.*test|APP_ENV.*test/);
});
