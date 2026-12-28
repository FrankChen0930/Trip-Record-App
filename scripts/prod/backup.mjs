import { spawn } from 'node:child_process';
import { open, readFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { inventoryQueries } from './upgrade.mjs';
// Keep the complete archive; a restore list selects only objects owned by the app.
export function restoreList(toc,{existingSchemas=['public','extensions'],managedProject=false}={}) {
  const lines=toc.split('\n').filter(line=>{
    if (!line || line.startsWith(';')) return true;
    // Membership is reapplied from the private catalog after all tables/data exist.
    // Supabase owns its publication; a disposable PG17 target may need it created.
    if (/^\d+; \d+ \d+ (?:PUBLICATION(?: TABLE| TABLES IN SCHEMA)? |(?:COMMENT|ACL|SECURITY LABEL) - PUBLICATION )/.test(line)) return false;
    const schema=line.match(/^\d+; \d+ \d+ SCHEMA - (\S+) /)?.[1];
    if (schema && existingSchemas.includes(schema)) return false;
    // Schema-scoped pg_dump may omit extension declarations while retaining defaults
    // that call their functions. These prerequisites are installed/verified first.
    if (/^\d+; \d+ \d+ (?:EXTENSION - |(?:COMMENT|ACL|SECURITY LABEL) - EXTENSION )(?:uuid-ossp|pgcrypto|plpgsql)(?: |$)/.test(line)) return false;
    if (!managedProject) return true;
    // Preserve custom objects in extensions; only its managed schema metadata is skipped.
    if (/^\d+; \d+ \d+ (?:COMMENT|ACL|SECURITY LABEL) - SCHEMA extensions /.test(line)) return false;
    // Supabase creates its own Auth/Storage definitions, ACLs and migration state.
    if (/^\d+; \d+ \d+ [A-Z][A-Z ]* (?:auth|storage) /.test(line)) {
      return /^\d+; \d+ \d+ TABLE DATA (?:auth (?:users|identities)|storage (?:buckets|objects)) /.test(line);
    }
    return !/^\d+; \d+ \d+ (?:SCHEMA - |(?:COMMENT|ACL|SECURITY LABEL) - SCHEMA )(?:auth|storage) /.test(line);
  });
  if (!managedProject) return lines.join('\n');
  // Managed FKs already exist. A schema+data archive normally installs FKs after data,
  // so its original data order need not be safe for a pre-created Supabase project.
  const order=['auth users','auth identities','storage buckets','storage objects'];
  const dataKey=line=>line.match(/^\d+; \d+ \d+ TABLE DATA ((?:auth|storage) \S+) /)?.[1];
  const managedData=lines.filter(line=>order.includes(dataKey(line)))
    .sort((a,b)=>order.indexOf(dataKey(a))-order.indexOf(dataKey(b)));
  const rest=lines.filter(line=>!order.includes(dataKey(line)));
  const firstData=rest.findIndex(line=>/^\d+; \d+ \d+ TABLE DATA /.test(line));
  rest.splice(firstData<0?rest.length:firstData,0,...managedData);
  return rest.join('\n');
}

// Offline output only. Row filters are SQL from the owner's trusted backup catalog;
// review this private script before executing it on a fresh, closed target.
export function publicationRestoreSql(rows,{rehearsal=false}={}) {
  const identifier=value=>{
    if(typeof value!=='string'||!value||value.includes('\0')) throw new Error('INVALID_PUBLICATION_CATALOG');
    return '"'+value.replaceAll('"','""')+'"';
  };
  if(!Array.isArray(rows)) throw new Error('INVALID_PUBLICATION_CATALOG');
  const literal=value=>"E'"+value.replaceAll('\\','\\\\').replaceAll("'","''")+"'";
  const statements=['BEGIN;'];
  const publications=new Set();
  for(const row of rows) {
    const publication=identifier(row.pubname),table=identifier(row.schemaname)+'.'+identifier(row.tablename);
    if(row.attnames!==null&&(!Array.isArray(row.attnames)||!row.attnames.length)) throw new Error('INVALID_PUBLICATION_CATALOG');
    if(row.rowfilter!==null&&(typeof row.rowfilter!=='string'||!row.rowfilter.trim()||row.rowfilter.includes('\0'))) throw new Error('INVALID_PUBLICATION_CATALOG');
    if(rehearsal&&!publications.has(row.pubname)) {
      const block=`BEGIN IF NOT EXISTS (SELECT FROM pg_publication WHERE pubname = ${literal(row.pubname)}) THEN EXECUTE ${literal(`CREATE PUBLICATION ${publication}`)}; END IF; END;`;
      statements.push(`DO LANGUAGE plpgsql ${literal(block)};`);
      publications.add(row.pubname);
    }
    const columns=row.attnames===null?'':` (${row.attnames.map(identifier).join(', ')})`;
    const filter=row.rowfilter===null?'':` WHERE (${row.rowfilter})`;
    statements.push(`ALTER PUBLICATION ${publication} ADD TABLE ONLY ${table}${columns}${filter};`);
  }
  return statements.concat('COMMIT;','').join('\n');
}

// Only allow structural diagnostics into public test logs. COPY/SQL context can contain data.
export function restoreDiagnostic(stderr,env={}) {
  let safe=String(stderr).split('\n').filter(line=>
    /^(?:pg_restore: (?:error:|warning:)|\s*(?:ERROR|DETAIL):)/.test(line) &&
    !/\b(?:COPY|INSERT|UPDATE|DELETE|Key \(|Failing row)/i.test(line)
  ).join('\n');
  for (const value of [env.PGPASSWORD,env.PGUSER,env.PGDATABASE,env.PGHOST].filter(Boolean)) safe=safe.replaceAll(value,'[redacted]');
  return safe.replace(/postgres(?:ql)?:\/\/\S+/gi,'[redacted-url]').replace(/"[^"]*"|'[^']*'/g,'[identifier]').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').slice(0,1200) || 'no safe diagnostic';
}
export function pgEnvironment(targetUrl) {
  const u = new URL(targetUrl);
  if (!['postgres:','postgresql:'].includes(u.protocol) || !u.hostname || !u.username || u.pathname.length < 2 || [...u.searchParams.keys()].some(k => !['sslmode'].includes(k))) throw new Error('INVALID_TARGET_URL');
  return { PATH: process.env.PATH, HOME: process.env.HOME, PGHOST: u.hostname, PGPORT: u.port || '5432',
    PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
    PGSSLMODE: u.searchParams.get('sslmode') || 'prefer', PGCONNECT_TIMEOUT: '8' };
}
export async function dump(command, args, output, env, clientContainer) {
  if (clientContainer) {
    if (!/^trip-record-pgtest-\d+-[1-3]$/.test(clientContainer) || env.PGHOST !== '127.0.0.1' || !/^5566[1-3]$/.test(env.PGPORT) || process.env.DB_TEST_DISPOSABLE !== '1') throw new Error('DISPOSABLE_CLIENT_REQUIRED');
    args = ['exec',...['PGUSER','PGPASSWORD','PGDATABASE','PGSSLMODE'].flatMap(k=>['-e',k]),clientContainer,command,'--host=127.0.0.1','--port=5432',...args];
    command='docker';
  }
  const fd = await open(output,'wx',0o600);
  try {
    await new Promise((accept,reject) => {
      const child = spawn(command,args,{ env, stdio: ['ignore',fd.fd,'ignore'] });
      child.once('error',()=>reject(new Error('BACKUP_CLIENT_UNAVAILABLE')));
      child.once('close',code=>code===0 ? accept() : reject(new Error('BACKUP_CLIENT_FAILED')));
    });
  } catch (error) { await unlink(output); throw error; }
  finally { await fd.close(); }
}
export async function backup(db,targetUrl,output,{clientContainer}={}) {
  const env = pgEnvironment(targetUrl);
  const schemas = (await db.query("select nspname from pg_namespace where nspname in ('public','auth','storage') or (left(nspname,4)='app_' or left(nspname,3)='ai_') or oid in (select extnamespace from pg_extension where extname<>'plpgsql') order by 1")).rows.map(r=>r.nspname);
  // Save ACL/catalog and role memberships privately; pg_dump retains ownership and grants.
  const notes = {};
  for (const [name,sql] of Object.entries(inventoryQueries)) notes[name]=(await db.query(sql)).rows;
  notes.memberships=(await db.query('select pg_get_userbyid(roleid) role,pg_get_userbyid(member) member,admin_option from pg_auth_members order by 1,2')).rows;
  notes.defaultAcl=(await db.query('select pg_get_userbyid(defaclrole) role,defaclnamespace::regnamespace::text schema,defaclobjtype,defaclacl::text from pg_default_acl')).rows;
  const noteFile=await open(`${output}.catalog.json`,'wx',0o600);
  try { await noteFile.writeFile(JSON.stringify(notes,null,2)+'\n'); } finally { await noteFile.close(); }
  await dump('pg_dumpall',['--roles-only','--no-role-passwords','--no-password'],`${output}.roles.sql`,env,clientContainer);
  await dump('pg_dump',['--format=custom','--no-password',...schemas.flatMap(s=>['--schema',s])],output,env,clientContainer);
}
export async function main(args=process.argv.slice(2)) {
  if(args[0]==='restore-publications') {
    const [mode,input,output,...extra]=args.slice(1);
    if(!['pg17','supabase'].includes(mode)||!input||!output||extra.length) throw new Error('RESTORE_PUBLICATIONS_INPUT_REQUIRED');
    const catalog=JSON.parse(await readFile(input,'utf8'));
    const sql=publicationRestoreSql(catalog.publication,{rehearsal:mode==='pg17'});
    const fd=await open(output,'wx',0o600);
    try { await fd.writeFile(sql); } finally { await fd.close(); }
    return;
  }
  if (args[0]==='restore-list') {
    const [mode,input,output,...extra]=args.slice(1);
    if (!['pg17','supabase'].includes(mode)||!input||!output||extra.length) throw new Error('RESTORE_LIST_INPUT_REQUIRED');
    const toc=await readFile(input,'utf8');
    const fd=await open(output,'wx',0o600);
    try { await fd.writeFile(restoreList(toc,{existingSchemas:mode==='supabase'?['public','auth','storage','extensions']:['public','extensions'],managedProject:mode==='supabase'})); }
    finally { await fd.close(); }
    return;
  }
  const opts={};
  for(let i=0;i<args.length;i+=2) {
    if(!['--target-url','--output','--confirm'].includes(args[i])||!args[i+1]) throw new Error('INVALID_ARGUMENTS');
    opts[args[i].slice(2)]=args[i+1];
  }
  if(!opts['target-url']||!opts.output||opts.confirm!=='TRAVEL RECORD BACKUP') throw new Error('EXPLICIT_BACKUP_INPUT_REQUIRED');
  pgEnvironment(opts['target-url']);
  const db=new Client({connectionString:opts['target-url'],connectionTimeoutMillis:8000}); db.on('error',()=>{});
  try { await db.connect(); await backup(db,opts['target-url'],resolve(opts.output)); console.log('BACKUP_COMPLETE'); }
  finally { await db.end(); }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) main().catch(()=>{ console.error('BACKUP_FAILED (private output may be incomplete; keep service closed)');process.exitCode=1; });
