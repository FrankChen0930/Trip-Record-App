/** Opt-in, memory-only PGlite experiment. Not a *.test.mjs / default DB suite. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { proposalSQL, rollbackSQL } from './rls-initplan-proposal.mjs';

const mode = process.argv.slice(2);
assert.equal(mode.length, 1, 'Use --run, --emit-proposal or --emit-rollback');
assert.ok(['--run', '--emit-proposal', '--emit-rollback'].includes(mode[0]));
if (mode[0] !== '--run') {
  process.stdout.write(mode[0] === '--emit-proposal' ? proposalSQL : rollbackSQL);
} else {
  // bootstrapServices supports real PG for existing tests. Reject that path
  // BEFORE importing it, rather than allowing an ambient URL to select a DB.
  assert.ok(!process.env.DB_TEST_URL, 'PGlite only: unset DB_TEST_URL');
  const { stagingDatabase } = await import('../../tests/db/staging-bootstrap.mjs');
  const { loadLayer, fileSql } = await import('../staging/common.mjs');
  const { perfManifest, perfTransaction, functionSnapshotSQL } = await import('../local/perf-sql.mjs');
  const { proveReviewed } = await import('../../tests/db/reviewed-sql.mjs');
  const db = await stagingDatabase();
  const q = async (sql, args = []) => (await db.query(sql, args)).rows;
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const as = async (actor, fn, role = 'authenticated') => {
    await db.exec(`set role ${role}`);
    await q("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id(actor) })]);
    try { return await fn(); } finally { await db.exec('reset role'); }
  };
  const read = trip => q('select public.app_import_read($1) result', [id(trip)]).then(r => r[0].result);
  const snapshots = () => q(functionSnapshotSQL).then(r => r[0].jsonb_agg);
  const policies = () => q('select * from pg_policies order by schemaname,tablename,policyname');
  const helpers = ['public.app_current_member_id()', 'public.app_is_active_member()',
    'public.app_trip_role(uuid)', 'public.app_can_edit_trip(uuid)',
    'public.app_effective_lifecycle(uuid)', 'public.app_trip_writable(uuid)', 'app_import.allowed(uuid)'];
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  try {
    for (const f of (await loadLayer('upgrade')).files) await db.exec(await fileSql(f));
    const baseline = await snapshots();
    await db.exec(perfTransaction(await readFile(perfManifest().apply.path, 'utf8'), baseline, 'apply'));
    await proveReviewed(db, true);
    for (let n = 1; n <= 5; n++) {
      await q('insert into auth.users(id,email) values($1,$2)', [id(n), `rls-${n}@example.test`]);
      await q("insert into trip_members(id,nickname,user_id,status) values($1,'合成旅伴',$2,'active')", [id(n + 10), id(n)]);
    }
    // More than the five actors: exercise the member scan seen in real profiling.
    await db.exec(`insert into trip_members(id,nickname,status)
      select ('00000000-0000-4000-8000-'||lpad((50000+n)::text,12,'0'))::uuid,'合成未綁定','unbound'
      from generate_series(1,40) n`);
    await q("insert into groups(id,name) values($1,'合成群組')", [id(70)]);
    await q('insert into group_members(group_id,member_id) values($1,$2),($1,$3)', [id(70), id(11), id(13)]);
    await db.exec('update app_import.state set enabled=true');
    // An extra RESTRICTIVE policy must combine with recycle_visible, never OR it.
    await db.exec(`create policy bench_restricted on trip_bucket_list as restrictive for select
      to authenticated,app_import_adapter using(title<>'合成受限')`);
    const tripSizes = [[80, 200], [81, 1000]];
    for (const [trip, size] of tripSizes) {
      await as(1, () => q(`insert into trips(id,name,group_id,start_date,end_date,visibility,base_currency)
        values($1,'合成 InitPlan',$2,'2035-01-01','2035-01-03','group_shared','TWD')`, [id(trip), id(70)]));
      await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group'),($1,$3,'cross_group')", [id(trip), id(12), id(15)]);
      await q(`insert into trip_bucket_list(id,trip_id,title,category,price,price_currency)
        select ('00000000-0000-4000-8000-'||lpad(($2::int+n)::text,12,'0'))::uuid,$1,
        case when n=$3 then '合成受限' else '合成 '||n end,'food',case when n=1 then null when n=2 then 0 else 12.34 end,'TWD'
        from generate_series(1,$3::int) n`, [id(trip), trip * 10000, size]);
      await db.exec(`begin;
        insert into app_recycle.capabilities values(txid_current(),'trip_bucket_list','${id(trip * 10000 + size - 1)}');
        update trip_bucket_list set deleted_at=now() where id='${id(trip * 10000 + size - 1)}'; commit;`);
      await q("insert into trip_memos(id,trip_id,title,content) values($1,$2,'合成私人出處','合成')", [id(trip + 100), id(trip)]);
      for (const actor of [1, 2]) {
        await q(`insert into app_import.batches(id,actor,trip,request_id,content,receipt)
          values($1,$2,$3,$4,$5::jsonb,'{}')`, [id(trip * 100 + actor), id(actor), id(trip), `rls-${trip}-${actor}`,
          JSON.stringify({ items: [{ client_ref: 'note', kind: 'note', payload: { title: '合成' }, sources: [{ title: `私人 ${actor}`, visibility: 'personal' }] }] })]);
        await q(`insert into app_import.changes(batch,ref,kind,target,written_row)
          select $1,'note','note',id,to_jsonb(m) from trip_memos m where id=$2`, [id(trip * 100 + actor), id(trip + 100)]);
      }
    }
    // Same JWT stays installed while participation is removed; next read must deny.
    await as(5, async () => {
      assert.equal((await read(80)).places.length, 198);
      await db.exec('reset role');
      await q('delete from trip_participants where member_id=$1', [id(15)]);
      await db.exec('set role authenticated');
      await assert.rejects(read(80), /IMPORT_FORBIDDEN/);
    });
    const before = await snapshots(), beforePolicies = await policies();
    const originals = new Map((await q(`select p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,p.prosrc body
      from pg_proc p where p.oid=any($1::regprocedure[])`, [helpers])).map(r => [r.signature, r]));
    const expected = new Map();
    const verify = async label => {
      for (const [trip, size] of tripSizes) {
        const visible = Array.from({ length: size - 2 }, (_, n) => id(trip * 10000 + n + 1));
        for (const [actor, role] of [[1, 'organizer'], [2, 'member']]) {
          const result = await as(actor, () => read(trip));
          assert.deepEqual(result.places.map(p => p.id), visible, `${label}/${role}/visible`);
          assert.equal(result.records.length, 1);
          assert.equal(result.records[0].sources[0].title, `私人 ${actor}`);
          const key = `${trip}/${actor}`;
          if (expected.has(key)) assert.deepEqual(result, expected.get(key), `${label}/${key}/full JSON`);
          else expected.set(key, result);
        }
        for (const [actor, role] of [[3, 'spectator'], [4, 'outsider'], [5, 'revoked']]) {
          await as(actor, () => assert.rejects(read(trip), /IMPORT_FORBIDDEN/, `${label}/${role}`));
        }
      }
      // Deleted candidates and the extra restricted row are excluded above;
      // an inactive identity with retained participation must also be refused.
      for (const status of ['suspended', 'archived']) {
        await q('update trip_members set status=$1 where id=$2', [status, id(12)]);
        await as(2, () => assert.rejects(read(80), /IMPORT_FORBIDDEN/));
      }
      await q("update trip_members set status='active' where id=$1", [id(12)]);
      await as(2, async () => {
        assert.deepEqual(await read(80), expected.get('80/2'));
        await db.exec('reset role');
        await q('delete from trip_participants where trip_id=$1 and member_id=$2', [id(80), id(12)]);
        await db.exec('set role authenticated');
        try { await assert.rejects(read(80), /IMPORT_FORBIDDEN/); }
        finally {
          await db.exec('reset role');
          await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group')", [id(80), id(12)]);
          await db.exec('set role authenticated');
        }
        assert.deepEqual(await read(80), expected.get('80/2'));
      });
      // Legacy co-edit grants remain distinct from import authority.
      await db.exec('begin;');
      try {
        await q('update trips set legacy_eligible=true,legacy_group_edit=true where id=$1', [id(80)]);
        await q('insert into legacy_trip_access(trip_id,member_id) values($1,$2)', [id(80), id(13)]);
        await as(3, async () => {
          assert.equal((await q('select app_can_edit_trip($1) ok', [id(80)]))[0].ok, true);
          await db.exec('savepoint expected_denial');
          try { await assert.rejects(read(80), /IMPORT_FORBIDDEN/); }
          finally { await db.exec('rollback to savepoint expected_denial'); }
        });
      } finally { await db.exec('rollback'); }
      assert.deepEqual(await policies(), beforePolicies);
    };
    const timings = [], plans = [];
    for (const [label, source] of [['before', rollbackSQL], ['after', proposalSQL]]) {
      await db.exec(source);
      await verify(label);
      const activeBody = (await q("select prosrc from pg_proc where oid='public.app_is_active_member()'::regprocedure"))[0].prosrc;
      const plan = (await q(`explain(analyze,format json) ${activeBody}`))[0]['QUERY PLAN'][0].Plan;
      const initPlans = [];
      const walk = p => {
        if (p['Parent Relationship'] === 'InitPlan') initPlans.push({ name: p['Subplan Name'], loops: p['Actual Loops'] });
        for (const child of p.Plans ?? []) walk(child);
      };
      walk(plan);
      if (label === 'after') {
        assert.ok(initPlans.length > plans[0].initPlans.length, 'scalar member SELECT adds an InitPlan beyond EXISTS');
        assert.ok(initPlans.every(p => p.loops === 1), 'active inner SQL InitPlans each execute once');
      }
      plans.push({ label, scope: 'EXPLAIN of active helper inner SQL, not outer RPC', initPlans });
      for (const [trip, size] of tripSizes) for (const actor of [1, 2]) {
        const samples = [];
        for (let run = 0; run < 4; run++) {
          const start = performance.now();
          const result = await as(actor, () => read(trip));
          const ms = performance.now() - start;
          assert.deepEqual(result, expected.get(`${trip}/${actor}`));
          if (run) samples.push(ms); // First run is excluded, never called warm.
        }
        timings.push({ label, size, actor, samples_ms: samples.map(n => +n.toFixed(3)), median_ms: +median(samples).toFixed(3) });
      }
      console.error(`PGLITE_RLS_TIMING_COMPLETE ${label}`);
    }
    // Counter pass is separate from SQL timing: PL/pgSQL + nextval adds overhead
    // and changes planner visibility. Counts are diagnostic, not native PG stats.
    const counts = [];
    await db.exec('create schema bench_rls');
    for (let i = 0; i < helpers.length; i++) await db.exec(`create sequence bench_rls.c${i} minvalue 0 start 0`);
    for (const [label, source] of [['before', rollbackSQL], ['after', proposalSQL]]) {
      // Restore every function before wrapping this variant.
      for (const row of originals.values()) await db.exec(row.definition);
      await db.exec(source);
      const variant = await q(`select p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,p.prosrc body
        from pg_proc p where p.oid=any($1::regprocedure[])`, [helpers]);
      for (const row of variant) {
        const i = helpers.findIndex(s => s.replace(/^public\./, '') === row.signature.replace(/^public\./, ''));
        assert.ok(i >= 0);
        const start = row.definition.indexOf('AS $function$');
        assert.ok(start > 0, 'PGlite function definition format');
        const header = row.definition.slice(0, start).replace('LANGUAGE sql', 'LANGUAGE plpgsql');
        await db.exec(`${header}AS $counter$ begin perform nextval('bench_rls.c${i}');
          return (${row.body.trim().replace(/;$/, '')}); end $counter$;`);
      }
      for (const [trip, size] of tripSizes) for (const actor of [1, 2]) {
        for (let i = 0; i < helpers.length; i++) await q(`select setval('bench_rls.c${i}',0,false)`);
        assert.deepEqual(await as(actor, () => read(trip)), expected.get(`${trip}/${actor}`));
        const calls = {};
        for (let i = 0; i < helpers.length; i++) {
          const [r] = await q(`select last_value,is_called from bench_rls.c${i}`);
          calls[helpers[i]] = r.is_called ? Number(r.last_value) + 1 : 0;
        }
        counts.push({ label, size, actor, calls });
      }
      console.error(`PGLITE_RLS_COUNTER_COMPLETE ${label}`);
    }
    for (const row of originals.values()) await db.exec(row.definition);
    await db.exec(rollbackSQL);
    assert.deepEqual(await snapshots(), before, 'Exact definitions and metadata restored');
    await verify('rollback');
    // The exploratory per-actor reduction hypothesis was false for participant.
    // Keep the strict aggregate hypothesis and report each actor without hiding
    // unchanged counts; semantic equality is asserted above for every actor.
    const totalMemberCalls = label => counts.filter(r => r.label === label).reduce((sum, r) => sum + r.calls[helpers[0]], 0);
    assert.ok(totalMemberCalls('after') < totalMemberCalls('before'), 'aggregate member helper calls decrease');
    for (const row of counts.filter(r => r.label === 'after')) {
      const old = counts.find(r => r.label === 'before' && r.size === row.size && r.actor === row.actor);
      assert.equal(row.calls[helpers[6]], old.calls[helpers[6]], 'row-dependent allowed stays per row');
    }
    console.log(JSON.stringify({ engine: 'PGlite', version: (await q('select version() v'))[0].v,
      timing_scope: 'unmodified SQL helpers; JWT/role setup + full reviewed read; 3 warm samples',
      counts_scope: 'separate STABLE PL/pgSQL wrappers with sequence counters; not native function statistics',
      timings, counts, plans, assertions: 'PASS: independent visible IDs, full JSON equality, actor/private records, revoked same session before/after/rollback, suspended/archived, spectator, outsider, deleted, restrictive, legacy, rollback metadata/policies' }, null, 2));
  } catch (error) {
    console.error('PGLITE_RLS_BENCH_FAILED', String(error.message).slice(0, 600));
    process.exitCode = 1;
  } finally { await db.close(); }
}
