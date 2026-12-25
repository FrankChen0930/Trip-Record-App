-- STAGING-ONLY, reproduces insecure legacy ACL; apply only to an isolated staging project with synthetic data; never to production
-- Supabase-managed auth/storage schemas must already exist.
-- Extension placement is a local/staging adapter, not verified production metadata.
create schema if not exists extensions;
create extension if not exists "uuid-ossp" with schema extensions;
grant usage on schema extensions to authenticated;
