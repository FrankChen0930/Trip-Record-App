import test from 'node:test';
import assert from 'node:assert/strict';
import { connections } from './auth.mjs';
test('test connections default deny, distinct random tokens, expiry and independent revoke/rebind',()=>{
 const c=connections(),a=c.bind('conn-sites'),b=c.bind('conn-claude',{operations:['list_trips']});
 assert.match(a,/^[a-f0-9]{64}$/);assert.notEqual(a,b);
 assert.equal(c.check(a,'list_trips').error.code,'FORBIDDEN');assert.equal(c.check(b,'list_trips'),null);
 assert.equal(c.check('unbound').error.status,401);
 c.revoke('conn-sites');assert.equal(c.check(a).error.status,401);assert.equal(c.check(b),null);
 const fresh=c.bind('conn-sites',{operations:['list_trips']});assert.equal(c.check(fresh,'list_trips'),null);assert.equal(c.check(a).error.status,401);
 const expired=c.bind('conn-sites',{operations:['list_trips'],ttlMs:-1});assert.equal(c.check(expired).error.status,401);
 assert.throws(()=>c.bind('conn-sites',{operations:['add_candidates']}));
});
