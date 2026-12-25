// Pure validation for shell operator entrypoints, before config, TTY or Docker.
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { refuse, numberOption, reportError } from './common.mjs';
export function operatorOptions(name,argv) {
  const need=(ok)=>{if(!ok) refuse('Invalid operator command arguments','CONFIG_INVALID','INVALID_ARGUMENT');};
  if(name==='drill' || name==='runner') {
    const [command,...rest]=argv;
    const modes=name==='drill'?['preflight','synthetic','real','teardown','status','diagnose']:['disk','synthetic','real','diagnose'];
    need(modes.includes(command));
    const {values,positionals}=parseArgs({args:rest,allowPositionals:true,options:{keep:{type:'boolean'},'schema-catalog':{type:'boolean'}},strict:true});
    if(!['real','synthetic'].includes(command)) need(!rest.length);
    else {
      need(positionals.length===(command==='real'?1:0));
      if(command==='real') need(!positionals[0].startsWith('-') && positionals[0].endsWith('/public.dump.gpg'));
    }
    return {command,...values,positionals};
  }
  if(name==='concurrency-invite') {need(!argv.length);return {};}
  need(['db-public-backup','restore-drill'].includes(name));
  const rest=[...argv];
  const command=name==='db-public-backup'?(rest.shift()??'backup'):'restore';
  if(command==='gpg-selftest') {need(!rest.length);return {command};}
  need(name==='restore-drill' || ['backup','verify'].includes(command));
  // lib.sh requires --config first; keep the shell's ordering contract.
  need(rest[0]==='--config' && !!rest[1] && !rest[1].startsWith('--'));
  const options={config:{type:'string'},'max-bytes':{type:'string'},...(name==='restore-drill'?{
    keep:{type:'boolean'},'preserve-owner-acl':{type:'boolean'},'dump-dir':{type:'string'},port:{type:'string',default:'55479'},
  }:{})};
  const {values,positionals}=parseArgs({args:rest,allowPositionals:true,options,strict:true});
  if(command==='verify') need(positionals.length===1 && !values['max-bytes']);
  else {
    need(!positionals.length);
    numberOption(values['max-bytes'],'--max-bytes',{integer:true,min:1});
  }
  if(name==='restore-drill') {
    need(!!values['dump-dir']);
    const port=numberOption(values.port,'--port',{integer:true,min:49152});need(port<=65535 && /^\d{5}$/.test(values.port));
  }
  return {command,...values,positionals};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {operatorOptions(process.argv[2],process.argv.slice(3));} catch(e) {reportError(e);if(process.argv[2]==='drill') process.exitCode=2;}
}
