import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hashFile } from './objects.mjs';
import { entry, refuse, assertPrivate } from './common.mjs';
export const TABLES='group_members groups trip_accommodations trip_bucket_list trip_expenses trip_itinerary trip_journals trip_member_ticket_status trip_members trip_memos trip_photos trips wish_places'.split(' ');
export const BASELINE={trips:6,trip_members:5,groups:3,trip_itinerary:118,trip_expenses:100,trip_photos:543};
export function copyValue(text) {
  if (text === '\\N') return null;
  return text.replace(/\\([0-7]{1,3}|x[0-9a-fA-F]{1,2}|.)/gs,(_,escape)=> {
    if (/^[0-7]/.test(escape)) return String.fromCharCode(parseInt(escape,8));
    if (/^x[0-9a-fA-F]+$/.test(escape)) return String.fromCharCode(parseInt(escape.slice(1),16));
    return ({b:'\b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v'})[escape] ?? escape;
  });
}
/** Streaming COPY parser. Selected fields only; no SQL execution or disk plaintext. */
export async function parseCopy(lines, onRow, {requireTables=[],requireColumns={}}={}) {
  let active=null; const counts={}; const ddl=new Set();
  for await (const raw of lines) {
    const line=raw.replace(/\r$/,'');
    if (active) {
      if (line === '\\.') {active=null; continue;}
      const values=line.split('\t');
      if (values.length !== active.columns.length) refuse('Invalid COPY field count');
      counts[active.table]++;
      await onRow(active.table,Object.fromEntries(active.columns.map((column,i)=>[column,copyValue(values[i])])));
      continue;
    }
    let m=/^CREATE (?:UNLOGGED )?TABLE (?:ONLY )?public\."?([a-z_0-9]+)"?\s/.exec(line);
    if (m) ddl.add(m[1]);
    m=/^COPY public\."?([a-z_0-9]+)"? \((.*)\) FROM stdin;$/.exec(line);
    if (m) {
      active={table:m[1],columns:m[2].split(', ').map(c=>c.replace(/^"|"$/g,''))};
      if ((requireColumns[active.table]??[]).some(c=>!active.columns.includes(c))) refuse('Expected COPY columns missing');
      if (Object.hasOwn(counts,active.table)) refuse('Duplicate COPY section');
      counts[active.table]=0;
    }
  }
  if (active) refuse('Unterminated COPY data');
  if (requireTables.some(t=>!Object.hasOwn(counts,t))) refuse('Expected COPY table missing');
  return {counts,ddl};
}
export async function checkDumpChecksum(dir) {
  await assertPrivate(dir,{directory:true,missing:'ARCHIVE_DIR_MISSING'});
  await assertPrivate(join(dir,'SHA256SUMS'),{missing:'MANIFEST_MISSING'});
  let s;
  try {s=await assertPrivate(join(dir,'public.dump.gpg'),{missing:'MANIFEST_MISSING'});}
  catch(e) {if(e.category==='MANIFEST_MISSING') e.safeCode='DUMP_MISSING';throw e;}
  if (!s.isFile() || s.isSymbolicLink()) refuse('Dump must be a regular file');
  const sums=await readFile(join(dir,'SHA256SUMS'),'utf8');
  const line=sums.trim().split('\n').find(l=>/^[a-f0-9]{64} [ *]public\.dump\.gpg$/.test(l));
  if (!line || line.slice(0,64) !== await hashFile(join(dir,'public.dump.gpg'))) refuse('Dump checksum mismatch');
}
export async function main() {
  const [action,dir]=process.argv.slice(2);
  if (action === 'checksum') {await checkDumpChecksum(dir); console.log('PASS | checksum'); return;}
  if (action==='schema-mode') {
    let creates=false;
    for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) if (/^CREATE SCHEMA (?:IF NOT EXISTS )?"?public"?;$/i.test(line)) creates=true;
    console.log(creates?1:0); return;
  }
  if (action !== 'summary') refuse('Unknown dump inspection action');
  const {counts,ddl}=await parseCopy(createInterface({input:process.stdin,crlfDelay:Infinity}),()=>{}, {requireTables:TABLES});
  if (TABLES.some(t=>!ddl.has(t))) refuse('Expected table DDL missing');
  const baseline_matches=Object.entries(BASELINE).every(([t,n])=>counts[t]===n);
  console.log(JSON.stringify({tables:TABLES.length,counts:Object.fromEntries(TABLES.map(t=>[t,counts[t]])),baseline_matches}));
  if (!baseline_matches) process.exitCode=2;
}
entry(import.meta,main);
