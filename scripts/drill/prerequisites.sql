\set ON_ERROR_STOP on
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','supabase_admin','supabase_auth_admin','dashboard_user'] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN',r);
    END IF;
  END LOOP;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE SCHEMA storage;
CREATE SCHEMA graphql_public;
CREATE SCHEMA realtime;
CREATE TABLE auth.users (
 id uuid PRIMARY KEY, email text, instance_id uuid, aud text, role text,
 raw_app_meta_data jsonb, raw_user_meta_data jsonb,
 created_at timestamptz, updated_at timestamptz, email_confirmed_at timestamptz
);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{}'::jsonb $$;
DO $$
DECLARE e text;
BEGIN
 FOREACH e IN ARRAY ARRAY['pgcrypto','uuid-ossp'] LOOP
  IF EXISTS (SELECT FROM pg_available_extensions WHERE name=e) THEN
   EXECUTE format('CREATE EXTENSION %I WITH SCHEMA extensions',e);
  END IF;
 END LOOP;
END $$;
