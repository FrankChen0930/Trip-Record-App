import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupSourceClaims,claimBadges,claimValue,type SourceClaim} from './sourceClaims.ts';
const row:SourceClaim={id:'synthetic',source:{platform:'official',field:'hours',obtained_on:'2026-01-01',last_verified_on:'2026-01-01',visibility:'trip'},recorded:true,claimedValue:'09:00',adoptedValue:'10:00'};
test('C01 visible claims only determine conflicts; missing records do not invent values',()=>{
 assert.equal(groupSourceClaims([row,{...row,id:'unknown',recorded:false,claimedValue:null}])[0].conflict,false);
 assert.equal(groupSourceClaims([row,{...row,id:'second',claimedValue:'10:00'}])[0].conflict,true);
 assert.equal(groupSourceClaims([row])[0].adoptedValue,'10:00');
 assert.equal(groupSourceClaims([{...row,claimedValue:{b:2,a:1}},{...row,claimedValue:{a:1,b:2}}])[0].conflict,false);
 assert.equal(claimValue(undefined),'未記錄');
});
test('C01 freshness uses last verification, never failed check date',()=>{
 assert.deepEqual(claimBadges({...row.source,checked_on:'2026-12-26',status:'unconfirmed'},'2026-12-26'),['official','stale']);
 assert.deepEqual(claimBadges({...row.source,platform:'ai',last_verified_on:undefined},'2026-12-26'),['ai_estimate','unverified']);
});
