/** Offline audit: supply files extracted with git show d449e70:<path>. */
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const root=process.cwd();
const require=createRequire(root+'/package.json'),ts=require('typescript');
const {tidyHarness}=await import(root+'/tests/helpers/mates-panel-harness.ts');
if(process.argv.length!==4)throw new Error('Usage: node --experimental-strip-types scripts/ai-connect/tidy-failure-audit.mjs <baseline-api.ts> <baseline-panel.tsx>');
const get=path=>readFileSync(process.argv[path.endsWith('api.ts')?2:3],'utf8');
const panel=get('features/travel-mates/MatesPanel.tsx');
const compiled=ts.transpileModule(get('features/travel-mates/api.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const operation={run:fn=>fn()};
const exports={};
new Function('require','exports',compiled)(name=>name.includes('sessionBoundary')?{captureSessionOperation:()=>operation}:{defaultMembershipClient:{}},exports);
for(const [message,code] of [['MATES_FORBIDDEN','42501'],['MATES_CONFLICT','40001'],['MATES_INVALID','P0001'],['MATES_REPLAY_MISMATCH','P0001'],['MATES_PRIVATE_OR_INVALID','P0001'],['MATES_PUBLIC_URL_REQUIRED','P0001'],...['23503','23505','23514','42501','55P03','57014','40P01','40001','42883','PGRST202'].map(sqlState=>['redacted database failure',sqlState])]){
 const api=exports.createMatesApi({rpc:async()=>({data:null,error:{message,code}})});
 let display='';
 const h=tidyHarness(false,false,{preview:async()=>[{kind:'flight',source_id:'f1'}],submit:async()=>{try{await api.tidy('trip',[],'req',operation);}catch(e){display=e.message;throw e;}},reload:async()=>{}},panel);
 await h.click('整理既有航班與住宿');await h.click('確認整理全部摘要');assert.ok(h.text().includes(display));assert.equal(h.open(),1);
 console.log((message.startsWith('MATES_')?message:code)+': '+display);
}
