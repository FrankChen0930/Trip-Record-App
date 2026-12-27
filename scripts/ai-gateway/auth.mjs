import { randomBytes } from 'node:crypto';
import { readOperations } from '../../lib/ai-ops/contracts.ts';
export const refusal = (code='INVALID_SESSION',status=401) => ({ok:false,error:{code,status}});
/** Runner-only controls. Tokens never appear in responses, URLs or logs. */
export function connections() {
 const records = new Map();
 return {
  bind(id, { operations=[], ttlMs=300000 }={}) {
   if(!['conn-sites','conn-claude'].includes(id) || operations.some(op=>!readOperations.includes(op)) || !Number.isFinite(ttlMs)) throw new Error('TEST_BINDING_INVALID');
   for(const record of records.values()) if(record.id===id) record.revoked=true;
   const token=randomBytes(32).toString('hex');
   records.set(token,{id,operations:new Set(operations),expires:Date.now()+ttlMs,revoked:false});
   return token;
  },
  revoke(id) { for(const record of records.values()) if(record.id===id) record.revoked=true; },
  check(token, operation) {
   const record=records.get(token);
   if(!record || record.revoked || record.expires<=Date.now()) return refusal();
   if(operation && !record.operations.has(operation)) return refusal('FORBIDDEN',403);
   return null;
  },
 };
}
