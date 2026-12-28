import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { brokerPoolConfig } from './broker-pool.ts';

const remote = 'postgresql://synthetic.invalid/postgres';
const ca = '-----BEGIN CERTIFICATE-----\nSYNTHETIC-PLACEHOLDER\n-----END CERTIFICATE-----';
const env = { AI_CONNECT_BROKER_DATABASE_CA: ca };

test('remote broker requires verify-full and a CA certificate', () => {
 assert.throws(() => brokerPoolConfig(remote, env), /BROKER_TLS_REQUIRED/);
 for (const mode of ['disable', 'require', 'verify-ca']) {
  assert.throws(() => brokerPoolConfig(`${remote}?sslmode=${mode}`, env), /BROKER_TLS_REQUIRED/);
 }
 assert.throws(() => brokerPoolConfig(`${remote}?sslmode=verify-full&sslmode=require`, env), /BROKER_TLS_REQUIRED/);
 assert.throws(() => brokerPoolConfig('https://synthetic.invalid/postgres?sslmode=verify-full', env), /BROKER_TLS_REQUIRED/);
 for (const value of [undefined, '', 'synthetic-invalid-ca']) {
  assert.throws(() => brokerPoolConfig(`${remote}?sslmode=verify-full`, { AI_CONNECT_BROKER_DATABASE_CA: value }), /BROKER_CA_REQUIRED/);
 }
});

test('remote broker removes sslmode and preserves explicit verified TLS through pg parsing', () => {
 const config = brokerPoolConfig(`${remote}?sslmode=verify-full&application_name=synthetic`, env);
 const target = new URL(config.connectionString);
 assert.equal(target.searchParams.has('sslmode'), false);
 assert.equal(target.searchParams.get('application_name'), 'synthetic');
 assert.deepEqual(config.ssl, { ca, rejectUnauthorized: true, servername: 'synthetic.invalid' });
 assert.equal(config.max, 2);
 assert.equal(config.connectionTimeoutMillis, 3000);
 assert.equal(config.statement_timeout, 8000);
 const { Client } = createRequire(import.meta.url)('pg') as {
  Client: new (config: ReturnType<typeof brokerPoolConfig>) => { connectionParameters: { ssl: unknown } };
 };
 assert.deepEqual(new Client(config).connectionParameters.ssl, config.ssl);
});

test('broker normalizes literal newline escapes in CA PEM text', () => {
 const config = brokerPoolConfig(`${remote}?sslmode=verify-full`, {
  AI_CONNECT_BROKER_DATABASE_CA: ca.replace(/\n/g, '\\n'),
 });
 assert.equal(config.ssl?.ca, ca);
});

test('loopback broker needs no CA and does not force SSL', () => {
 for (const host of ['127.0.0.1', 'localhost']) {
  for (const protocol of ['postgres', 'postgresql']) {
   const url = `${protocol}://${host}/postgres`;
   assert.deepEqual(brokerPoolConfig(url, {}), {
    connectionString: url, max: 2, connectionTimeoutMillis: 3000, statement_timeout: 8000,
   });
  }
 }
});

test('broker rejects other SSL parameters before pg can override TLS configuration', () => {
 for (const param of ['sslrootcert', 'sslcert', 'sslkey', 'sslcompat', 'ssl']) {
  for (const host of ['synthetic.invalid', 'localhost']) {
   assert.throws(() => brokerPoolConfig(`postgresql://${host}/postgres?sslmode=verify-full&${param}=synthetic`, env), /BROKER_TLS_REQUIRED/);
  }
 }
});
