import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createMembershipsApi } from './api.ts';
test('access and roster use caller facts; revocation does not reuse old qualification', async()=>{
  let legacy=true;
  const calls:string[]=[];
  const api=createMembershipsApi({rpc:async(name)=>{
    calls.push(name);
    return {error:null,data:name==='app_trip_role'?'spectator':name==='app_trip_authorization_facts'?{legacyGroupEdit:legacy}:[]};
  }});
  assert.deepEqual(await api.tripAccess('demo-trip'),{role:'spectator',legacyEditor:true});
  await api.companions('demo-trip');assert.ok(calls.includes('app_list_trip_companions'));
  legacy=false;calls.length=0;
  assert.deepEqual(await api.tripAccess('demo-trip'),{role:'spectator',legacyEditor:false});
  await api.companions('demo-trip');assert.ok(calls.includes('app_list_trip_participants'));assert.ok(!calls.includes('app_list_trip_companions'));
});
type Element={type:unknown;props:Record<string,unknown>};
test('actual trip layout renders the original app for frozen editors and shared view for spectators',()=>{
  let access={role:'spectator',legacyEditor:true};
  const jsx=(type:unknown,props:Record<string,unknown>)=>({type,props});
  const compiled=ts.transpileModule(readFileSync('app/trip/[id]/layout.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const dependencies:Record<string,unknown>={
    'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'fragment'},
    '@tanstack/react-query':{useQuery:()=>({data:access,isPending:false,isError:false})},
    '@/features/management/hooks':{membershipEnabled:true,useMembership:()=>({data:{id:'demo-member',status:'active'},isPending:false,isError:false})},
    'next/navigation':{usePathname:()=>'/trip/demo-trip',useParams:()=>({id:'demo-trip'})},
    '@/features/travel-mates/MatesProvider':{MatesProvider:'provider'},
    '@/features/memberships/api':{membershipsApi:{}},'@/components/ui':{},'next/link':{},
    '@/features/trips/hooks/useTrip':{},'@/features/groups/hooks/useGroups':{},'@/features/members/hooks/useCurrentMember':{},
  };
  const exports={} as {default:(props:{children:string})=>Element};
  new Function('require','exports',compiled)((name:string)=>{
    if(!(name in dependencies))throw new Error(`Unexpected dependency ${name}`);
    return dependencies[name];
  },exports);
  const render=()=>{const outer=exports.default({children:'original-app'});return (outer.type as (p:Record<string,unknown>)=>Element)(outer.props);};
  assert.equal(render().props.children,'original-app');
  access={role:'spectator',legacyEditor:false};assert.equal(render().props.tripId,'demo-trip');
  access={role:'none',legacyEditor:false};assert.equal(render().props.children,undefined);assert.ok(render().props.retry);
  access={role:'participant',legacyEditor:false};assert.equal(render().props.children,'original-app');
});
