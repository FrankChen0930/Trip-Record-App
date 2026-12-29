// Offline browser harness: actual App components, synthetic transport and identity only.
import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import ProposalPage from '../../features/travel-mates/ProposalPage';
import { MatesProvider } from '../../features/travel-mates/MatesProvider';
import MatesPanel from '../../features/travel-mates/MatesPanel';
import {captureSessionOperation,createIdentityBoundary,resetSessionState} from '../../features/auth/sessionBoundary';
import {useState,useSyncExternalStore,type ComponentProps} from 'react';
import type {SessionOperation} from '../../features/auth/sessionBoundary';
import type {ItemValue,Snapshot} from '../../features/travel-mates/model';
declare global {interface Window {mutations:number}}
const query=new QueryClient({defaultOptions:{queries:{retry:false}}});
let user='synthetic-a';const listeners=new Set<()=>void>();
const identity=createIdentityBoundary(()=>{resetSessionState();query.clear();});identity('SIGNED_IN',user);
export function useSession(){const id=useSyncExternalStore(cb=>{listeners.add(cb);return ()=>listeners.delete(cb);},()=>user);return {session:{user:{id}},loading:false};}
export const membershipEnabled=true;
const participants=[{id:'a',nickname:'合成旅伴甲'},{id:'b',nickname:'合成旅伴乙'}];
const hotel={name:'合成旅店',address:'合成街',check_in:'2035-01-16',check_out:'2035-01-20',map_url:'https://www.google.com/maps/search/SyntheticHotel',website_url:'https://example.test/'};
const data:Snapshot={me:'a',organizer:false,participants,planner:{member_id:null,version:0},items:[
 {id:'flight',source_id:'synthetic-flight-source',trip_id:'synthetic-trip',kind:'flight',version:1,status:'pending',assignee:null,summary:{name:'DEMO101',flight_no:'DEMO101',dep_airport:'TPE',arr_airport:'ICN',dep_terminal:'1',arr_terminal:'2',dep_local:'2035-01-16T08:00',arr_local:'2035-01-16T11:30',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul'}},
 {id:'hotel-a',source_id:'synthetic-hotel-source',trip_id:'synthetic-trip',kind:'lodging',version:1,status:'pending',assignee:null,summary:hotel},
 {id:'hotel-b',trip_id:'synthetic-trip',kind:'lodging',version:1,status:'pending',assignee:null,summary:{...hotel,address:'另一合成街'}},
],history:[],invites:[]};
window.mutations=0;let proposalState='pending';let tidied=false;
const tidyRows=[{kind:'lodging' as const,source_id:'synthetic-legacy-hotel',summary:{...hotel,name:'合成既有住宿'},status:'pending' as const,token:'synthetic-snapshot'}];
export const matesApi={
 async tidyPreview(trip:string,op:SessionOperation){await op.run(()=>Promise.resolve());return tidied?[]:structuredClone(tidyRows);},
 async tidy(trip:string,rows:typeof tidyRows,request:string,op:SessionOperation){
  await op.run(()=>Promise.resolve());window.mutations++;tidied=true;
  data.items.push({id:'tidied-hotel',trip_id:trip,kind:'lodging',source_id:rows[0].source_id,summary:rows[0].summary,status:'pending',assignee:null,version:1});
  return {item_ids:['tidied-hotel']};
 },
 async proposal(trip:string,id:string,action:'read'|'confirm'|'cancel',op:SessionOperation) {
  await op.run(()=>Promise.resolve());
  if(user!=='synthetic-a')throw new Error('你已無此提案的確認資格。');
  if(action==='confirm'){proposalState='applied';window.mutations++;}
  if(action==='cancel')proposalState='cancelled';
  return {id,tripId:trip,status:proposalState,before:data.items[1],value:{...data.items[1],status:'booked',summary:{...hotel,description:'合成新介紹',website_url:'https://www.example.test/'}},expiresAt:'2035-01-16T00:00:00Z',participants};
 },
 async read(){return structuredClone({...data,me:user==='synthetic-a'?'a':'b'});},
 async write(trip:string,id:string|null,version:number,request:string,origin:'manual'|'paste',value:ItemValue,op:SessionOperation){
  await op.run(()=>Promise.resolve());window.mutations++;
  const old=data.items.find(i=>i.id===id);if(old)Object.assign(old,value,{version:old.version+1});
  else data.items.push({...value,id:'new-'+request,version:1,trip_id:trip});
  return {id};
 },
 async planner(trip:string,member:string|null,version:number,request:string,op:SessionOperation){await op.run(()=>Promise.resolve());window.mutations++;data.planner={member_id:member,version:version+1};},
};
function App(){const [proposal,setProposal]=useState(false);return <><button style={{minHeight:44}} onClick={()=>{proposalState='pending';setProposal(v=>!v);}}>開關合成提案</button><button style={{minHeight:44}} onClick={()=>{user=user==='synthetic-a'?'synthetic-b':'synthetic-a';identity('SIGNED_IN',user);listeners.forEach(l=>l());}}>切換合成帳號</button>{proposal?<ProposalPage tripId="synthetic-trip" proposalId="synthetic-proposal"/>:<MatesProvider tripId="synthetic-trip"><MatesPanel tripId="synthetic-trip" mode="wallet" /></MatesProvider>}</>;}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={query}><App /></QueryClientProvider>);
// Keep the actual identity guard reachable in the fixture bundle.
captureSessionOperation().assert();

// The Next router is absent in this offline component harness.
export default function TestLink({href,children,...props}:ComponentProps<'a'>) {return <a href={href} {...props}>{children}</a>;}

export function usePathname(){return '/trip/synthetic-trip';}
