export const namedRoles = ['organizer','member','summary','uninvited','revoked'];
export function demoArgs(args, env=process.env) {
 if (env.NODE_ENV==='production' || env.VERCEL_ENV || env.TRIP_RECORD_EXPECTED_ENV==='production') throw new Error('AI_OPS_DEVELOPMENT_ONLY');
 const result={layer:null,role:null,operation:null,input:{}};
 let i=0;
 for (;i<args.length && args[i].startsWith('--');i+=2) {
  const key=args[i],value=args[i+1];
  if(key==='--layer' && result.layer===null) result.layer=value;
  else if(key==='--as' && result.role===null) result.role=value;
  else throw new Error('AI_OPS_ARGUMENTS');
 }
 if(!['mock','pglite','p'].includes(result.layer)) throw new Error('AI_OPS_LAYER_P_OR_OFFLINE_ONLY');
 if(!namedRoles.includes(result.role)) throw new Error('AI_OPS_NAMED_ROLE_ONLY');
 result.operation=args[i++];
 if(!['flow','seed','seed-extra','verify','list_trips','get_itinerary','list_candidates','get_vote_summary','add_candidates','create_plan_draft','list_activity','undo_action'].includes(result.operation)) throw new Error('AI_OPS_OPERATION');
 if(args.length>i+1) throw new Error('AI_OPS_ARGUMENTS');
 if(args[i]) {
  try {result.input=JSON.parse(args[i]);} catch {throw new Error('AI_OPS_ARGUMENTS');}
  if(!result.input || Array.isArray(result.input) || typeof result.input!=='object') throw new Error('AI_OPS_ARGUMENTS');
  if(Object.keys(result.input).some(k=>!['tripId','day','date','draft','cursor','limit'].includes(k))) throw new Error('AI_OPS_ARGUMENTS');
 }
 if(['seed','seed-extra','verify','flow'].includes(result.operation) && Object.keys(result.input).length) throw new Error('AI_OPS_ARGUMENTS');
 if (['seed','seed-extra'].includes(result.operation) && (result.layer!=='p' || result.role!=='organizer')) throw new Error('AI_OPS_SEED_P_ORGANIZER_ONLY');
 return result;
}
