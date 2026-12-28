-- Production AI objects. Apply in numeric order; rollback in reverse order.
begin;
do $migration$ begin
 if to_regclass('ai_connect.production_v1') is not null then return; end if;
 if to_regnamespace('ai_connect') is not null then raise exception 'UNRECOGNIZED_AI_SCHEMA'; end if;
 execute $install$
do $$ begin
 if not exists(select 1 from pg_roles where rolname='ai_connect_broker') then
  create role ai_connect_broker nologin nosuperuser nobypassrls noinherit;
 elsif exists(select 1 from pg_roles where rolname='ai_connect_broker' and (rolsuper or rolbypassrls or rolcanlogin or rolcreaterole or rolcreatedb or rolinherit))
 or exists(select 1 from pg_auth_members where member='ai_connect_broker'::regrole) then raise exception 'UNSAFE_AI_BROKER'; end if;
end $$;
create schema ai_connect;
revoke all on schema ai_connect from public;
grant usage on schema ai_connect to authenticated,ai_connect_broker;
create table ai_connect.clients (
 id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 1 and 100),
 redirect_uris text[] not null check(cardinality(redirect_uris) between 1 and 10), enabled boolean not null default true
);
create table ai_connect.grants (
 id uuid primary key default gen_random_uuid(),client_id uuid not null references ai_connect.clients,
 user_id uuid not null,member_id uuid not null,trip_ids uuid[] not null check(cardinality(trip_ids) between 1 and 50),
 operations text[] not null check(cardinality(operations) between 1 and 9 and operations <@ array['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action']::text[]),
 resource text not null,created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '30 days',
 revoked_at timestamptz,version integer not null default 1 check(version=1),check(expires_at<=created_at+interval '30 days')
);
create table ai_connect.codes (
 hash text primary key check(hash ~ '^[a-f0-9]{64}$'),grant_id uuid not null references ai_connect.grants,
 redirect_uri text not null,challenge text not null check(challenge ~ '^[A-Za-z0-9_-]{43}$'),
 expires_at timestamptz not null default now()+interval '5 minutes',used boolean not null default false
);
create table ai_connect.tokens (
 hash text primary key check(hash ~ '^[a-f0-9]{64}$'),grant_id uuid not null references ai_connect.grants,
 kind text not null check(kind in ('access','refresh')),expires_at timestamptz not null,used boolean not null default false
);
create table ai_connect.proposals (
 id uuid primary key,grant_id uuid not null references ai_connect.grants,user_id uuid not null,
 trip_id uuid not null,operation text not null,content jsonb not null,preview jsonb not null,
 created_at timestamptz not null default now()
);
do $$ declare t text; begin
 foreach t in array array['clients','grants','codes','tokens','proposals'] loop
 execute format('alter table ai_connect.%I enable row level security',t);
 execute format('alter table ai_connect.%I force row level security',t);
 execute format('revoke all on ai_connect.%I from public,anon,authenticated,ai_connect_broker',t);
 end loop;
end $$;
grant select on ai_connect.clients to authenticated;
grant select,insert on ai_connect.grants,ai_connect.codes,ai_connect.proposals to authenticated;
grant update(revoked_at) on ai_connect.grants to authenticated;
grant select,insert on ai_connect.clients,ai_connect.tokens to ai_connect_broker;
grant select,update on ai_connect.codes to ai_connect_broker;
grant select on ai_connect.grants to ai_connect_broker;
grant update(used) on ai_connect.tokens to ai_connect_broker;
grant update(revoked_at) on ai_connect.grants to ai_connect_broker;
create policy client_read on ai_connect.clients for select to authenticated using(enabled);
create policy broker_clients on ai_connect.clients to ai_connect_broker using(true) with check(true);
create policy broker_grants on ai_connect.grants to ai_connect_broker using(true) with check(revoked_at is not null);
create policy broker_codes on ai_connect.codes to ai_connect_broker using(true) with check(true);
create policy broker_tokens on ai_connect.tokens to ai_connect_broker using(true) with check(true);
create policy grant_read on ai_connect.grants for select to authenticated using(user_id=auth.uid());
create policy grant_insert on ai_connect.grants for insert to authenticated with check(
 user_id=auth.uid() and member_id=public.app_current_member_id() and revoked_at is null and created_at=now()
 and expires_at>now() and expires_at<=now()+interval '30 days'
 and exists(select 1 from ai_connect.clients c where c.id=client_id and c.enabled)
 and not exists(select 1 from unnest(trip_ids) tid where not exists(select 1 from public.app_trip_summaries() t where t.id=tid))
);
create policy grant_revoke on ai_connect.grants for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and revoked_at is not null);
create policy code_read on ai_connect.codes for select to authenticated using(exists(select 1 from ai_connect.grants g where g.id=grant_id and g.user_id=auth.uid()));
create policy code_insert on ai_connect.codes for insert to authenticated with check(not used and expires_at>now() and expires_at<=now()+interval '5 minutes'
 and exists(select 1 from ai_connect.grants g join ai_connect.clients c on c.id=g.client_id where g.id=grant_id and g.user_id=auth.uid() and g.revoked_at is null and redirect_uri=any(c.redirect_uris)));
create policy proposal_read on ai_connect.proposals for select to authenticated using(user_id=auth.uid());
create policy proposal_insert on ai_connect.proposals for insert to authenticated with check(user_id=auth.uid()
 and exists(select 1 from ai_connect.grants g where g.id=grant_id and g.user_id=auth.uid() and g.revoked_at is null and g.expires_at>now() and trip_id=any(g.trip_ids) and operation=any(g.operations)));
create function public.ai_connect_authorize(p_client uuid,p_trips uuid[],p_operations text[],p_resource text,p_hash text,p_redirect text,p_challenge text) returns uuid
language plpgsql security invoker set search_path='' as $$ declare gid uuid; begin
 insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource)
 values(p_client,auth.uid(),public.app_current_member_id(),p_trips,p_operations,p_resource) returning id into gid;
 insert into ai_connect.codes(hash,grant_id,redirect_uri,challenge) values(p_hash,gid,p_redirect,p_challenge);
 return gid;
end $$;
create function public.ai_connect_revoke(p_grant uuid) returns boolean language plpgsql security invoker set search_path='' as $$ begin
 update ai_connect.grants set revoked_at=coalesce(revoked_at,now()) where id=p_grant and user_id=auth.uid();return found;
end $$;
create function public.ai_connect_connections() returns jsonb language sql security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'client',coalesce(c.name,'已停用的連線'),'trips',g.trip_ids,'operations',g.operations,'expiresAt',g.expires_at,'revokedAt',g.revoked_at) order by g.created_at desc),'[]'::jsonb)
 from ai_connect.grants g left join ai_connect.clients c on c.id=g.client_id where g.user_id=auth.uid()
$$;
create function public.ai_connect_proposal(p_action text,p_id uuid,p_grant uuid default null,p_trip uuid default null,p_operation text default null,p_content jsonb default null,p_preview jsonb default null) returns jsonb
language plpgsql security invoker set search_path='' as $$ declare r ai_connect.proposals;begin
 if p_action='create' then
 insert into ai_connect.proposals(id,grant_id,user_id,trip_id,operation,content,preview)
 values(p_id,p_grant,auth.uid(),p_trip,p_operation,p_content,p_preview) on conflict(id) do nothing;
 end if;
 select p.* into r from ai_connect.proposals p join ai_connect.grants g on g.id=p.grant_id join ai_connect.clients c on c.id=g.client_id
 where p.id=p_id and p.user_id=auth.uid() and g.revoked_at is null and g.expires_at>now() and c.enabled
 and p.trip_id=any(g.trip_ids) and p.operation=any(g.operations);
 if not found then raise exception 'PROPOSAL_REFUSED';end if;
 if p_action='create' and (r.grant_id<>p_grant or r.content<>p_content) then raise exception 'PROPOSAL_CONFLICT';end if;
 return to_jsonb(r)-'user_id';
end $$;
revoke all on function public.ai_connect_authorize(uuid,uuid[],text[],text,text,text,text),public.ai_connect_revoke(uuid),public.ai_connect_connections(),public.ai_connect_proposal(text,uuid,uuid,uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.ai_connect_authorize(uuid,uuid[],text[],text,text,text,text),public.ai_connect_revoke(uuid),public.ai_connect_connections(),public.ai_connect_proposal(text,uuid,uuid,uuid,text,jsonb,jsonb) to authenticated;

create role ai_connect_proposal_reader nologin nosuperuser nobypassrls noinherit;
grant ai_connect_proposal_reader to current_user with inherit true,set true;
-- Supabase postgres cannot re-grant auth schema access. Reuse the existing
-- caller-UID wrapper; it reads request claims and never accepts a caller ID.
grant usage on schema public,app_import,ai_connect to ai_connect_proposal_reader;
grant execute on function app_import.uid() to ai_connect_proposal_reader;
grant select on ai_connect.proposals,ai_connect.grants,ai_connect.clients to ai_connect_proposal_reader;
grant update(revoked_at) on ai_connect.grants to ai_connect_proposal_reader;
grant update(enabled) on ai_connect.clients to ai_connect_proposal_reader;
create policy proposal_guard on ai_connect.proposals for select to ai_connect_proposal_reader using(user_id=app_import.uid());
create policy grant_guard on ai_connect.grants for select to ai_connect_proposal_reader using(user_id=app_import.uid());
create policy grant_guard_lock on ai_connect.grants for update to ai_connect_proposal_reader using(user_id=app_import.uid()) with check(revoked_at is not null);
create policy client_guard_lock on ai_connect.clients for update to ai_connect_proposal_reader using(true) with check(not enabled);
create policy client_guard on ai_connect.clients for select to ai_connect_proposal_reader using(true);
create function public.ai_connect_assert_proposal(p_id uuid,p_trip uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p ai_connect.proposals;g ai_connect.grants;c ai_connect.clients;
begin
 select * into p from ai_connect.proposals where id=p_id;
 -- Native App confirmations have no external proposal record.
 if not found then return;end if;
 select * into g from ai_connect.grants where id=p.grant_id for share;
 select * into c from ai_connect.clients where id=g.client_id for share;
 if p.trip_id<>p_trip or p.user_id<>app_import.uid() or g.id is null or g.user_id<>app_import.uid()
 or g.revoked_at is not null or g.expires_at<=now() or c.id is null or not c.enabled
 or not p.trip_id=any(g.trip_ids) or not p.operation=any(g.operations)
 then raise exception 'PROPOSAL_REFUSED';end if;
end $$;
grant create on schema public to ai_connect_proposal_reader;
alter function public.ai_connect_assert_proposal(uuid,uuid) owner to ai_connect_proposal_reader;
revoke create on schema public from ai_connect_proposal_reader;
revoke all on function public.ai_connect_assert_proposal(uuid,uuid) from public,anon,authenticated;

create table ai_connect.production_v1(version integer primary key check(version=1));
insert into ai_connect.production_v1 values(1);
revoke all on ai_connect.production_v1 from public,anon,authenticated;
$install$;
end $migration$;
commit;
