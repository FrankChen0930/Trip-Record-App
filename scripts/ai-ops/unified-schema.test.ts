import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {operations} from '../../lib/ai-connect/oauth.ts';
import {mcpTools} from '../../lib/ai-connect/mcp.ts';
test('single Sites handoff embeds exactly the generated contracts, including source links and App-only tidy',async()=>{
 const schema=JSON.parse(await readFile(new URL('../../docs/launch/SITES_V5_SCHEMAS.json',import.meta.url),'utf8'));
 const spec=await readFile(new URL('../../docs/launch/SITES_V5_SPEC.md',import.meta.url),'utf8');
 const appendix=spec.split('<!-- BEGIN GENERATED SCHEMAS -->')[1].split('<!-- END GENERATED SCHEMAS -->')[0];
 assert.deepEqual(JSON.parse(appendix.split('```json')[1].split('```')[0]),schema);
 assert.deepEqual(Object.keys(schema.operations).sort(),[...operations].sort());
 for(const tool of mcpTools)assert.deepEqual(schema.operations[tool.name].inputSchema,tool.inputSchema);
 assert.ok(schema.$defs.sharedItem.required.includes('source_id'));assert.deepEqual(schema.$defs.sharedItem.properties.source_id.type,['string','null']);
 assert.ok(schema.operations.get_shared_summary);
 for(const name of ['app_mates_tidy_preview','app_mates_tidy']){assert.ok(schema.appOnly[name]);assert.equal(Object.hasOwn(schema.operations,name),false);assert.equal(mcpTools.some(t=>t.name===name),false);}
});
