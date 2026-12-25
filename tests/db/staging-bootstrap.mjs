import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { bootstrapServices } from './bootstrap.mjs';
export async function stagingDatabase() {
  const db = await bootstrapServices({ extensions: { uuid_ossp, pgcrypto } });
  await db.exec(`create table auth.identities(user_id uuid,provider text,identity_data jsonb);
    create or replace function auth.uid() returns uuid language sql stable as $$select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid$$;
    grant usage on schema auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
    create schema storage;
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid,metadata jsonb);
    create table storage.buckets(id text primary key,name text,public boolean);
    grant usage on schema storage to anon,authenticated;
    grant all on storage.objects to anon,authenticated;`);
  return db;
}
