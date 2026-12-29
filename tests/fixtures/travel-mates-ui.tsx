// Offline browser harness: actual App components, synthetic transport and identity only.
import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import MatesPanel from '../../features/travel-mates/MatesPanel';
import {captureSessionOperation,createIdentityBoundary,resetSessionState} from '../../features/auth/sessionBoundary';
import {useSyncExternalStore} from 'react';
const query=new QueryClient({defaultOptions:{queries:{retry:false}}});
let user='synthetic-a';const listeners=new Set<()=>void>();
const identity=createIdentityBoundary(()=>{resetSessionState();query.clear();});identity('SIGNED_IN',user);
export function useSession(){const id=useSyncExternalStore(cb=>{listeners.add(cb);return ()=>listeners.delete(cb);},()=>user);return {session:{user:{id}},loading:false};}
export const membershipEnabled=true;
const participants=[{id:'a',nickname:'合成旅伴甲'},{id:'b',nickname:'合成旅伴乙'}];
const hotel={name:'合成旅店',address:'合成街',check_in:'2035-01-16',check_out:'2035-01-20',map_url:'https://www.google.com/maps/search/SyntheticHotel',website_url:'https://example.test/'};
const data={me:'a',organizer:false,participants,planner:{member_id:null,version:0},items:[
 {id:'flight',trip_id:'synthetic-trip',kind:'flight',version:1,status:'pending',assignee:null,summary:{name:'DEMO101',flight_no:'DEMO101',dep_airport:'TPE',arr_airport:'ICN',dep_terminal:'1',arr_terminal:'2',dep_local:'2035-01-16T08:00',arr_local:'2035-01-16T11:30',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul'}},
 {id:'hotel-a',trip_id:'synthetic-trip',kind:'lodging',version:1,status:'pending',assignee:null,summary:hotel},
 {id:'hotel-b',trip_id:'synthetic-trip',kind:'lodging',version:1,status:'pending',assignee:null,summary:{...hotel,address:'另一合成街'}},
],history:[],invites:[]};
window.mutations=0;
export const matesApi={
 async read(){return structuredClone({...data,me:user==='synthetic-a'?'a':'b'});},
 async write(trip,id,version,request,origin,value,op){
  await op.run(()=>Promise.resolve());window.mutations++;
  const old=data.items.find(i=>i.id===id);if(old)Object.assign(old,value,{version:old.version+1});
  else data.items.push({...value,id:'new-'+request,version:1,trip_id:trip});
  return {id};
 },
 async planner(trip,member,version,request,op){await op.run(()=>Promise.resolve());window.mutations++;data.planner={member_id:member,version:version+1};},
};
function App(){return <><button style={{minHeight:44}} onClick={()=>{user=user==='synthetic-a'?'synthetic-b':'synthetic-a';identity('SIGNED_IN',user);listeners.forEach(l=>l());}}>切換合成帳號</button><MatesPanel tripId="synthetic-trip" /></>;}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={query}><App /></QueryClientProvider>);
// Keep the actual identity guard reachable in the fixture bundle.
captureSessionOperation().assert();
