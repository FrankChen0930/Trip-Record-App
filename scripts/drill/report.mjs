import { TABLES, BASELINE } from '../backup/dump-inspect.mjs';
export { TABLES, BASELINE };
const identifier = /^[a-z_][a-z0-9_.]{0,127}$/;
const catalogIdentifier = v => typeof v === 'string' && /^[a-z_][a-z0-9_]{0,62}$/.test(v) && !['constructor','prototype','__proto__'].includes(v);
const unsafe = /@|:\/\/|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i;
const typePattern = /^(?:[a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*(?:\(\d+(?:,\d+)?\))?(?: (?:precision|varying|with time zone|without time zone))?(?:\(\d+(?:,\d+)?\))?(?:\[\])*$/;
export function schemaString(value, kind) {
  if (typeof value !== 'string' || value.length > 2048 || unsafe.test(value)) return 'redacted';
  if (kind === 'type') return value.length <= 128 && typePattern.test(value) ? value : 'redacted';
  if (kind === 'default') return /^(?:now\(\)|gen_random_uuid\(\)|uuid_generate_v4\(\)|true|false|[+-]?\d+(?:\.\d+)?|'[A-Za-z0-9_ -]{0,32}'(?:::(?:text|character varying))?)$/.test(value) ? value : 'redacted';
  // Definitions have a catalog-specific grammar, bounded identifiers and short literals.
  let literalsSafe=true;
  const bare = value.replace(/'(?:[^']|'')*'/g, literal => {
    if (!/^'[A-Za-z0-9_ -]{0,32}'$/.test(literal)) literalsSafe=false;
    return "''";
  });
  const sqlWords=new Set('CREATE UNIQUE INDEX ON ONLY USING PRIMARY FOREIGN KEY REFERENCES MATCH FULL SIMPLE PARTIAL UPDATE DELETE NO ACTION CASCADE RESTRICT SET NULL DEFAULT CHECK EXCLUDE WHERE IS NOT DISTINCT FROM AND OR TRUE FALSE IN ANY ALL ARRAY WITH WITHOUT TIME ZONE'.split(' '));
  // Long runs of ordinary words are prose, not a catalog expression. Strip the
  // index header first, since its object identifiers are not SQL keywords.
  const expression=bare.replace(/^CREATE (?:UNIQUE )?INDEX [a-z_][a-z0-9_]* ON (?:ONLY )?[a-z_][a-z0-9_.]* USING [a-z_][a-z0-9_]* /,'');
  const prose=[...expression.matchAll(/[A-Za-z_][A-Za-z0-9_]*(?: +[A-Za-z_][A-Za-z0-9_]*){3,}/g)]
    .some(m=>m[0].split(/ +/).filter(word=>!sqlWords.has(word.toUpperCase())).length>1);
  if (!literalsSafe || prose || !/^(?:PRIMARY KEY|FOREIGN KEY|UNIQUE|CHECK|EXCLUDE|CREATE (?:UNIQUE )?INDEX)\b/.test(value) ||
      !/^[A-Za-z0-9_ .(),[\]:=<>!+*%|&~'"-]+$/.test(bare) ||
      /'(?!')/.test(bare.replaceAll("''", '')) || /[A-Za-z_][A-Za-z0-9_]{63,}/.test(bare)) return 'redacted';
  return value;
}
export function sanitizeCatalog(catalog) {
  if (!Array.isArray(catalog)) return [];
  return catalog.filter(t => t && catalogIdentifier(t.name)).map(t => ({
    name:t.name,
    columns:(Array.isArray(t.columns) ? t.columns : []).filter(c => c && catalogIdentifier(c.name)).map(c => ({
      name:c.name, format_type:schemaString(c.format_type,'type'), not_null:c.not_null === true,
      has_default:c.has_default === true, ...(c.has_default ? {default_expression:schemaString(c.default_expression,'default')} : {}),
    })),
    constraints:(Array.isArray(t.constraints) ? t.constraints : []).filter(c => c && typeof c === 'object').map(c => ({name:sanitize(c.name),definition:schemaString(c.definition,'definition')})),
    indexes:(Array.isArray(t.indexes) ? t.indexes : []).filter(i => i && typeof i === 'object').map(i => ({name:sanitize(i.name),definition:schemaString(i.definition,'definition')})),
    column_privileges:sanitize(t.column_privileges ?? []),
  }));
}
/** Free text remains forbidden outside the explicitly validated schema catalog. */
export function sanitize(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return identifier.test(value) ? value : undefined;
  if (Array.isArray(value)) return value.map(sanitize).filter(v => v !== undefined);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
    .filter(([k]) => identifier.test(k) && !['__proto__','constructor','prototype'].includes(k))
    .map(([k,v]) => [k,k === 'schema_catalog' ? sanitizeCatalog(v) : sanitize(v)]).filter(([,v]) => v !== undefined));
  return undefined;
}
export function errorClassifier() {
  let tail = '', object = {type:'unknown',schema:'unknown',name:'unknown'};
  const groups = new Map(), contexts = new Map(); let error_count = 0, diagnostic_lines = 0;
  function line(text) {
    diagnostic_lines++;
    const toc = /from TOC entry \d+; \d+ \d+ (TABLE DATA|SEQUENCE SET|FK CONSTRAINT|TABLE|SCHEMA|FUNCTION|PROCEDURE|ACL|DEFAULT ACL|INDEX|CONSTRAINT|TRIGGER|POLICY|SEQUENCE|EXTENSION) (\S+)/.exec(text);
    if (toc) object = {type:toc[1].toLowerCase().replaceAll(' ','_'),schema:contexts.get(toc[2]) ?? 'unknown',name:identifier.test(toc[2]) ? toc[2] : 'unknown'};
    const context = /pg_restore: (?:creating|processing data for) [A-Z ]+ "([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)"$/.exec(text);
    if (context) {contexts.set(context[2],context[1]);object = {...object,schema:context[1],name:context[2]};}
    if (!/^pg_restore: (?:error:|fatal:)/.test(text)) return;
    error_count++;
    const error_class = /must be owner|role .* does not exist|ALTER .* OWNER/.test(text) ? 'owner'
      : /permission denied|GRANT|REVOKE|ACL/.test(text) ? 'acl'
      : /extension .* (?:not available|does not exist)|could not open extension/.test(text) ? 'extension_missing'
      : /violates foreign key|violates check|violates unique|duplicate key/.test(text) ? 'constraint'
      : /COPY failed|invalid input|extra data|missing data/.test(text) ? 'data'
      : /already exists/.test(text) ? 'duplicate_object'
      : /does not exist|not found/.test(text) ? 'dependency'
      : 'other';
    const key = JSON.stringify([error_class,object]);
    const old = groups.get(key);
    groups.set(key, {...object,error_class,count:(old?.count ?? 0)+1});
  }
  return {
    feed(chunk) {
      tail += chunk.toString();
      let i;
      while ((i=tail.indexOf('\n'))>=0) {line(tail.slice(0,i));tail=tail.slice(i+1);}
      // Bound a malicious diagnostic line without ever storing it on disk.
      if (tail.length>65536) {line(tail.slice(0,65536));tail='';}
    },
    finish() {if(tail) {line(tail);tail='';} return sanitize({error_count,diagnostic_lines,groups:[...groups.values()]});},
  };
}
export function buildReport(mode, metrics, errors, transport, baseline = BASELINE, source) {
  const counts = Object.fromEntries((metrics.tables ?? []).map(t=>[t.name,t.rows]));
  const tables_match = TABLES.length===Object.keys(counts).length && TABLES.every(t=>Object.hasOwn(counts,t));
  const counts_match = Object.entries(baseline).every(([t,n])=>counts[t]===n);
  const fks_clean = (metrics.foreign_keys ?? []).every(f=>f.validated && f.orphan_rows===0);
  const sequences_valid = (metrics.sequences ?? []).every(s=>s.owned && s.position_ok);
  const rls_disabled = (metrics.tables ?? []).every(t=>!t.rls_enabled && !t.rls_forced);
  const transport_ok = transport.decrypt===0 && transport.restore===0;
  const structure_ok = tables_match && fks_clean && sequences_valid && rls_disabled && metrics.primary_keys===13 && metrics.invalid_indexes===0 && metrics.unvalidated_constraints===0;
  const schema_signature = m => JSON.stringify(sanitize({
    tables:(m.tables ?? []).map(({rows:_rows,grants:_grants,...t})=>{void _rows;void _grants;return t;}),
    primary_keys:m.primary_keys,unique_constraints:m.unique_constraints,check_constraints:m.check_constraints,
    indexes:m.indexes,triggers:m.triggers,routines:m.routines,policies:m.policies,
    foreign_keys:[...(m.foreign_keys ?? [])].sort((a,b)=>(a.table+'.'+a.name).localeCompare(b.table+'.'+b.name)),
    sequences:[...(m.sequences ?? [])].map(({position_ok:_position,...s})=>{void _position;return s;}).sort((a,b)=>a.name.localeCompare(b.name)),
  }));
  const schema_matches_source = source ? schema_signature(metrics)===schema_signature(source) : undefined;
  const verdicts = {
    data_restore: transport.decrypt===0 && transport.restore<=1 && transport.pipes_ok!==false && counts_match && tables_match && fks_clean && !errors.groups.some(e=>['data','constraint','other'].includes(e.error_class)) ? 'pass' : 'fail',
    schema_objects: structure_ok && errors.error_count===0 && transport_ok && schema_matches_source!==false ? 'pass' : 'fail',
    permissions_acl: mode==='faithful' ? (transport_ok && errors.error_count===0 ? 'pass' : 'fail') : 'not_verified',
    external_dependencies: metrics.unavailable_prerequisite_extensions || errors.groups.some(e=>['extension_missing','dependency'].includes(e.error_class)) ? 'fail' : 'not_verified',
    app_usability:'not_verified',
  };
  return sanitize({mode,counts,metrics,errors,transport,tables_match,counts_match,fks_clean,sequences_valid,rls_disabled,schema_matches_source,
    acl_restored:mode==='faithful' && transport_ok && errors.error_count===0,
    schema_reference:source?'synthetic_source':'structural_checks_only',
    extension_reference_inventory_complete:false,
    referenced_missing_extensions:errors.groups.filter(e=>e.error_class==='extension_missing'),verdicts});
}
export function markdown(report) {
  // Render only the already sanitized report. Fixed labels are presentation, not input.
  return '# Docker restore drill\n\nAPP_USABILITY = NOT VERIFIED (no Auth/PostgREST/Storage).\n\n```json\n'+JSON.stringify(sanitize(report),null,2)+'\n```\n';
}
