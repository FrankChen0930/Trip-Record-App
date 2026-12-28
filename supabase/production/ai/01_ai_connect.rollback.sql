-- Disable AI flags and back up ai_connect first. Invalidates all connections and pending proposals.
-- Keep business rows, confirmation receipts and import ledger.
begin;
drop function if exists public.ai_connect_proposal(text,uuid,uuid,uuid,text,jsonb,jsonb);
drop function if exists public.ai_connect_connections();
drop function if exists public.ai_connect_authorize(uuid,uuid[],text[],text,text,text,text);
drop function if exists public.ai_connect_revoke(uuid);
drop function if exists public.ai_connect_assert_proposal(uuid,uuid);
drop schema if exists ai_connect cascade;
do $$ begin if exists(select 1 from pg_roles where rolname='ai_connect_proposal_reader') then
revoke execute on function app_import.uid() from ai_connect_proposal_reader;
revoke usage on schema app_import from ai_connect_proposal_reader;
drop owned by ai_connect_proposal_reader;drop role ai_connect_proposal_reader;end if;end $$;
-- Broker LOGIN is managed by the owner. Remove its membership before dropping the role.
commit;
