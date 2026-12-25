import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { assertSafeDirectory, entry, guard, instance, layerPlan, options, root, sql, status } from './common.mjs';

const literal = value => "'" + String(value).replaceAll("'", "''") + "'";
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const isPrefix = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length > 0 && a.length <= b.length && a.every((file, i) => equal(file, b[i]));
export const isStrictPrefix = (a, b) => isPrefix(a, b) && a.length < b.length;

// Identify top-level statements without mistaking PL/pgSQL bodies, comments or
// string literals for transaction control. Only an outer BEGIN/COMMIT is removed.
export function transactionBody(source) {
  const statements = [];
  let start = 0, words = '', quoted = null, block = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source[i], next = source[i + 1];
    if (block) {
      if (c === '/' && next === '*') { block++; i++; }
      else if (c === '*' && next === '/') { block--; i++; }
      continue;
    }
    if (quoted) {
      if (source.startsWith(quoted, i)) {
        if (quoted.length === 1 && next === quoted) { i++; continue; }
        i += quoted.length - 1; quoted = null;
      } else if (quoted === "'" && c === '\\') { i++; }
      continue;
    }
    if (c === '-' && next === '-') { const end = source.indexOf('\n', i); i = end < 0 ? source.length : end; words += ' '; continue; }
    if (c === '/' && next === '*') { block++; i++; words += ' '; continue; }
    if (c === "'" || c === '"') { quoted = c; words += ' literal '; continue; }
    const dollar = c === '$' && /^(\$[a-zA-Z_][a-zA-Z_0-9]*\$|\$\$)/.exec(source.slice(i));
    if (dollar) { quoted = dollar[0]; i += quoted.length - 1; words += ' literal '; continue; }
    if (c === '\\') throw new Error('LOCAL_UPGRADE_SQL_CONTROL');
    if (c === ';') { statements.push({ start, end: i + 1, words: words.trim().toLowerCase() }); start = i + 1; words = ''; }
    else words += c;
  }
  if (quoted || block || words.trim()) throw new Error('LOCAL_UPGRADE_SQL_CONTROL');
  const outer = statements[0]?.words === 'begin' && statements.at(-1)?.words === 'commit';
  const body = outer ? statements.slice(1, -1) : statements;
  if (body.some(s => /^(begin|start\s+transaction|commit|end|rollback|abort|savepoint|release|prepare\s+transaction)\b/.test(s.words))) throw new Error('LOCAL_UPGRADE_SQL_CONTROL');
  return outer ? source.slice(statements[0].end, statements.at(-1).start) : source;
}

// The persisted receipt ties every intermediate plan to the original strict
// prefix. It also recovers a crash after the last DB commit but before ready.json.
export function upgradeState(ready, stored, target, receipt) {
  if (!isStrictPrefix(ready, target) || !isPrefix(ready, stored) || !isPrefix(stored, target)) throw new Error('LOCAL_UPGRADE_NOT_PREFIX');
  if (!equal(ready, stored) && (!receipt || !equal(receipt.from, ready) || !equal(receipt.target, target))) throw new Error('LOCAL_UPGRADE_RECEIPT_MISMATCH');
  return { from: ready, target };
}

export function upgradeTransaction(source, previous, next, receipt) {
  const before = literal(JSON.stringify(previous)), after = literal(JSON.stringify(next));
  return `begin;
    select pg_catalog.pg_advisory_xact_lock(19482612,4);
    do $local_upgrade$ begin
      if (select value from app_local.installation where key='plan' for update) is distinct from ${before} then
        raise exception 'LOCAL_UPGRADE_CONCURRENT_CHANGE';
      end if;
    end $local_upgrade$;
    ${transactionBody(source)}
    insert into app_local.installation(key,value) values('upgrade',${literal(JSON.stringify(receipt))})
      on conflict(key) do update set value=excluded.value;
    update app_local.installation set value=${after} where key='plan';
    notify pgrst, 'reload schema';
    commit;`;
}

// Injection keeps offline tests independent of CLI status, Docker and passwords.
export async function applyUpgrade({ ready, stored, target, receipt, read, execute, publish, report = console.log }) {
  const journal = upgradeState(ready, stored, target, receipt);
  // Validate every appended file before executing the first transaction.
  const pending = target.slice(stored.length).map(file => {
    const source = read(file);
    if (createHash('sha256').update(source).digest('hex') !== file.sha256) throw new Error('LOCAL_UPGRADE_FILE_DRIFT');
    transactionBody(source);
    return { file, source };
  });
  let previous = stored;
  for (const { file, source } of pending) {
    const next = [...previous, file];
    try { await execute(upgradeTransaction(source, previous, next, journal)); }
    catch (error) { report(`FAIL ${file.path.split('/').at(-1)}`); throw error; }
    previous = next;
    report(`PASS ${file.path.split('/').at(-1)}`);
  }
  await publish(target);
}

export async function upgrade(o) {
  guard();
  if (o.layer !== 'c') throw new Error('LOCAL_UPGRADE_LAYER_C_ONLY');
  const info = instance(o.layer);
  assertSafeDirectory(join(root, '.local-supabase'));
  const file = join(info.directory, 'ready.json');
  const ready = JSON.parse(readFileSync(file, 'utf8'));
  if (ready.port !== o.port) throw new Error('LOCAL_UPGRADE_PORT_DRIFT');
  const target = await layerPlan(o.layer, o['optional-realtime']);
  const s = status(o.layer);
  const installation = JSON.parse(sql(s.DB_URL, "select json_object_agg(key,value) from app_local.installation where key in ('plan','upgrade');", { readonly: true }));
  await applyUpgrade({
    ready: ready.files, stored: JSON.parse(installation.plan), target,
    receipt: installation.upgrade ? JSON.parse(installation.upgrade) : null,
    read: entry => readFileSync(join(root, entry.path), 'utf8'),
    execute: text => sql(s.DB_URL, text),
    publish: files => {
      const temporary = file + '.upgrade-tmp';
      writeFileSync(temporary, JSON.stringify({ ...ready, files }), { mode: 0o600 });
      renameSync(temporary, file);
    },
  });
  console.log('PASS LOCAL_UPGRADED');
}
entry({ url: import.meta.url, run: () => upgrade(options(undefined, ['--optional-realtime'])) });
