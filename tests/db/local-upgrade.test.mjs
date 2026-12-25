import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { applyUpgrade, isStrictPrefix, transactionBody, upgradeState, upgradeTransaction } from '../../scripts/local/local-upgrade.mjs';
import { layerPlan } from '../../scripts/local/common.mjs';

const entry = (path, source) => ({ path, sha256: createHash('sha256').update(source).digest('hex'), transaction: false });
const old = [entry('supabase/phase3/synthetic_old.sql', 'select 1;')];
const sources = [
  "-- A migration with its own transaction\nbegin; create table appended_a(id int primary key); insert into appended_a values(1); commit;",
  "create table appended_b(id int primary key); insert into appended_b values(2);",
];
const target = [...old, ...sources.map((source, i) => entry(`supabase/phase4/2026122600000${i}_synthetic.sql`, source))];
const read = file => sources[target.findIndex(f => f.path === file.path) - old.length];
const report = () => {};

async function database() {
  const db = new PGlite();
  await db.exec("create schema app_local; create table app_local.installation(key text primary key,value text not null); create table existing_data(id int primary key,value text); insert into existing_data values(1,'persisted');");
  await db.query("insert into app_local.installation values('plan',$1),('seed','complete')", [JSON.stringify(old)]);
  return db;
}
const installation = async db => Object.fromEntries((await db.query('select * from app_local.installation')).rows.map(row => [row.key, row.value]));
async function execute(db, sql) {
  try { await db.exec(sql); }
  catch (error) { await db.exec('rollback'); throw error; }
}

test('upgrade refuses equal, reordered, removed, replaced or empty original plans', () => {
  assert.equal(isStrictPrefix(old, target), true);
  for (const previous of [target, [], [...target].reverse(), [...old, { ...target[1], sha256: 'changed' }], [...target, target[0]]]) {
    assert.equal(isStrictPrefix(previous, target), false);
    assert.throws(() => upgradeState(previous, previous, target), /LOCAL_UPGRADE_NOT_PREFIX/);
  }
  assert.throws(() => upgradeState(old, target, target), /LOCAL_UPGRADE_RECEIPT_MISMATCH/);
  assert.throws(() => upgradeState(old, target, target, { from: old, target: old }), /LOCAL_UPGRADE_RECEIPT_MISMATCH/);
});

test('each appended file commits with its progress, preserving existing data and seed marker', async () => {
  const db = await database();
  try {
    let ready = old, count = 0;
    await applyUpgrade({ ready, stored: old, target, read, report,
      execute: async text => {
        await execute(db, text); count++;
        assert.deepEqual(JSON.parse((await installation(db)).plan), target.slice(0, old.length + count));
        assert.deepEqual(ready, old, 'ready is published only after all commits');
      }, publish: files => { ready = files; },
    });
    assert.equal(count, 2); assert.deepEqual(ready, target);
    assert.equal((await installation(db)).seed, 'complete');
    assert.deepEqual((await db.query('select * from existing_data')).rows, [{ id: 1, value: 'persisted' }]);
    assert.deepEqual((await db.query('select * from appended_a')).rows, [{ id: 1 }]);
    assert.deepEqual((await db.query('select * from appended_b')).rows, [{ id: 2 }]);
  } finally { await db.close(); }
});

test('failure rolls back the entire failing file; resume skips committed files', async () => {
  const db = await database();
  try {
    let count = 0;
    await assert.rejects(applyUpgrade({ ready: old, stored: old, target, read, report,
      execute: text => execute(db, ++count === 2 ? text.replace('insert into appended_b values(2);', "insert into appended_b values(2); select 1/0;") : text),
      publish: () => assert.fail('failed upgrade cannot publish ready'),
    }), /division by zero/);
    const stored = await installation(db);
    assert.deepEqual(JSON.parse(stored.plan), target.slice(0, 2));
    assert.equal((await db.query("select to_regclass('appended_b') as name")).rows[0].name, null);
    const executed = [];
    await applyUpgrade({ ready: old, stored: JSON.parse(stored.plan), target, receipt: JSON.parse(stored.upgrade), read, report,
      execute: text => { executed.push(text); return execute(db, text); }, publish: () => {},
    });
    assert.equal(executed.length, 1); assert.ok(!executed[0].includes('create table appended_a'));
    assert.deepEqual(JSON.parse((await installation(db)).plan), target);
  } finally { await db.close(); }
});

test('crash after last commit recovers ready without replay; ordinary equal-plan upgrade refuses', async () => {
  const db = await database();
  try {
    await assert.rejects(applyUpgrade({ ready: old, stored: old, target, read, report,
      execute: text => execute(db, text), publish: () => { throw new Error('SYNTHETIC_READY_WRITE_FAILURE'); },
    }), /SYNTHETIC_READY_WRITE_FAILURE/);
    const stored = await installation(db);
    let published;
    await applyUpgrade({ ready: old, stored: JSON.parse(stored.plan), target, receipt: JSON.parse(stored.upgrade), read, report,
      execute: () => assert.fail('completed files must not replay'), publish: files => { published = files; },
    });
    assert.deepEqual(published, target);
    await assert.rejects(applyUpgrade({ ready: target, stored: target, target, read, report, execute: () => {}, publish: () => {} }), /LOCAL_UPGRADE_NOT_PREFIX/);
  } finally { await db.close(); }
});

test('database CAS rejects a competing stale executor without executing its migration', async () => {
  const db = await database();
  try {
    const receipt = { from: old, target };
    const text = upgradeTransaction(sources[0], old, target.slice(0, 2), receipt);
    await execute(db, text);
    await assert.rejects(execute(db, text.replace('create table appended_a', 'create table competing_write')), /LOCAL_UPGRADE_CONCURRENT_CHANGE/);
    assert.equal((await db.query("select to_regclass('competing_write') as name")).rows[0].name, null);
    assert.deepEqual(JSON.parse((await installation(db)).plan), target.slice(0, 2));
  } finally { await db.close(); }
});

test('all pending SQL is validated before the first mutation', async () => {
  for (const changed of [() => 'select 0;', file => file.path === target[2].path ? 'begin; select 1; commit; commit;' : read(file)]) {
    await assert.rejects(applyUpgrade({ ready: old, stored: old, target, read: changed, report,
      execute: () => assert.fail('invalid bytes cannot execute'), publish: () => assert.fail('invalid bytes cannot publish'),
    }), /LOCAL_UPGRADE_FILE_DRIFT/);
  }
  const unsafe = 'begin; select 1; commit; commit;';
  const unsafeTarget = [...old, entry('supabase/phase4/unsafe.sql', unsafe)];
  await assert.rejects(applyUpgrade({ ready: old, stored: old, target: unsafeTarget, read: () => unsafe, report,
    execute: () => assert.fail('invalid transaction cannot execute'), publish: () => {},
  }), /LOCAL_UPGRADE_SQL_CONTROL/);
});

test('transaction handling accepts reviewed layer files and quoted bodies; refuses SQL transaction escapes', async () => {
  for (const file of await layerPlan('c')) transactionBody(await readFile(file.path, 'utf8'));
  const body = "\ncreate function f() returns void language plpgsql as $fn$ begin perform 1; end $fn$;\nselect 'commit;', \"begin\"; /* nested /* commit; */ comment */\n";
  assert.equal(transactionBody(`-- heading\nbegin;${body}commit; -- trailing`), body.slice(0, body.indexOf(' /*')));
  for (const source of ['begin; select 1;', 'select 1; commit;', 'begin; commit; commit;', 'start transaction; select 1; commit;', 'select 1; rollback;', 'select 1; \\quit', "select 'unfinished", '/* unfinished', 'select 1']) {
    assert.throws(() => transactionBody(source), /LOCAL_UPGRADE_SQL_CONTROL/, source);
  }
});
