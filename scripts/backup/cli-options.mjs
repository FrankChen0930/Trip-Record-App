// Pure CLI contract: shared by entrypoints and documentation regression tests.
import { cli, refuse, numberOption } from './common.mjs';
export const schemas = {
  'r2-download':{manifest:{type:'string'},credentials:{type:'string'},relist:{type:'boolean'},concurrency:{type:'string',default:'4'}},
  'r2-inventory':{credentials:{type:'string'}},
  'storage-backup':{manifest:{type:'string'},download:{type:'boolean',default:false},concurrency:{type:'string',default:'2'}},
  'capacity-plan':{manifest:{type:'string'}},
  'cleanup-plan':{'backup-root':{type:'string'},days:{type:'string',default:'7'}},
  'offsite-list':{'backup-root':{type:'string'},output:{type:'string'}},
  'preflight':{'estimated-bytes':{type:'string'}},
  'manifest':{},
  'verify':{'objects-manifest':{type:'string'},'objects-root':{type:'string'},'expected-rows':{type:'string'},'actual-rows':{type:'string'}},
  'media-archive':{input:{type:'string'},manifest:{type:'string'},'chunk-bytes':{type:'string'}},
  'config-cli':{shell:{type:'boolean'}},
};
export function validateBackupOptions(name,args) {
  const need=(keys)=>{if(keys.some(k=>!args[k])) refuse('Required CLI options missing','CONFIG_INVALID','INVALID_ARGUMENT');};
  for(const key of ['max-bytes','estimated-bytes','chunk-bytes','concurrency','min-free-gb','days']) {
    if(args[key]!==undefined) numberOption(args[key],key,{integer:!['min-free-gb','days'].includes(key),min:['max-bytes','estimated-bytes','concurrency'].includes(key)?1:key==='chunk-bytes'?10240:0});
  }
  if(Number(args.concurrency)>8) refuse('Concurrency must be 1..8');
  if(Number(args['chunk-bytes'])>2*1024**3) refuse('Chunk limit must be 10 KiB..2 GiB');
  if(name==='cleanup-plan' && !args['dry-run']) refuse('Cleanup planner requires --dry-run; it never deletes');
  // Generic dry-run is an offline description; supplied values are still checked.
  if(args['dry-run'] && name!=='cleanup-plan' && name!=='offsite-list') return args;
  if(['r2-download','r2-inventory','storage-backup','capacity-plan','preflight','manifest','verify','media-archive','config-cli'].includes(name)) need(['config']);
  if(['r2-download','r2-inventory','storage-backup','media-archive'].includes(name)) need(['target']);
  if(['r2-download','capacity-plan','preflight','media-archive'].includes(name) || name==='storage-backup' && args.download) need(['max-bytes']);
  if(name==='r2-download' && !args.relist) need(['manifest']);
  if(name==='capacity-plan') need(['manifest']);
  if(name==='preflight') need(['estimated-bytes']);
  if(name==='media-archive') need(['input','manifest']);
  if(name==='offsite-list') need(['output']);
  if(name==='verify') {
    if(args['objects-manifest']) need(['objects-root']);
    if(args['expected-rows'] || args['actual-rows']) need(['expected-rows','actual-rows']);
  }
  return args;
}
export function backupOptions(name,argv) {
  if(!Object.hasOwn(schemas,name)) refuse('Unknown backup command');
  return validateBackupOptions(name,cli(schemas[name],argv));
}
