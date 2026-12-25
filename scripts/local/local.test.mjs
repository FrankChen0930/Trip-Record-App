import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, lstatSync, rmSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guard, loopback, instance, configFor, options, parseStatus, layerPlan, assertSafeDirectory } from './common.mjs';
import { assertBindings } from './local-start.mjs';
import { diskSafe, GiB } from './local-preflight.mjs';
import { actors, seedSql, uuid, writeCredentials, mediaObjects } from './seed-data.mjs';
import { localAuthEnabled, localEnvInvalid } from '../../lib/env/local.mjs';
const env = { NEXT_PUBLIC_LOCAL_AUTH: '1', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55421', NODE_ENV: 'development', R2_BUCKET: 'trip-photos-local' };
test('local guard refuses deployment context and remote/credentialed URLs', () => {
  guard({});
  for (const e of [{ VERCEL_ENV: 'preview' }, { VERCEL_ENV: 'development' }, { TRIP_RECORD_EXPECTED_ENV: 'production' }]) assert.throws(() => guard(e));
  for (const url of ['https://demo.supabase.co', 'http://localhost.example.test', 'http://127.0.0.1@demo.test', 'http://user:pass@127.0.0.1', 'http://[::1]', 'file:///tmp/no']) assert.throws(() => loopback(url));
  assert.equal(loopback('http://127.0.0.1:55421').hostname, '127.0.0.1');
  assert.throws(() => options(['--layer','a'])); assert.throws(() => options(['--layer','b','--layer','c'])); assert.throws(() => options(['--port','NaN']));
});
test('config has distinct ids/ports, no migration/seed/provider, bounded optional services', () => {
  for (const layer of ['b','c']) {
    const config = configFor(layer, 3007);
    assert.match(config, new RegExp(`project_id = "trip-record-local-${layer}"`));
    assert.match(config, /site_url = "http:\/\/127.0.0.1:3007"/);
    for (const section of ['db.migrations','db.seed','studio','analytics','edge_runtime','db.pooler','local_smtp']) assert.ok(config.includes(`[${section}]\nenabled = false`));
    assert.match(config, /\[auth.email\]\nenabled = true/);
    assert.match(config, /sql_paths = \[\]/); assert.ok(!config.includes('external.google'));
  }
  assert.notEqual(instance('b').base, instance('c').base);
  assert.ok(diskSafe(60 * GiB)); assert.ok(!diskSafe(60 * GiB - 1)); assert.ok(!diskSafe(NaN));
});
test('status values stay in memory, exact instance match required', () => {
  const source = 'API_URL="http://127.0.0.1:55421"\nDB_URL="postgresql://postgres:synthetic@127.0.0.1:55422/postgres"\nANON_KEY="demo-anon"\nSERVICE_ROLE_KEY="demo-service"';
  assert.equal(parseStatus(source, 'b').ANON_KEY, 'demo-anon');
  assert.throws(() => parseStatus(source, 'c'));
  assert.throws(() => parseStatus(source.replace('127.0.0.1:55421','demo.test:55421'), 'b'));
  assert.throws(() => parseStatus(source.replace('55422','54322'), 'b'));
});
test('manifest B/C plans preserve prefix and optional realtime order; no unlock/00300', async () => {
  const b = await layerPlan('b'); const c = await layerPlan('c');
  assert.deepEqual(c.slice(0,b.length), b);
  assert.ok(b.findIndex(e => e.path.includes('00100')) < b.findIndex(e => e.path.includes('00500')));
  const optional = await layerPlan('b', true);
  assert.ok(optional.findIndex(e => e.path.includes('00600')) < optional.findIndex(e => e.path.includes('00400')));
  assert.ok(optional.findIndex(e => e.path.includes('00400')) < optional.findIndex(e => e.path.includes('00200')));
  assert.ok(c.some(e => e.path.includes('phase3')));
});
test('synthetic credential file permissions, symlink/env workdirs refused, media bytes bounded', () => {
  const directory = mkdtempSync(join(tmpdir(), 'trip-local-test-'));
  try {
    const file = writeCredentials(directory, { password: 'synthetic-unit-only' });
    assert.equal(lstatSync(file).mode & 0o777, 0o600);
    assert.equal(JSON.parse(readFileSync(file,'utf8')).password, 'synthetic-unit-only');
    rmSync(file); symlinkSync('/tmp',file); assert.throws(() => writeCredentials(directory, {})); rmSync(file);
    mkdirSync(join(directory,'nested')); writeFileSync(join(directory,'nested','.env.synthetic-unit'), '');
    assert.throws(() => assertSafeDirectory(directory));
    const media = mediaObjects(); assert.equal(media.length,6); assert.ok(media.every(m => m.bytes.length < 1024));
    assert.equal(media[0].bytes.subarray(1,4).toString(),'PNG');
  } finally { rmSync(directory, { recursive:true,force:true }); }
});
test('local auth and S3 override fail closed outside local integration', () => {
  assert.equal(localAuthEnabled(env),true);
  const endpoint = { ...env, R2_ENDPOINT_OVERRIDE: env.NEXT_PUBLIC_SUPABASE_URL+'/storage/v1/s3' };
  assert.deepEqual(localEnvInvalid(endpoint), []);
  for (const patch of [{ NODE_ENV:'production' },{ NEXT_PUBLIC_SUPABASE_URL:'https://demo.test' },{ VERCEL_ENV:'preview' }]) {
    assert.equal(localAuthEnabled({...env,...patch}),false); assert.ok(localEnvInvalid({...endpoint,...patch}).length);
  }
  for (const value of ['https://demo.test/storage/v1/s3','http://127.0.0.1:55521/storage/v1/s3','http://127.0.0.1:55421/evil']) assert.ok(localEnvInvalid({...endpoint,R2_ENDPOINT_OVERRIDE:value}).includes('R2_ENDPOINT_OVERRIDE'));
  assert.ok(localEnvInvalid({...endpoint,R2_BUCKET:'trip-photos'}).length);
});
test('actual Docker bindings must be 127.0.0.1', () => {
  assertBindings([{NetworkSettings:{Ports:{'80/tcp':[{HostIp:'127.0.0.1',HostPort:'55421'}]}}}]);
  for (const HostIp of ['0.0.0.0','::','']) assert.throws(() => assertBindings([{NetworkSettings:{Ports:{'80/tcp':[{HostIp}]}}}]));
});
test('seed generator maps only validated Auth ids and keeps legacy text expenses', () => {
  const ids = Object.fromEntries(actors.map((a,i) => [a,uuid(200+i)]));
  const b = seedSql('b', ids);
  assert.ok(!b.includes('insert into auth.users')); assert.ok(b.includes('owner.demo@example.test'));
  assert.ok(b.includes('array[\'FixtureAlpha\',\'FixtureShared\']::text[]')); assert.ok(!b.includes('platform_role'));
  assert.ok(seedSql('c',ids).includes("'one_off'")); assert.throws(() => seedSql('c',{}));
});
test('S3 test double receives synthetic bytes at local endpoint; signer keeps loopback origin', async () => {
  const { S3Client, PutObjectCommand, GetObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const requests = [];
  const client = new S3Client({ endpoint:'http://127.0.0.1:55421/storage/v1/s3',region:'local',forcePathStyle:true,
    credentials:{accessKeyId:'synthetic-access',secretAccessKey:'synthetic-secret'},
    requestHandler:{ handle:async request => { requests.push(request); return {response:{statusCode:200,headers:{},body:new Uint8Array()}}; } } });
  try {
    const media = mediaObjects()[0];
    await client.send(new PutObjectCommand({Bucket:'trip-photos-local',Key:media.key,Body:media.bytes,ContentType:media.type}));
    assert.equal(requests.length,1); assert.equal(requests[0].hostname,'127.0.0.1');
    assert.ok(requests[0].path.startsWith('/storage/v1/s3/trip-photos-local/trips/'));
    const url = new URL(await getSignedUrl(client,new GetObjectCommand({Bucket:'trip-photos-local',Key:media.key}),{expiresIn:900}));
    assert.equal(url.origin,'http://127.0.0.1:55421'); assert.equal(url.searchParams.get('X-Amz-Expires'),'900');
  } finally { client.destroy(); }
});
test('generated synthetic credential reader refuses wrong layer, symlinks and open permissions',async()=>{
 const {readCredentials}=await import('./seed-data.mjs');const {chmodSync}=await import('node:fs');
 const directory=mkdtempSync(join(tmpdir(),'trip-import-credentials-'));
 try {
  const path=writeCredentials(directory,{layer:'c',password:'synthetic-only'});
  assert.equal(readCredentials('c',directory).password,'synthetic-only');assert.throws(()=>readCredentials('b',directory),/LOCAL_CREDENTIAL_LAYER/);
  chmodSync(path,0o644);assert.throws(()=>readCredentials('c',directory),/LOCAL_CREDENTIAL_MODE/);rmSync(path);symlinkSync('/tmp',path);assert.throws(()=>readCredentials('c',directory));
 }finally{rmSync(directory,{recursive:true,force:true});}
});
