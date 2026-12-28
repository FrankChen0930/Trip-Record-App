export function brokerPoolConfig(url: string, env: NodeJS.ProcessEnv = process.env) {
 const target = new URL(url);
 const loopback = ['127.0.0.1', 'localhost'].includes(target.hostname);
 if (!['postgres:', 'postgresql:'].includes(target.protocol) ||
  (!loopback && (target.searchParams.get('sslmode') !== 'verify-full' ||
   target.searchParams.getAll('sslmode').some(mode => mode !== 'verify-full'))) ||
  [...target.searchParams.keys()].some(key => key.startsWith('ssl') && key !== 'sslmode')) throw new Error('BROKER_TLS_REQUIRED');
 const ca = env.AI_CONNECT_BROKER_DATABASE_CA?.replace(/\\n/g, '\n');
 if (!loopback && !ca?.includes('-----BEGIN CERTIFICATE-----')) throw new Error('BROKER_CA_REQUIRED');
 // pg lets connection-string SSL parameters override the explicit SSL object.
 target.searchParams.delete('sslmode');
 return {
  connectionString: target.toString(), max: 2, connectionTimeoutMillis: 3000, statement_timeout: 8000,
  ...(!loopback ? { ssl: { ca: ca!, rejectUnauthorized: true, servername: target.hostname } } : {}),
 };
}
