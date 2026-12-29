// Runs the same database tests on a real PostgreSQL server instead of PGlite.
// Only a disposable loopback server started by scripts/local/test-db-real.mjs is accepted:
// every test database is created fresh here and dropped on close.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
const types = { getTypeParser: (oid, format) => {
  // Match PGlite's result types so assertions compare like with like.
  if (oid === 20) return v => { const n = Number(v); return Number.isSafeInteger(n) ? n : BigInt(v); };
  if (oid === 1082) return v => new Date(v + 'T00:00:00Z');
  return pg.types.getTypeParser(oid, format);
} };
export function realUrl(env = process.env) {
  const url = new URL(env.DB_TEST_URL);
  if (url.hostname !== '127.0.0.1' || !/^556\d\d$/.test(url.port) || env.DB_TEST_DISPOSABLE !== '1') throw new Error('DB_TEST_DISPOSABLE_LOOPBACK_ONLY');
  return url;
}
export async function realDatabase() {
  const url = realUrl(), name = 'trip_test_' + randomBytes(6).toString('hex');
  const connect = async database => { const u = new URL(url); u.pathname = '/' + database; const c = new pg.Client({ connectionString: u.href, types }); await c.connect(); return c; };
  const admin = await connect('postgres');
  const roles = async () => (await admin.query('select rolname from pg_roles')).rows.map(r => r.rolname);
  const baseline = new Set(await roles());
  await admin.query(`create database ${name}`);
  const client = await connect(name);
  // The full p stack already owns these server-wide roles. Namespace only the
  // scratch fixture's roles; never drop/reuse the installed p role or edit SQL.
  const fixtureSQL = text => process.env.DB_TEST_CONTAINER === 'supabase_db_trip-record-local-p'
    ? text.replace(/\bapp_import_(writer|adapter)\b/g, (_,role) => name + '_' + role) : text;
  const shape = r => ({ rows: r.rows ?? [], affectedRows: r.rowCount ?? 0, fields: (r.fields ?? []).map(f => ({ name: f.name, dataTypeID: f.dataTypeID })) });
  // PGlite's per-call onNotice option.
  const noticed = async (options, work) => {
    if (!options?.onNotice) return work();
    client.on('notice', options.onNotice);
    try { return await work(); } finally { client.off('notice', options.onNotice); }
  };
  const peers = new Set();
  let closed = false;
  return {
    databaseName: name,
    openPeer: async () => {
      const peer = await connect(name); peers.add(peer);
      return {
        query: async (text, values) => shape(await peer.query(fixtureSQL(text), values)),
        exec: async text => peer.query(fixtureSQL(text)),
        close: async () => { peers.delete(peer); await peer.end(); },
      };
    },
    query: (text, values, options) => noticed(options, async () => shape(await client.query(fixtureSQL(text), values?.length ? values : undefined))),
    exec: (text, options) => noticed(options, async () => { const r = await client.query(fixtureSQL(text)); return (Array.isArray(r) ? r : [r]).map(shape); }),
    close: async () => { if (closed) return; closed = true; await Promise.all([...peers].map(p => p.end())); peers.clear(); await client.end(); await admin.query(`drop database if exists ${name} with (force)`);
      // Roles outlive a database: remove the ones this test's migrations created.
      const added = (await roles()).filter(r => !baseline.has(r));
      for (let round = 0; round < 3 && added.length; round++) for (const role of [...added]) try { await admin.query(`drop role "${role}"`); added.splice(added.indexOf(role), 1); } catch { /* still a member of another added role */ }
      await admin.end();
      if (added.length) throw new Error('DB_TEST_ROLE_LEFTOVER');
    },
  };
}
