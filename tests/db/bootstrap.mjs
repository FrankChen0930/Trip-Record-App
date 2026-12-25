import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
import { guardTestDatabase } from '../../scripts/guard/test-database.mjs';
export const baselineName = '20261224000000_baseline_inferred.sql';
export const productionStorageName = '20261225000000_production_storage_state.sql';
export async function bootstrap(options = {}) {
  // Explicit in-memory fixture, never reads caller credentials or any dotenv file.
  guardTestDatabase({ APP_ENV: 'test', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic', SUPABASE_DB_URL: 'postgresql://postgres@127.0.0.1:54322/postgres' }, { localOnly: true });
  const names = await readdir(new URL('../../supabase/migrations/', import.meta.url));
  if (JSON.stringify(names.sort()) !== JSON.stringify([baselineName, productionStorageName])) throw new Error('Unexpected migration chain (legacy p2b must never be applied)');
  const db = await bootstrapServices(options);
  try {
    await db.exec(await readFile(new URL(`../../supabase/migrations/${baselineName}`, import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL(`../../supabase/migrations/${productionStorageName}`, import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../../supabase/seed.sql', import.meta.url), 'utf8'));
    return db;
  } catch (error) { await db.close(); throw error; }
}

/** In-memory service fixture shared by local and staging tests; no dotenv or network. */
export async function bootstrapServices(options = {}) {
  const real = Boolean(process.env.DB_TEST_URL);
  const db = real ? await (await import('./real-postgres.mjs')).realDatabase() : new PGlite({ ...options, extensions: { ...options.extensions, uuid_ossp } });
  try {
    await db.exec(`create schema extensions; create extension "uuid-ossp" with schema extensions;
      create schema auth;
      create table auth.users (id uuid primary key, instance_id uuid, aud text, role text, email text, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz, email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      ${real ? '' : 'create role anon; create role authenticated; create role service_role;'} grant usage on schema extensions to authenticated;`);
    return db;
  } catch (error) { await db.close(); throw error; }
}
