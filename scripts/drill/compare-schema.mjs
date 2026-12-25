import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { sanitizeCatalog } from './report.mjs';

// Header required: table_name,column_name,format_type (or data_type),is_nullable,ordinal_position.
// Standard CSV quoting (including embedded delimiters) and TSV are supported.
function records(text) {
  const delimiter=text.split('\n')[0].includes('\t')?'\t':',';
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='"') {if(quoted && text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
    else if(!quoted && (c===delimiter || c==='\n')) {row.push(cell.replace(/\r$/,''));cell='';if(c==='\n'){rows.push(row);row=[];}}
    else cell+=c;
  }
  if(quoted)throw new Error('invalid_csv');
  if(cell || row.length){row.push(cell.replace(/\r$/,''));rows.push(row);}
  const headers=rows.shift()?.map(h=>h.trim());
  if(!headers?.includes('table_name') || !headers.includes('column_name') ||
    !headers.includes('is_nullable') || !headers.includes('ordinal_position') ||
    !headers.some(h=>['format_type','data_type'].includes(h)))throw new Error('catalog_headers_required');
  return rows.filter(r=>r.some(Boolean)).map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]])));
}
export function parseCatalog(text) {
  let catalog;
  if (/^[\s]*[\[{]/.test(text)) {
    const report=JSON.parse(text);
    catalog=Array.isArray(report)?report:report.schema_catalog ?? report.metrics?.schema_catalog ?? report.modes?.[0]?.metrics?.schema_catalog;
    if(!Array.isArray(catalog))throw new Error('schema_catalog_required');
  } else {
    const grouped=new Map();
    for(const r of records(text).sort((a,b)=>Number(a.ordinal_position)-Number(b.ordinal_position))) {
      if(r.table_schema && r.table_schema!=='public')continue;
      if(!['YES','NO'].includes(r.is_nullable) || !/^[1-9]\d*$/.test(r.ordinal_position))throw new Error('invalid_column_metadata');
      const columns=grouped.get(r.table_name) ?? [];
      let type=r.format_type ?? r.data_type;
      if(type==='USER-DEFINED')type=r.udt_name;
      if(type==='ARRAY')type=(r.udt_name ?? '').replace(/^_/,'')+'[]';
      const aliases={int4:'integer',int8:'bigint',int2:'smallint',bool:'boolean',float8:'double precision',timestamptz:'timestamp with time zone',varchar:'character varying'};
      type=type?.endsWith('[]') ? (aliases[type.slice(0,-2)] ?? type.slice(0,-2))+'[]' : aliases[type] ?? type;
      if(type==='character varying' && r.character_maximum_length)type+=`(${r.character_maximum_length})`;
      if(type==='numeric' && r.numeric_precision && r.numeric_scale)type+=`(${r.numeric_precision},${r.numeric_scale})`;
      columns.push({name:r.column_name,format_type:type,not_null:r.is_nullable==='NO'});
      grouped.set(r.table_name,columns);
    }
    catalog=[...grouped].map(([name,columns])=>({name,columns}));
  }
  if(new Set(catalog.map(t=>t?.name)).size!==catalog.length || catalog.some(t=>!Array.isArray(t?.columns) ||
    new Set(t.columns.map(c=>c?.name)).size!==t.columns.length || t.columns.some(c=>typeof c?.not_null!=='boolean')))throw new Error('invalid_column_metadata');
  const safe=sanitizeCatalog(catalog);
  if(safe.length!==catalog.length || safe.some((t,i)=>t.columns.length!==catalog[i].columns?.length || t.columns.some(c=>c.format_type==='redacted')))throw new Error('unsafe_catalog');
  return safe;
}
export async function compareSchema(text) {
  const actual=parseCatalog(text),db=new PGlite({ extensions: { uuid_ossp } });
  try {
    await db.exec('CREATE SCHEMA extensions; CREATE EXTENSION "uuid-ossp" WITH SCHEMA extensions; CREATE ROLE anon; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);');
    await db.exec(await readFile(new URL('../../supabase/migrations/20261224000000_baseline_inferred.sql',import.meta.url),'utf8'));
    const {rows}=await db.query(`SELECT c.relname AS table_name,a.attname AS name,format_type(a.atttypid,a.atttypmod) AS format_type,a.attnotnull AS not_null
      FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum`);
    const baseline=new Map();for(const r of rows){const cols=baseline.get(r.table_name) ?? [];cols.push(r);baseline.set(r.table_name,cols);}
    const observed=new Map(actual.map(t=>[t.name,t.columns]));
    return [...new Set([...baseline.keys(),...observed.keys()])].sort().map(table=>{
      const expected=baseline.get(table) ?? [],found=observed.get(table) ?? [];
      const changes=[];
      for(const name of new Set([...expected,...found].map(c=>c.name))) {
        const before=expected.find(c=>c.name===name),after=found.find(c=>c.name===name);
        if(!before || !after || before.format_type!==after.format_type || before.not_null!==after.not_null)
          changes.push({name,baseline:before?{type:before.format_type,not_null:before.not_null}:null,observed:after?{type:after.format_type,not_null:after.not_null}:null});
      }
      return {table,present:observed.has(table),order_matches:JSON.stringify(expected.map(c=>c.name))===JSON.stringify(found.map(c=>c.name)),changes};
    });
  } finally {await db.close();}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if(process.argv.length!==3)throw new Error('usage_compare_schema_file_or_dash');
    let text='';
    if(process.argv[2]==='-') {
      for await (const chunk of process.stdin) {text+=chunk.toString();if(text.length>4*1024*1024)throw new Error('catalog_too_large');}
    } else text=await readFile(process.argv[2],'utf8');
    if(text.length>4*1024*1024)throw new Error('catalog_too_large');
    console.log(JSON.stringify(await compareSchema(text),null,2));
  } catch {console.error('FAIL | schema comparison input invalid or unavailable');process.exitCode=1;}
}
