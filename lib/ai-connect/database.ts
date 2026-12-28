import { createRequire } from 'node:module';
import type { OAuthDatabase, Sql } from './oauth.ts';
interface Client extends Sql { release(): void }
interface Pool { connect(): Promise<Client>; end(): Promise<void> }
export function oauthDatabase(url: string): OAuthDatabase & {close(): Promise<void>} {
 const target = new URL(url);
 if (!['postgres:','postgresql:'].includes(target.protocol) || (!['127.0.0.1','localhost'].includes(target.hostname) && target.searchParams.get('sslmode') !== 'verify-full')) throw new Error('BROKER_TLS_REQUIRED');
 const {Pool: PgPool} = createRequire(import.meta.url)('pg') as {Pool: new (config: object) => Pool};
 const pool = new PgPool({connectionString:url,max:2,connectionTimeoutMillis:3000,statement_timeout:8000});
 return {close:()=>pool.end(),async transaction(run) {
  const sql = await pool.connect();
  try {
   const row = (await sql.query(`select r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,
    pg_has_role(current_user,'ai_connect_broker','member') as broker,
    exists(select 1 from pg_auth_members m where m.member=r.oid and m.roleid<>'ai_connect_broker'::regrole) as other_roles,
    exists(select 1 from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p','v','m') and has_any_column_privilege(current_user,c.oid,'SELECT')) as app_read,
    has_table_privilege(current_user,'ai_connect.grants','insert') as can_insert
    from pg_roles r where r.rolname=current_user`)).rows[0];
   if (!row || !row.broker || row.rolsuper || row.rolbypassrls || row.rolcreaterole || row.rolcreatedb || row.other_roles || row.app_read || row.can_insert) throw new Error('BROKER_ROLE_REFUSED');
   await sql.query('begin');
   const value = await run(sql);await sql.query('commit');return value;
  } catch (e) { await sql.query('rollback');throw e; } finally {sql.release();}
 }};
}
