import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { backupOptions } from './cli-options.mjs';
import { options, validateOptions, validateReportName } from './reconcile.mjs';
import { parseMediaArgs } from './media-flow.mjs';
import { parseArgs as inventoryOptions } from './r2-readonly-inventory.mjs';
import { operatorOptions } from './operator-options.mjs';

// These stand in for private operator variables, never read the shell environment.
const variables: Record<string,string>={HOME:'/tmp/demo-owner',CONFIG:'/tmp/demo-backups/backup.env',
  BACKUP_ROOT:'/tmp/demo-backups',DB_SET:'/tmp/demo-backups/database/demo-run',RUN:'/tmp/demo-backups/media/demo-run',
  INVENTORY:'/tmp/demo-backups/r2/inventory-demo-run',REPORT_DIR:'/tmp/demo-backups/reconcile/demo-run',
  CREDS:'/tmp/demo-backups/demo-credentials.gpg',BUCKET:'demo-bucket',BUDGET:'8589934592'};
export function tokens(line:string) {
  // Deliberately no eval, shell expansion, subprocesses or config reads.
  const result:string[]=[];
  let token='',quote='',active=false;
  for(let i=0;i<line.length;i++) {
    const c=line[i];
    if(!quote && c==='#' && !active) break;
    if(c==='\\' && quote!=="'") {assert.ok(i+1<line.length);token+=line[++i];active=true;continue;}
    if(c===quote) {quote='';continue;}
    if(!quote && (c==='"' || c==="'")) {quote=c;active=true;continue;}
    if(!quote && /\s/.test(c)) {if(active) result.push(token);token='';active=false;continue;}
    token+=c;active=true;
  }
  assert.equal(quote,'','unclosed shell quote');
  if(active) result.push(token);
  return result.map(value=>value.replace(/\$\{(\w+)\}|\$(\w+)/g,(_all,a,b)=> {
    const name=a??b;assert.ok(Object.hasOwn(variables,name),`unmapped documentation variable ${name}`);return variables[name];
  }).replace(/<[^>]+>/g,placeholder=> {
    if(/ISO|TIME/.test(placeholder)) return '2026-12-24T17:18:00Z';
    if(/BUCKET/.test(placeholder)) return 'demo-bucket';
    return 'demo-run';
  }));
}
export function validateCommand(line:string) {
  const argv=tokens(line);
  assert.ok(['bash','node'].includes(argv.shift()!));
  while(argv[0]?.startsWith('--')) argv.shift();
  const path=argv.shift()!;
  const name=path.split('/').at(-1)!.replace(/\.(sh|mjs)$/,'');
  if(name==='reconcile') {const args=options(argv);validateOptions(args);assert.ok(args['backup-root']);return;}
  if(name==='media-archive' && path.endsWith('.sh') || name==='media-flow') {parseMediaArgs(argv);return;}
  if(name==='r2-readonly-inventory') {inventoryOptions(argv);return;}
  if(['drill','runner','concurrency-invite','db-public-backup','restore-drill'].includes(name)) {operatorOptions(name,argv);return;}
  // No fallback: a new documented entrypoint must be wired to its real parser.
  backupOptions(name,argv);
}
async function markdown(dir:string):Promise<string[]> {
  const result:string[]=[];
  for(const item of await readdir(dir,{withFileTypes:true})) {
    if(item.name==='superpowers') continue;
    const path=join(dir,item.name);
    if(item.isDirectory()) result.push(...await markdown(path));
    else if(item.isFile() && item.name.endsWith('.md')) result.push(path);
  }
  return result;
}
test('actual fenced backup/drill CLI examples use the real offline validators',async()=> {
  let count=0;const covered=new Set<string>();const stagingCommands:string[]=[];
  for(const path of await markdown('docs')) {
    const text=await readFile(path,'utf8');
    for(const block of text.matchAll(/^```(?:bash|sh|shell)\s*\n([\s\S]*?)^```/gm)) {
      for(const line of block[1].replace(/\\\r?\n/g,' ').split('\n')) {
        if(!/^\s*(?:bash|node)(?:\s+--[\w-]+)*\s+scripts\/(?:backup|drill)\/[^\s]+\.(?:sh|mjs)(?:\s|$)/.test(line)) continue;
        assert.doesNotThrow(()=>validateCommand(line),`${path}: ${line}`);
        count++;covered.add(path);
        if (/docs\/ops\/STAGING_[^/]+\.md$/.test(path)) stagingCommands.push(line);
      }
    }
  }
  // The docs walk includes every staging runbook, including future backup/drill examples.
  for (const command of stagingCommands) assert.throws(()=>validateCommand(command+' --docs-regression-unknown'));
  console.log(`Validated ${count} documented backup/drill commands (${stagingCommands.length} staging)`);
  assert.ok(count>=39,`expected all documented commands, found ${count}`);
  for(const path of ['docs/ops/MEDIA_BACKUP_RUNBOOK.md','docs/ops/RESTORE_DRILL_RUNBOOK.md',
    'docs/hotfix/HOTFIX_1_0_RUNBOOK.md','docs/hotfix/HOTFIX_1_0_DEPLOYMENT.md','docs/reports/OWNER_ACTIONS_20261225.md']) assert.ok(covered.has(path),path);
});
test('document command validation rejects drift in names, enums, required flags and unknown flags',()=> {
  const reconcile='bash scripts/backup/reconcile.sh --backup-root "$BACKUP_ROOT" --dump-dir "$DB_SET" --manifest "$INVENTORY" --bucket "$BUCKET" --kind r2 --db-snapshot-time 2026-12-24T18:38:00Z --target "$REPORT_DIR" --report reconcile-photos.json';
  validateCommand(reconcile);
  for(const [from,to] of [['reconcile-photos.json','reconcile-../photos.json'],['reconcile-photos.json','""'],['--kind r2','--kind photos'],
    ['--db-snapshot-time 2026-12-24T18:38:00Z',''],['--manifest "$INVENTORY"',''],['--bucket "$BUCKET"','--bucket ../demo'],['--report','--reports'],['--kind r2','--config "$CONFIG" --kind r2']]) assert.throws(()=>validateCommand(reconcile.replace(from,to)));
  for(const line of [
    'node scripts/backup/r2-readonly-inventory.mjs --samples 51',
    'node scripts/backup/r2-download.mjs --config "$CONFIG" --target "$RUN" --manifest "$INVENTORY" --max-bytes 1 --concurrency 9',
    'node scripts/backup/storage-backup.mjs --config "$CONFIG" --target "$RUN" --download',
    'bash scripts/backup/media-archive.sh encrypt --config "$CONFIG" --input "$RUN" --target "$RUN" --max-bytes 1',
    'bash scripts/backup/media-archive.sh restore "$RUN"',
    'bash scripts/backup/media-archive.sh verify --remove-staging "$RUN"',
    'node scripts/backup/cleanup-plan.mjs --backup-root "$BACKUP_ROOT" --days -1 --dry-run',
    'node scripts/backup/offsite-list.mjs --backup-root "$BACKUP_ROOT" --dry-run',
    'bash scripts/backup/db-public-backup.sh backup --max-bytes 1 --config "$CONFIG"',
    'bash scripts/backup/restore-drill.sh --config "$CONFIG" --dump-dir "$DB_SET" --max-bytes 1 --port 5432',
    'bash scripts/drill/drill.sh status --keep',
    'bash scripts/drill/drill.sh real "$DB_SET"',
    'bash scripts/drill/drill.sh synthetic --unknown',
    'bash scripts/drill/concurrency-invite.sh --unknown',
  ]) assert.throws(()=>validateCommand(line),line);
  validateCommand('bash scripts/drill/drill.sh synthetic --schema-catalog --keep');
});
test('strict report basenames accept documented and legacy names with an exact 64 character limit',()=> {
  for(const name of ['reconcile-photos.json','reconcile-covers.json','reconcile-r2.json','reconcile-storage.json','reconcile-demo-2.json',`reconcile-${'a'.repeat(49)}.json`]) assert.equal(validateReportName(name),name);
  for(const name of ['',undefined,'reconcile-.json','reconcile--a.json','reconcile-a-.json','reconcile-a..json','reconcile-A.json','reconcile-a/b.json','reconcile-a\\b.json','reconcile-a.json\n','-reconcile-a.json',`reconcile-${'a'.repeat(50)}.json`]) assert.throws(()=>validateReportName(name));
});

test('documented install commands create every report ancestor privately',async()=> {
  const {mkdtemp,rm,lstat}=await import('node:fs/promises');
  const {spawnSync}=await import('node:child_process');
  const {reportTarget}=await import('./reconcile.mjs');
  const root=await mkdtemp('/tmp/demo-doc-permissions-');
  try {
    for(const path of ['docs/ops/MEDIA_BACKUP_RUNBOOK.md','docs/reports/OWNER_ACTIONS_20261225.md']) {
      const text=await readFile(path,'utf8');
      const line=text.split('\n').find(line=>line.startsWith('install -d') && line.includes('$REPORT_DIR'));
      assert.ok(line,`report setup command missing: ${path}`);
      const args=tokens(line).map(value=>value.replace(variables.BACKUP_ROOT,root));
      const command=args.shift()!;assert.equal(command,'install');
      const result=spawnSync(command,args,{encoding:'utf8'});assert.equal(result.status,0);
      for(const dir of [root,join(root,'reconcile'),join(root,'reconcile/demo-run')]) assert.equal((await lstat(dir)).mode&0o777,0o700,path);
      assert.equal(await reportTarget(root,join(root,'reconcile/demo-run'),'reconcile-photos.json'),join(root,'reconcile/demo-run/reconcile-photos.json'));
    }
  } finally {await rm(root,{recursive:true,force:true});}
});
