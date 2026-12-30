import { compareBookingStarts } from '../../features/travel/booking-order.ts';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const compile=(text:string)=>ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const source=compile(readFileSync(new URL('../../features/travel-mates/MatesPanel.tsx',import.meta.url),'utf8'));
// Invoke the actual button handlers with persistent hook state. No mocked tidy flow.
export function tidyHarness(reloadFails=false,uncertain=false,transport?:{preview:()=>Promise<unknown>;submit:(rows:unknown,request:string)=>Promise<unknown>;reload:()=>Promise<unknown>},panelSource?:string) {
 const state:unknown[]=[]; let cursor=0,writes=0,reads=0;const requests:string[]=[];
 const rows=[{kind:'flight',source_id:'f1'},{kind:'flight',source_id:'f2'},{kind:'lodging',source_id:'l1'}];
 let pending=rows,readError=false;
 const operation={signal:new AbortController().signal,assert:()=>{},run:async(fn:()=>unknown)=>fn()};
 const dependencies:Record<string,unknown>={
  react:{useState:(value:unknown)=>{const i=cursor++;if(!(i in state))state[i]=value;return [state[i],(v:unknown)=>{state[i]=v;}];},useRef:(value:unknown)=>{const i=cursor++;if(!(i in state))state[i]={current:value};return state[i];},useEffect:()=>{}},
  'react/jsx-runtime':require('react/jsx-runtime'),
  '@tanstack/react-query':{useQuery:()=>({isPending:false,isError:false,data:{rows:pending,token:'synthetic'},refetch:async()=>{pending=[];return {data:{rows:pending,token:'empty'}};}})},
  '../travel/booking-order':{compareBookingStarts},
  './booking-links':{},'next/link':{},
  './MatesProvider':{useMates:()=>({isPending:false,isError:readError,error:new Error('read failed'),data:{participants:[],items:[],history:[],invites:[],planner:{version:0}},refetch:async()=>{reads++;try{if(transport)await transport.reload();else if(reloadFails)throw new Error('read failed');readError=false;}catch(e){readError=true;throw e;}}})},
  '@/features/auth/hooks/useSession':{useSession:()=>({session:{user:{id:'synthetic'}}})},
  '@/features/auth/sessionBoundary':{captureSessionOperation:()=>operation,isSessionChangedError:()=>false},
  '@/features/management/hooks':{membershipEnabled:true},'@/features/management/OneTimeLink':{},
  '@/components/ui':{Card:'card',Button:'button',Disclosure:'details'},'@/components/Modal':{default:'modal'},
  './webmcp':{},'lucide-react':{},'./presentation':{sharedTitle:()=>'',sharedWhen:()=>'',sharedZoneTitle:()=>''},
  './api':{matesApi:{tidyPreview:async()=>transport?transport.preview():{rows,token:"synthetic"},tidy:async(_trip:string,_rows:unknown,request:string)=>{requests.push(request);writes++;if(transport)return transport.submit(_rows,request);if(uncertain && writes===1)throw new Error('timeout');return {item_ids:['i1','i2','i3']};}}},
  './model':{statuses:{}},'./SummaryForm':{},'./PasteResults':{},'./mates.css':{},
 };
 const exports={} as {default:(p:unknown)=>{type:(p:unknown)=>unknown;props:unknown}};
 new Function('require','exports',panelSource?compile(panelSource):source)((name:string)=>{assert.ok(name in dependencies,`Unexpected dependency ${name}`);return dependencies[name];},exports);
 const render=()=>{cursor=0;const wrapper=exports.default({tripId:'trip',mode:'wallet'});return wrapper.type(wrapper.props);};
 type Element={type:unknown;props:{children?:unknown;onClick?:()=>Promise<void>;isOpen?:boolean}};
 const nodes=(v:unknown):Element[]=>Array.isArray(v)?v.flatMap(nodes):v && typeof v==='object' && 'props' in v?[v as Element,...nodes((v as Element).props.children)]:[];
 const click=async(label:string)=>{const button=nodes(render()).find(n=>n.type==='button' && text(n.props.children).startsWith(label));assert.ok(button,`button ${label}`);await button.props.onClick!();};
 const text=(v:unknown):string=>Array.isArray(v)?v.map(text).join(''):typeof v==='string'?v:v && typeof v==='object' && 'props' in v?text((v as Element).props.children):'';
 return {click,clickTwice:async(label:string)=>{const button=nodes(render()).find(n=>n.type==='button' && text(n.props.children).startsWith(label));assert.ok(button);await Promise.all([button.props.onClick!(),button.props.onClick!()]);},requests:()=>requests,text:()=>text(render()),writes:()=>writes,reads:()=>reads,entry:()=>text(render()).includes('整理既有航班與住宿（'),open:()=>nodes(render()).filter(n=>n.type==='modal' && n.props.isOpen).length};
}
