import test from 'node:test';
import assert from 'node:assert/strict';
import {parseProposal,instant,requiredScopes,proposalSchemas} from './create-input.ts';
const flight=()=>({flightNumber:'ZZ100',departure:{airport:'TPE',date:'2035-01-16',time:'09:00',timezone:'Asia/Taipei'},arrival:{airport:'CJU',date:'2035-01-16',time:'12:00',timezone:'Asia/Seoul'},status:'tentative'});
const lodging=()=>({name:'合成住宿',checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'confirmed'});
const input=()=>({requestId:'synthetic-create',name:'合成旅行',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul',flights:[flight()],lodgings:[lodging()]});
test('appendix contracts accept trip bundles and scoped existing bookings without adding identity',()=>{
 const i=input();assert.deepEqual(parseProposal('create_trip',i),i);
 assert.deepEqual(requiredScopes('create_trip',i),['create_trip','add_flight','add_lodging']);
 const scope={tripId:'44000000-0000-4000-8000-000000000001',requestId:'synthetic'};
 assert.ok(parseProposal('add_flight',{scope,flight:flight()}));assert.ok(parseProposal('add_lodging',{scope,lodging:lodging()}));
 for(const key of ['tripId','actor','owner','confirmed','authorizationId']) assert.throws(()=>parseProposal('create_trip',{...i,[key]:'forged'}),/INVALID_INPUT/);
 for(const key of ['__proto__','constructor','toString']) {const forged=JSON.parse(JSON.stringify(i));Object.defineProperty(forged,key,{value:'forged',enumerable:true});assert.throws(()=>parseProposal('create_trip',forged),/INVALID_INPUT/);}
 assert.equal(proposalSchemas.create_trip.additionalProperties,false);
});
for(const [label,change] of Object.entries({
 'invalid calendar date':(i:ReturnType<typeof input>)=>{i.startDate='2035-02-30';},
 'date order':(i:ReturnType<typeof input>)=>{i.endDate='2035-01-15';},
 'invalid timezone':(i:ReturnType<typeof input>)=>{i.timezone='Nowhere/Invalid';},
 'airport code':(i:ReturnType<typeof input>)=>{i.flights[0].departure.airport='tpe';},
 '24 hour time':(i:ReturnType<typeof input>)=>{i.flights[0].departure.time='24:00';},
 'time seconds':(i:ReturnType<typeof input>)=>{i.flights[0].departure.time='09:00:00';},
 'arrival absolute time':(i:ReturnType<typeof input>)=>{i.flights[0].arrival.time='09:30';},
 'zero lodging nights':(i:ReturnType<typeof input>)=>{i.lodgings[0].checkOut='2035-01-16';},
 'unreasonable lodging nights':(i:ReturnType<typeof input>)=>{i.lodgings[0].checkOut='2037-01-20';},
 'empty array':(i:ReturnType<typeof input>)=>{i.flights=[];},
 'too many flights':(i:ReturnType<typeof input>)=>{i.flights=Array(13).fill(flight());},
 'invalid status':(i:ReturnType<typeof input>)=>{i.flights[0].status='paid';},
})) test('input validation refuses '+label,()=>{const i=input();change(i);assert.throws(()=>parseProposal('create_trip',i),/INVALID_INPUT/);});
test('zones govern absolute time, overnight crossing and DST gaps',()=>{
 const i=input();i.flights[0].departure={airport:'LAX',date:'2035-01-16',time:'23:00',timezone:'America/Los_Angeles'};i.flights[0].arrival={airport:'TPE',date:'2035-01-18',time:'06:00',timezone:'Asia/Taipei'};
 assert.ok(parseProposal('create_trip',i));
 assert.throws(()=>instant({airport:'JFK',date:'2035-03-11',time:'02:30',timezone:'America/New_York'}),/INVALID_INPUT/);
});
test('schema string/integer bounds, urls and scoped identities are strict',()=>{
 for(const extras of [{name:'x'.repeat(101)},{requestId:''},{travelers:0},{travelers:1.2},{currency:'krw'},{note:'x'.repeat(501)}]) assert.throws(()=>parseProposal('create_trip',{...input(),...extras}));
 for(const url of ['javascript:alert(1)','https://synthetic:password@example.test/']) assert.throws(()=>parseProposal('create_trip',{...input(),lodgings:[{...lodging(),url}]}));
 assert.throws(()=>parseProposal('add_flight',{scope:{tripId:'invalid',requestId:'synthetic'},flight:flight()}));
 assert.throws(()=>parseProposal('add_flight',{scope:{tripId:'44000000-0000-4000-8000-000000000001',requestId:'synthetic',actor:'forged'},flight:flight()}));
});
test('Sites Stage 2 schemas accept exact expense/candidate/draft inputs and reject caller versions',()=>{
 const scope={tripId:'44000000-0000-4000-8000-000000000001',requestId:'synthetic-stage2'};
 const expense={name:'合成餐費',amount:12.34,currency:'USD',date:'2035-01-17'};
 assert.ok(parseProposal('add_expense',{scope,expense}));
 for(const e of [{amount:0},{amount:-1},{amount:Infinity},{amount:NaN},{amount:1.001},{amount:0.001},{amount:1.2,currency:'JPY'},{amount:1.2,currency:'KRW'},{currency:'CAD'},{currency:'usd'},{amount:1e20},{date:'2035-02-30'},{payer:'不接受外部付款人'}]) assert.throws(()=>parseProposal('add_expense',{scope,expense:{...expense,...e}}));
 assert.ok(parseProposal('add_expense',{scope,expense:{...expense,currency:'KRW',amount:100}}));
 const candidates={scope,candidates:[{clientRef:'s1',name:'合成景點',category:'attraction'}],selectedRefs:['s1']};
 const draft={scope,name:'合成草案',active:false,placements:[{candidateId:scope.tripId,day:1,start:'09:00',end:'10:00'}]};
 assert.ok(parseProposal('add_candidates',candidates));assert.ok(parseProposal('create_plan_draft',draft));
 for(const [op,i] of [['add_candidates',candidates],['create_plan_draft',draft],['add_expense',{scope,expense}]] as const) assert.throws(()=>parseProposal(op,{...i,scope:{...scope,expectedVersion:'forged'}}));
 assert.throws(()=>parseProposal('add_candidates',{...candidates,candidates:Array(51).fill(candidates.candidates[0])}));
 assert.throws(()=>parseProposal('add_candidates',{...candidates,selectedRefs:[]}));
 assert.throws(()=>parseProposal('create_plan_draft',{...draft,active:true}));
 assert.throws(()=>parseProposal('create_plan_draft',{...draft,placements:[{...draft.placements[0],start:'24:00'}]}));
});
