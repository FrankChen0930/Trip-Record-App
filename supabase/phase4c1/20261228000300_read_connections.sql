-- Isolated experiment. Never include in startup/upgrade manifests.
begin;
create role ai_connect_broker nologin nosuperuser nobypassrls noinherit;
create schema ai_connect;
revoke all on schema ai_connect from public;
grant usage on schema ai_connect to authenticated, ai_connect_broker;
create table ai_connect.clients (
 id uuid primary key, name text not null check(length(name) between 1 and 100),
 enabled boolean not null default false
);
create table ai_connect.grants (
 id uuid primary key default gen_random_uuid(), client_id uuid not null references ai_connect.clients,
 user_id uuid not null, member_id uuid not null,
 trip_ids uuid[] not null check(cardinality(trip_ids)=1),
 operations text[] not null default array['list_trips']::text[] check(operations=array['list_trips']::text[]),
 expires_at timestamptz not null check(expires_at <= created_at + interval '24 hours'),
 revoked_at timestamptz, created_at timestamptz not null default now(),
 version integer not null default 1 check(version=1)
);
create table ai_connect.tokens (
 hash text primary key check(hash ~ '^[a-f0-9]{64}$'),
 grant_id uuid not null references ai_connect.grants(id),
 expires_at timestamptz not null, created_at timestamptz not null default now()
);
alter table ai_connect.clients enable row level security;
alter table ai_connect.grants enable row level security;
alter table ai_connect.tokens enable row level security;
alter table ai_connect.clients force row level security;
alter table ai_connect.grants force row level security;
alter table ai_connect.tokens force row level security;
grant select on ai_connect.clients to authenticated,ai_connect_broker;
grant select,insert on ai_connect.grants,ai_connect.tokens to authenticated;
grant update(revoked_at) on ai_connect.grants to authenticated;
grant select on ai_connect.grants,ai_connect.tokens to ai_connect_broker;
create policy clients_read on ai_connect.clients for select to authenticated,ai_connect_broker using(enabled);
create policy grant_owner_read on ai_connect.grants for select to authenticated using(user_id=auth.uid());
create policy grant_owner_insert on ai_connect.grants for insert to authenticated with check(
 user_id=auth.uid() and member_id=public.app_current_member_id()
 and revoked_at is null and expires_at>now() and expires_at<=now()+interval '24 hours' and created_at=now()
 and exists(select 1 from ai_connect.clients c where c.id=client_id and c.enabled)
 and exists(select 1 from public.app_trip_summaries() t where t.id=trip_ids[1])
);
create policy grant_owner_revoke on ai_connect.grants for update to authenticated
 using(user_id=auth.uid()) with check(user_id=auth.uid() and revoked_at is not null);
create policy token_owner_read on ai_connect.tokens for select to authenticated using(
 exists(select 1 from ai_connect.grants g where g.id=grant_id and g.user_id=auth.uid()));
create policy token_owner_insert on ai_connect.tokens for insert to authenticated with check(
 expires_at>now() and exists(select 1 from ai_connect.grants g where g.id=grant_id
 and g.user_id=auth.uid() and g.revoked_at is null and g.expires_at>=tokens.expires_at));
create policy broker_grants on ai_connect.grants for select to ai_connect_broker using(true);
create policy broker_tokens on ai_connect.tokens for select to ai_connect_broker using(true);
create function public.ai_connect_consent(p_client uuid,p_trip uuid,p_hash text,p_expiry timestamptz)
returns uuid language plpgsql security invoker set search_path='' as $$
declare gid uuid;
begin
 insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,expires_at)
 values(p_client,auth.uid(),public.app_current_member_id(),array[p_trip],p_expiry) returning id into gid;
 insert into ai_connect.tokens(hash,grant_id,expires_at) values(p_hash,gid,p_expiry);
 return gid;
end $$;
create function public.ai_connect_revoke(p_grant uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 update ai_connect.grants set revoked_at=coalesce(revoked_at,now()) where id=p_grant and user_id=auth.uid();
 return found;
end $$;
revoke all on function public.ai_connect_consent(uuid,uuid,text,timestamptz),public.ai_connect_revoke(uuid) from public,anon;
grant execute on function public.ai_connect_consent(uuid,uuid,text,timestamptz),public.ai_connect_revoke(uuid) to authenticated;
commit;
