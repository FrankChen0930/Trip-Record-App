import { entry } from './common.mjs';

export function sanitizedMessage(value) {
 return String(value ?? '').replace(/eyJ[A-Za-z0-9_.-]*/g,'[JWT]')
  .replace(/(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+@/gi,'$1[REDACTED]@')
  .replace(/((?:password|passwd|secret|token)\s*[=:]\s*)[^\s,;]+/gi,'$1[REDACTED]')
  .replace(/[\r\n\t\x00-\x1f\x7f]/g,' ').slice(0,300);
}
export function failureFields(error) {
 const timeout=String(error?.code)==='57014'||error?.name==='TimeoutError'||/statement timeout|canceling statement/i.test(error?.message??'');
 return {outcome:timeout?'timeout':'failure',real_pg_ms:null,pglite_ms:null,
  error_code:error?.code==='ERR_ASSERTION'?'ASSERTION':String(error?.code??(timeout?'57014':error?.name??'Error')),error_message:sanitizedMessage(error?.message)};
}
export async function attempt(record,step,run) {
 try {return {ok:true,value:await run()};}
 catch(error) {record({step,...failureFields(error)});return {ok:false,error};}
}
export function strictPerfLabel(label) {return ['optimized','reapplied','profile-optimized','profile-reapplied'].includes(label);}
export function perfEntry(main) {
 entry({...main,run:async()=>{
  try {return await main.run();}
  catch(error) {
   if(process.env.LOCAL_DEBUG==='1') console.error(`LOCAL_DEBUG ${sanitizedMessage(error?.name??'Error')} ${sanitizedMessage(error?.message)}`);
   throw error; // entry always prints its fixed LOCAL_* code and sets exit 1.
  }
 }});
}
