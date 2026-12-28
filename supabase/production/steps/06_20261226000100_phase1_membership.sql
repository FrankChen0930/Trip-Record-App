-- Production copy. Source: supabase/phase1/20261226000100_phase1_membership.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- LOCAL REHEARSAL ONLY. Requires reviewed hotfix first. NOT production authorization.
-- Existing columns remain INFERRED (docs/database/SCHEMA.md); no legacy participant inference.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app_phase1;
revoke all on schema app_phase1 from public,anon,authenticated;
create table if not exists app_phase1.restore (kind text, name text, definition text);
create table if not exists app_phase1.state (singleton boolean primary key default true check(singleton), active boolean not null);
do $$ begin
 if exists(select 1 from app_phase1.state where active) then raise exception 'PHASE1_ALREADY_ACTIVE'; end if;
 if not exists(select 1 from app_phase1.state) and (to_regclass('public.legacy_trip_access') is not null or to_regclass('public.invitations') is not null or to_regclass('public.trip_participants') is not null or to_regclass('public.invite_applications') is not null or to_regclass('public.invitation_receipts') is not null or to_regclass('public.audit_logs') is not null or exists(select 1 from information_schema.columns where table_schema='public' and ((table_name='trip_members' and column_name in ('status','platform_role')) or (table_name='trips' and column_name in ('visibility','organizer_member_id','legacy_group_edit','legacy_eligible')) or (table_name='group_members' and column_name='role') or (table_name in ('trip_itinerary','trip_bucket_list','trip_photos') and column_name='phase1_shared')))) then raise exception 'PHASE1_SCHEMA_REVIEW_REQUIRED'; end if;
 if to_regprocedure('public.app_is_active_member()') is null then raise exception 'HOTFIX_REQUIRED'; end if;
 if (select extnamespace from pg_extension where extname='pgcrypto') <> 'extensions'::regnamespace then raise exception 'PGCRYPTO_SCHEMA_REVIEW_REQUIRED'; end if;
end $$;
-- Snapshot only the entry points and policies this layer replaces; preserve unknown policies.
insert into app_phase1.restore
 select 'function',p.oid::regprocedure::text,pg_get_functiondef(p.oid)
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('app_member_group_ids','app_is_active_member','app_is_admin','app_can_access_trip','app_can_read_member','app_claim_member_by_verified_email','app_admin_update_member')
 and not exists(select 1 from app_phase1.state);
insert into app_phase1.restore
 select 'policy',tablename||'.'||policyname,format('create policy %I on public.%I as %s for %s to authenticated %s %s',policyname,tablename,permissive,cmd,
 case when qual is null then '' else 'using ('||qual||')' end,case when with_check is null then '' else 'with check ('||with_check||')' end)
 from pg_policies where schemaname='public' and policyname in ('hotfix_allow_select','hotfix_guard_select','hotfix_allow_insert','hotfix_guard_insert','hotfix_allow_update','hotfix_guard_update','hotfix_allow_delete','hotfix_guard_delete','hotfix_allow_all','hotfix_guard_all')
 and tablename in ('trips','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals')
 and not exists(select 1 from app_phase1.state);
alter table public.trip_members add column if not exists platform_role text not null default 'member' check(platform_role in ('owner','member'));
alter table public.trip_members add column if not exists status text not null default 'unbound' check(status in ('unbound','active','suspended','archived'));
alter table public.group_members add column if not exists role text not null default 'member' check(role in ('admin','member'));
alter table public.trips add column if not exists visibility text not null default 'group_shared' check(visibility in ('private','limited','group_shared'));
alter table public.trips add column if not exists organizer_member_id uuid references public.trip_members(id);
alter table public.trips add column if not exists legacy_group_edit boolean not null default false;
-- Migration provenance only: never assigned by a client RPC or a later reapply.
alter table public.trips add column if not exists legacy_eligible boolean not null default false;
-- Table INSERT/UPDATE grants implicitly cover future columns. Replace them with
-- an explicit column allowlist so eligibility has no client write privilege.
revoke insert,update on public.trips from public,anon,authenticated;
revoke insert(legacy_eligible),update(legacy_eligible) on public.trips from public,anon,authenticated;
do $$ declare cols text; begin
 select string_agg(quote_ident(attname),',' order by attnum) into cols from pg_attribute
 where attrelid='public.trips'::regclass and attnum>0 and not attisdropped and attname<>'legacy_eligible';
 execute format('grant insert(%s),update(%s) on public.trips to authenticated',cols,cols);
end $$;
do $$ begin
 if not exists(select 1 from app_phase1.state) then
  update public.trip_members set status=case when user_id is null then 'unbound' else 'active' end;
  update public.trips set legacy_group_edit=true,legacy_eligible=true;
 end if;
end $$;
-- Frozen once, not a participant backfill. Existing members only (spec 1.2/7.2).
create table if not exists public.legacy_trip_access (
 trip_id uuid not null references public.trips(id), member_id uuid not null references public.trip_members(id),
 source text not null default 'legacy_group_snapshot' check(source='legacy_group_snapshot'),
 created_at timestamptz not null default now(), primary key(trip_id,member_id)
);
alter table public.legacy_trip_access enable row level security;
revoke all on public.legacy_trip_access from public,anon,authenticated;
insert into public.legacy_trip_access(trip_id,member_id)
 select t.id,gm.member_id from public.trips t join public.group_members gm on gm.group_id=t.group_id
 where not exists(select 1 from app_phase1.state);
create table if not exists public.trip_participants (
 trip_id uuid not null references public.trips(id), member_id uuid not null references public.trip_members(id),
 kind text not null check(kind in ('group_member','cross_group','one_off','unbound')),
 added_by uuid references public.trip_members(id), created_at timestamptz not null default now(), primary key(trip_id,member_id)
);
create table if not exists public.invitations (
 id uuid primary key default gen_random_uuid(), token_hash bytea not null unique,
 target_type text not null check(target_type in ('group','group_trip','trip')),
 group_id uuid not null references public.groups(id), trip_id uuid references public.trips(id),
 mode text not null default 'review' check(mode in ('quick','review','email_bound')),
 expires_at timestamptz not null default now()+interval '7 days', max_uses integer not null default 10 check(max_uses>0),
 used_count integer not null default 0 check(used_count>=0 and used_count<=max_uses),
 created_by uuid not null references public.trip_members(id), revoked_at timestamptz, note text,
 bound_email text, binding_member_id uuid references public.trip_members(id), existing_member_id uuid references public.trip_members(id),
 privileged_binding_confirmed boolean not null default false,
 created_at timestamptz not null default now(),
 check((target_type='group' and trip_id is null) or (target_type<>'group' and trip_id is not null)),
 check((mode='email_bound' and bound_email is not null and max_uses=1) or (mode<>'email_bound' and bound_email is null and binding_member_id is null)),
 check(existing_member_id is null or (target_type='trip' and mode in ('review','email_bound')))
);
create table if not exists public.invite_applications (
 id uuid primary key default gen_random_uuid(), invitation_id uuid not null references public.invitations(id),
 applicant_user_id uuid not null references auth.users(id), applicant_member_id uuid references public.trip_members(id),
 applicant_display_name text, applicant_masked_email text,
 status text not null default 'pending' check(status in ('pending','approved','rejected','expired','withdrawn')),
 decided_by uuid references public.trip_members(id), decided_at timestamptz, created_at timestamptz not null default now(),
 unique(invitation_id,applicant_user_id)
);
create table if not exists public.invitation_receipts (
 invitation_id uuid not null references public.invitations(id), user_id uuid not null references auth.users(id),
 member_id uuid not null references public.trip_members(id), created_at timestamptz not null default now(), primary key(invitation_id,user_id)
);
create table if not exists public.audit_logs (
 id uuid primary key default gen_random_uuid(), actor_member_id uuid references public.trip_members(id),
 action text not null, target_type text not null, target_id uuid, metadata jsonb not null default '{}', created_at timestamptz not null default now()
);
create or replace function public.app_is_active_member() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.trip_members where id=public.app_current_member_id() and status='active')
$$;
create or replace function public.app_member_group_ids() returns setof uuid language sql stable security definer set search_path='' as $$
 select gm.group_id from public.group_members gm where gm.member_id=public.app_current_member_id() and public.app_is_active_member()
$$;
-- Keep hotfix consumers, but legacy role='admin' never becomes platform authority.
create or replace function public.app_is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select public.app_is_active_member() and exists(select 1 from public.trip_members where id=public.app_current_member_id() and platform_role='owner')
$$;
create or replace function public.app_trip_role(p_trip uuid) returns text language sql stable security definer set search_path='' as $$
 select case when not public.app_is_active_member() then 'none'
 when t.organizer_member_id=public.app_current_member_id() then 'organizer'
 when exists(select 1 from public.trip_participants p where p.trip_id=t.id and p.member_id=public.app_current_member_id()) then 'participant'
 when t.visibility<>'private' and t.group_id in (select public.app_member_group_ids()) then 'spectator' else 'none' end
 from (select 1) anchor left join public.trips t on t.id=p_trip
$$;
create or replace function public.app_can_read_trip(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_trip_role(p_trip)<>'none'
$$;
create or replace function public.app_can_edit_trip(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_trip_role(p_trip) in ('organizer','participant') or
 (public.app_is_active_member() and exists(select 1 from public.trips t where t.id=p_trip and t.legacy_eligible and t.legacy_group_edit and t.visibility<>'private' and t.group_id in(select public.app_member_group_ids()) and exists(select 1 from public.legacy_trip_access a where a.trip_id=t.id and a.member_id=public.app_current_member_id())))
$$;
create or replace function public.app_can_manage_trip(p_trip uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_trip_role(p_trip)='organizer'
$$;
-- Hotfix media writes must retain edit authority, never acquire spectator reads.
create or replace function public.app_can_access_trip(trip uuid) returns boolean language sql stable security definer set search_path='' as $$ select public.app_can_edit_trip(trip) $$;
create or replace function public.app_can_read_member(member uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_is_active_member() and (member=public.app_current_member_id() or
 exists(select 1 from public.group_members gm where gm.member_id=member and gm.group_id in(select public.app_member_group_ids())) or
 exists(select 1 from public.trip_participants a join public.trip_participants b on b.trip_id=a.trip_id where a.member_id=public.app_current_member_id() and b.member_id=member))
$$;
-- Disable legacy automatic email claiming and arbitrary binding/legacy-admin mutation.
create or replace function public.app_claim_member_by_verified_email() returns text language sql security definer set search_path='' as $$ select 'INVITATION_REQUIRED'::text $$;
create or replace function public.app_admin_update_member(member uuid,new_email text,new_role text,new_user_id uuid) returns void language plpgsql security definer set search_path='' as $$
 begin raise exception 'INVITATION_REQUIRED' using errcode='42501'; end $$;
create or replace function app_phase1.group_admin(p_group uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.app_is_active_member() and (public.app_is_admin() or exists(select 1 from public.group_members where group_id=p_group and member_id=public.app_current_member_id() and role='admin'))
$$;
create or replace function app_phase1.audit(p_action text,p_type text,p_id uuid) returns void language sql security definer set search_path='' as $$
 insert into public.audit_logs(actor_member_id,action,target_type,target_id) values(public.app_current_member_id(),p_action,p_type,p_id)
$$;
create or replace function app_phase1.google_email(p_user uuid) returns text language sql stable security definer set search_path='' as $$
 select case when count(distinct lower(btrim(identity_data->>'email')))=1 then min(lower(btrim(identity_data->>'email'))) end
 from auth.identities where user_id=p_user and provider='google' and lower(identity_data->>'email_verified')='true' and nullif(btrim(identity_data->>'email'),'') is not null
$$;
create or replace function app_phase1.assert_target(i public.invitations) returns void language plpgsql security definer set search_path='' as $$ begin
 if not exists(select 1 from public.groups where id=i.group_id) or (i.target_type<>'group' and not exists(select 1 from public.trips where id=i.trip_id and group_id=i.group_id)) then raise exception 'TARGET_INVALID' using errcode='P0001'; end if;
end $$;
create or replace function app_phase1.assert_live(i public.invitations) returns void language plpgsql security definer set search_path='' as $$ begin
 perform app_phase1.assert_target(i);
 if i.revoked_at is not null then raise exception 'INVITE_REVOKED'; end if;
 if i.expires_at<=clock_timestamp() then raise exception 'INVITE_EXPIRED'; end if;
end $$;
create or replace function app_phase1.can_manage_invite(i public.invitations) returns boolean language sql stable security definer set search_path='' as $$
 select app_phase1.group_admin(i.group_id)
$$;
-- Called at creation and again under the member-table lock at acceptance.
create or replace function app_phase1.assert_binding(p_member uuid,p_group uuid,p_creator uuid,p_confirmed boolean) returns void language plpgsql security definer set search_path='' as $$
declare privileged boolean; creator_owner boolean; begin
 select platform_role='owner' or exists(select 1 from public.group_members where member_id=p_member and role='admin') into privileged from public.trip_members where id=p_member;
 select status='active' and user_id is not null and platform_role='owner' into creator_owner from public.trip_members where id=p_creator;
 if privileged and not coalesce(creator_owner and p_confirmed,false) then raise exception 'BINDING_CONFLICT' using errcode='42501'; end if;
 if not coalesce(creator_owner,false) and (not exists(select 1 from public.group_members where group_id=p_group and member_id=p_member and role='member') or exists(select 1 from public.group_members where member_id=p_member and group_id<>p_group)) then raise exception 'BINDING_CONFLICT' using errcode='42501'; end if;
end $$;
create or replace function public.app_create_invitation(p_target jsonb,p_mode text default 'review',p_expires_at timestamptz default null,p_max_uses integer default null,p_note text default null,p_bound_email text default null,p_binding_member_id uuid default null,p_existing_member_id uuid default null,p_confirm_privileged_binding boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.invitations; raw_token text; begin
 if not public.app_is_active_member() then raise exception 'MEMBER_INACTIVE' using errcode='42501'; end if;
 i.id:=gen_random_uuid(); i.target_type:=p_target->>'type'; i.group_id:=(p_target->>'groupId')::uuid; i.trip_id:=(p_target->>'tripId')::uuid;
 i.mode:=p_mode; i.expires_at:=coalesce(p_expires_at,now()+interval '7 days'); i.max_uses:=coalesce(p_max_uses,case when p_mode='email_bound' then 1 else 10 end);
 i.bound_email:=nullif(lower(btrim(p_bound_email)),''); i.binding_member_id:=p_binding_member_id; i.existing_member_id:=p_existing_member_id;
 if i.target_type is null or i.target_type not in ('group','group_trip','trip') or p_mode is null or p_mode not in ('quick','review','email_bound') or i.max_uses<1 or i.expires_at<=clock_timestamp() or (i.target_type='group' and i.trip_id is not null) or (i.target_type<>'group' and i.trip_id is null) or (p_mode='email_bound' and (i.bound_email is null or i.max_uses<>1)) or (p_mode<>'email_bound' and (p_bound_email is not null or p_binding_member_id is not null)) or (p_existing_member_id is not null and (i.target_type<>'trip' or p_mode='quick')) then raise exception 'INVALID_INPUT'; end if;
 perform app_phase1.assert_target(i);
 if not app_phase1.group_admin(i.group_id) then
  if i.target_type<>'trip' or p_mode not in ('review','email_bound') or not public.app_can_manage_trip(i.trip_id) or p_existing_member_id is null then raise exception 'INVITE_FORBIDDEN' using errcode='42501'; end if;
 end if;
 if p_existing_member_id is not null and not exists(select 1 from public.trip_members where id=p_existing_member_id and status='active' and user_id is not null and public.app_can_read_member(id)) then raise exception 'EXISTING_MEMBER_REQUIRED' using errcode='42501'; end if;
 if p_binding_member_id is not null and (not app_phase1.group_admin(i.group_id) or not exists(select 1 from public.trip_members m where m.id=p_binding_member_id and m.status='unbound' and m.user_id is null and (public.app_is_admin() or exists(select 1 from public.group_members gm where gm.group_id=i.group_id and gm.member_id=m.id) or exists(select 1 from public.trip_participants p where p.trip_id=i.trip_id and p.member_id=m.id)))) then raise exception 'BINDING_CONFLICT' using errcode='42501'; end if;
 if p_binding_member_id is not null then perform app_phase1.assert_binding(p_binding_member_id,i.group_id,public.app_current_member_id(),p_confirm_privileged_binding); end if;
 raw_token:=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.invitations(id,token_hash,target_type,group_id,trip_id,mode,expires_at,max_uses,created_by,note,bound_email,binding_member_id,existing_member_id,privileged_binding_confirmed)
 values(i.id,extensions.digest(raw_token,'sha256'),i.target_type,i.group_id,i.trip_id,p_mode,i.expires_at,i.max_uses,public.app_current_member_id(),p_note,i.bound_email,p_binding_member_id,p_existing_member_id,p_confirm_privileged_binding);
 perform app_phase1.audit('invitation.created','invitation',i.id);
 return jsonb_build_object('id',i.id,'token',raw_token);
end $$;
create or replace function public.app_preview_invitation(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.invitations; begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into i from public.invitations where token_hash=extensions.digest(p_token,'sha256');
 if not found then raise exception 'INVITE_INVALID'; end if;
 perform app_phase1.assert_live(i);
 return jsonb_build_object('targetType',i.target_type,'mode',i.mode,'expiresAt',i.expires_at,'available',i.used_count<i.max_uses);
end $$;
-- Internal transaction primitive. Caller locks invitation FIRST, then member table; never exposed.
create or replace function app_phase1.join_invite(i public.invitations,p_user uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare mid uuid; mail text; existing public.trip_members; already boolean; begin
 perform app_phase1.assert_live(i);
 mail:=app_phase1.google_email(p_user);
 if mail is null then raise exception 'GOOGLE_VERIFIED_REQUIRED' using errcode='42501'; end if;
 lock table public.trip_members in share row exclusive mode;
 -- A binding lock may have waited past expiry; validate again after acquisition.
 perform app_phase1.assert_live(i);
 if (select count(*) from public.trip_members where user_id=p_user)>1 then raise exception 'BINDING_CONFLICT'; end if;
 select * into existing from public.trip_members where user_id=p_user;
 mid:=existing.id;
 if mid is not null and existing.status<>'active' then raise exception 'MEMBER_INACTIVE' using errcode='42501'; end if;
 if i.mode='email_bound' and mail<>i.bound_email then raise exception 'WRONG_EMAIL' using errcode='42501'; end if;
 if i.existing_member_id is not null and (mid is null or mid<>i.existing_member_id) then raise exception 'EXISTING_MEMBER_REQUIRED' using errcode='42501'; end if;
 if i.binding_member_id is not null then
  if mid is not null and mid<>i.binding_member_id then raise exception 'BINDING_CONFLICT'; end if;
  select * into existing from public.trip_members where id=i.binding_member_id for update;
  if (existing.user_id is not null and existing.user_id<>p_user) or existing.status in ('suspended','archived') then raise exception 'BINDING_CONFLICT'; end if;
  if existing.user_id is null then perform app_phase1.assert_binding(i.binding_member_id,i.group_id,i.created_by,i.privileged_binding_confirmed); end if;
  mid:=i.binding_member_id;
 end if;
 if exists(select 1 from public.invitation_receipts where invitation_id=i.id and user_id=p_user) then return jsonb_build_object('status','already_joined','memberId',mid); end if;
 already:=mid is not null and existing.user_id=p_user and existing.status='active' and (i.target_type='trip' or exists(select 1 from public.group_members where group_id=i.group_id and member_id=mid)) and (i.target_type='group' or exists(select 1 from public.trip_participants where trip_id=i.trip_id and member_id=mid));
 if already then return jsonb_build_object('status','already_joined','memberId',mid); end if;
 if i.used_count>=i.max_uses then raise exception 'INVITE_FULL'; end if;
 -- Organizer invitations cannot be used after authority was removed or to admit newcomers.
 if not exists(select 1 from public.trip_members m where m.id=i.created_by and m.status='active' and (m.platform_role='owner' or exists(select 1 from public.group_members gm where gm.group_id=i.group_id and gm.member_id=m.id and gm.role='admin') or (i.target_type='trip' and i.existing_member_id is not null and exists(select 1 from public.trips t where t.id=i.trip_id and t.organizer_member_id=m.id)))) then raise exception 'INVITE_FORBIDDEN' using errcode='42501'; end if;
 if mid is null then
  -- Never auto-claim an unbound legacy UUID by email. New member has no stored email.
  insert into public.trip_members(nickname,user_id,status) values('新成員',p_user,'active') returning id into mid;
 elsif i.binding_member_id is not null then
  update public.trip_members set user_id=p_user,status='active' where id=mid;
 end if;
 if i.target_type<>'trip' then insert into public.group_members(group_id,member_id,role) values(i.group_id,mid,'member') on conflict(group_id,member_id) do nothing; end if;
 if i.target_type<>'group' then
  insert into public.trip_participants(trip_id,member_id,kind,added_by) values(i.trip_id,mid,
   case when exists(select 1 from public.group_members where group_id=i.group_id and member_id=mid) then 'group_member' when exists(select 1 from public.group_members where member_id=mid) then 'cross_group' else 'one_off' end,i.created_by) on conflict do nothing;
 end if;
 insert into public.invitation_receipts(invitation_id,user_id,member_id) values(i.id,p_user,mid);
 update public.invitations set used_count=used_count+1 where id=i.id;
 perform app_phase1.audit('invitation.joined','invitation',i.id);
 return jsonb_build_object('status','joined','memberId',mid);
end $$;
create or replace function public.app_accept_invitation(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.invitations; aid uuid; begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into i from public.invitations where token_hash=extensions.digest(p_token,'sha256') for update;
 if not found then raise exception 'INVITE_INVALID'; end if;
 perform app_phase1.assert_live(i);
 if app_phase1.google_email(auth.uid()) is null then raise exception 'GOOGLE_VERIFIED_REQUIRED' using errcode='42501'; end if;
 if exists(select 1 from public.trip_members where user_id=auth.uid() and status<>'active') then raise exception 'MEMBER_INACTIVE' using errcode='42501'; end if;
 if i.existing_member_id is not null and i.existing_member_id is distinct from public.app_current_member_id() then raise exception 'EXISTING_MEMBER_REQUIRED' using errcode='42501'; end if;
 if i.mode<>'review' or exists(select 1 from public.invitation_receipts where invitation_id=i.id and user_id=auth.uid()) then return app_phase1.join_invite(i,auth.uid()); end if;
 if public.app_is_active_member() and (i.target_type='trip' or exists(select 1 from public.group_members where group_id=i.group_id and member_id=public.app_current_member_id())) and (i.target_type='group' or exists(select 1 from public.trip_participants where trip_id=i.trip_id and member_id=public.app_current_member_id())) then return jsonb_build_object('status','already_joined','memberId',public.app_current_member_id()); end if;
 if i.used_count>=i.max_uses then raise exception 'INVITE_FULL'; end if;
 insert into public.invite_applications(invitation_id,applicant_user_id,applicant_member_id,applicant_display_name,applicant_masked_email)
 values(i.id,auth.uid(),public.app_current_member_id(),
 (select left(coalesce(nullif(btrim(identity_data->>'full_name'),''),nullif(btrim(identity_data->>'name'),'')),100) from auth.identities where user_id=auth.uid() and provider='google' and lower(identity_data->>'email_verified')='true' order by identity_data::text limit 1),
 left(app_phase1.google_email(auth.uid()),1)||'***@'||split_part(app_phase1.google_email(auth.uid()),'@',2)) on conflict(invitation_id,applicant_user_id) do nothing;
 select id into aid from public.invite_applications where invitation_id=i.id and applicant_user_id=auth.uid();
 perform app_phase1.audit('application.submitted','application',aid);
 return (select jsonb_build_object('status',status,'applicationId',id) from public.invite_applications where id=aid);
end $$;
create or replace function public.app_approve_application(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.invitations; a public.invite_applications; result jsonb; begin
 select inv.* into i from public.invitations inv join public.invite_applications ap on ap.invitation_id=inv.id where ap.id=p_id for update of inv;
 if not found or not app_phase1.can_manage_invite(i) then raise exception 'INVITE_FORBIDDEN' using errcode='42501'; end if;
 select * into a from public.invite_applications where id=p_id for update;
 if a.status<>'pending' then raise exception 'APPLICATION_NOT_PENDING'; end if;
 result:=app_phase1.join_invite(i,a.applicant_user_id);
 update public.invite_applications set status='approved',applicant_member_id=(result->>'memberId')::uuid,decided_by=public.app_current_member_id(),decided_at=now() where id=p_id;
 perform app_phase1.audit('application.approved','application',p_id); return result;
end $$;
create or replace function public.app_reject_application(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare i public.invitations; a public.invite_applications; begin
 select inv.* into i from public.invitations inv join public.invite_applications ap on ap.invitation_id=inv.id where ap.id=p_id for update of inv;
 if not found or not app_phase1.can_manage_invite(i) then raise exception 'INVITE_FORBIDDEN' using errcode='42501'; end if;
 select * into a from public.invite_applications where id=p_id for update;
 if a.status<>'pending' then raise exception 'APPLICATION_NOT_PENDING'; end if;
 update public.invite_applications set status='rejected',decided_by=public.app_current_member_id(),decided_at=now() where id=p_id;
 perform app_phase1.audit('application.rejected','application',p_id);
end $$;
create or replace function public.app_batch_approve_applications(p_ids uuid[]) returns jsonb language plpgsql security definer set search_path='' as $$
declare aid uuid; result jsonb:='[]'; item jsonb; begin
 if cardinality(p_ids)>100 then raise exception 'INVALID_INPUT'; end if;
 foreach aid in array p_ids loop
  begin item:=public.app_approve_application(aid); result:=result||jsonb_build_array(jsonb_build_object('id',aid,'ok',true,'result',item));
  exception when others then result:=result||jsonb_build_array(jsonb_build_object('id',aid,'ok',false,'error',case when sqlerrm in ('INVITE_FORBIDDEN','INVITE_EXPIRED','INVITE_REVOKED','INVITE_FULL','APPLICATION_NOT_PENDING','GOOGLE_VERIFIED_REQUIRED','MEMBER_INACTIVE','TARGET_INVALID','EXISTING_MEMBER_REQUIRED','BINDING_CONFLICT') then sqlerrm else 'REQUEST_FAILED' end)); end;
 end loop; return result;
end $$;
create or replace function public.app_revoke_invitation(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare i public.invitations; begin
 select * into i from public.invitations where id=p_id for update;
 if not found or not app_phase1.can_manage_invite(i) then raise exception 'INVITE_FORBIDDEN' using errcode='42501'; end if;
 update public.invitations set revoked_at=coalesce(revoked_at,now()) where id=p_id;
 perform app_phase1.audit('invitation.revoked','invitation',p_id);
end $$;
-- Explicit publication: old rows never become public merely because a group is shared.
alter table public.trip_itinerary add column if not exists phase1_shared boolean not null default false;
alter table public.trip_bucket_list add column if not exists phase1_shared boolean not null default false;
alter table public.trip_photos add column if not exists phase1_shared boolean not null default false;
create or replace function public.app_trip_summaries() returns table(id uuid,name text,cover_url text,start_date date,end_date date)
language sql stable security definer set search_path='' as $$
 -- Cover access requires the separate media signing integration. Do not leak legacy public URLs.
 select t.id,t.name,null::text,t.start_date,t.end_date from public.trips t where public.app_can_read_trip(t.id)
$$;
-- JSON field access keeps Phase 1 installable before the additive Phase 2 columns exist.
-- Once plans exist, explicit publication never exposes an inactive draft.
create or replace function public.app_trip_shared_content(p_trip uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when public.app_can_read_trip(t.id) and (public.app_trip_role(t.id) in ('organizer','participant') or t.visibility='group_shared') then jsonb_build_object(
 'itinerary',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'day',i.day,'startTime',i.start_time,'endTime',i.end_time,'location',i.location,'lat',i.lat,'lng',i.lng)) from public.trip_itinerary i where i.trip_id=t.id and i.phase1_shared and i.item_type='activity' and ((to_jsonb(i)->>'plan_id') is null or to_jsonb(i)->>'plan_id'=to_jsonb(t)->>'active_plan_id')),'[]'),
 'places',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'title',b.title,'lat',b.lat,'lng',b.lng)) from public.trip_bucket_list b where b.trip_id=t.id and b.phase1_shared and b.category='attraction'),'[]'),
 'album',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'day',p.day)) from public.trip_photos p where p.trip_id=t.id and p.phase1_shared),'[]'))
 else null end from public.trips t where t.id=p_trip and public.app_can_read_trip(t.id)
$$;
create or replace function app_phase1.trip_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if current_user='authenticated' then
  if tg_op='INSERT' then
   if not public.app_is_active_member() or new.group_id not in(select public.app_member_group_ids()) or new.group_id is null or (new.organizer_member_id is not null and new.organizer_member_id<>public.app_current_member_id()) or new.legacy_group_edit or new.legacy_eligible then raise exception 'TRIP_FORBIDDEN' using errcode='42501'; end if;
   new.organizer_member_id:=public.app_current_member_id();
  else
   if new.organizer_member_id is distinct from old.organizer_member_id or new.group_id is distinct from old.group_id or new.legacy_group_edit is distinct from old.legacy_group_edit or new.legacy_eligible is distinct from old.legacy_eligible then raise exception 'TRIP_FORBIDDEN' using errcode='42501'; end if;
   if new.visibility is distinct from old.visibility and not public.app_can_manage_trip(old.id) then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
  end if;
 end if; return new;
end $$;
create or replace function app_phase1.organizer_participant() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if new.organizer_member_id is not null then
  insert into public.trip_participants(trip_id,member_id,kind,added_by) values(new.id,new.organizer_member_id,case when exists(select 1 from public.trip_members m where m.id=new.organizer_member_id and m.status='unbound') then 'unbound' when exists(select 1 from public.group_members gm where gm.group_id=new.group_id and gm.member_id=new.organizer_member_id) then 'group_member' when exists(select 1 from public.group_members gm where gm.member_id=new.organizer_member_id) then 'cross_group' else 'one_off' end,new.organizer_member_id) on conflict do nothing;
 end if; return new;
end $$;
drop trigger if exists phase1_trip_guard on public.trips;
create trigger phase1_trip_guard before insert or update on public.trips for each row execute function app_phase1.trip_guard();
drop trigger if exists phase1_organizer on public.trips;
create trigger phase1_organizer after insert or update of organizer_member_id on public.trips for each row execute function app_phase1.organizer_participant();
create or replace function public.app_set_group_admin(p_group uuid,p_member uuid,p_admin boolean) returns void language plpgsql security definer set search_path='' as $$ begin
 if not public.app_is_admin() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 lock table public.trip_members in share row exclusive mode;
 if p_admin and not exists(select 1 from public.trip_members where id=p_member and status='active' and user_id is not null) then raise exception 'ACTIVE_BOUND_MEMBER_REQUIRED' using errcode='42501'; end if;
 update public.group_members set role=case when p_admin then 'admin' else 'member' end where group_id=p_group and member_id=p_member;
 if not found then raise exception 'TARGET_INVALID'; end if;
 perform app_phase1.audit('group.admin_changed','group',p_group);
end $$;
create or replace function public.app_set_member_status(p_member uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$ begin
 if not public.app_is_admin() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 if p_status is null or p_status not in ('active','suspended','archived','unbound') then raise exception 'INVALID_INPUT'; end if;
 if not exists(select 1 from public.trip_members where id=p_member and ((p_status='unbound' and user_id is null) or (p_status<>'unbound' and user_id is not null))) then raise exception 'TARGET_INVALID'; end if;
 if p_member=public.app_current_member_id() then raise exception 'INVALID_INPUT'; end if;
 update public.trip_members set status=p_status where id=p_member;
 perform app_phase1.audit('member.status_changed','member',p_member);
end $$;
create or replace function public.app_remove_group_member(p_group uuid,p_member uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare remaining jsonb; begin
 if not app_phase1.group_admin(p_group) and not (public.app_is_active_member() and p_member=public.app_current_member_id()) then raise exception 'INVITE_FORBIDDEN' using errcode='42501'; end if;
 if not public.app_is_admin() and (exists(select 1 from public.group_members where group_id=p_group and member_id=p_member and role='admin') or exists(select 1 from public.trip_members where id=p_member and platform_role='owner')) then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 delete from public.group_members where group_id=p_group and member_id=p_member;
 select coalesce(jsonb_agg(p.trip_id),'[]') into remaining from public.trip_participants p join public.trips t on t.id=p.trip_id where p.member_id=p_member and t.group_id=p_group and public.app_can_read_trip(t.id);
 perform app_phase1.audit('group.member_removed','group',p_group);
 return jsonb_build_object('remainingTripIds',remaining,'hint','同行資格需由對應主辦人另行確認與撤銷');
end $$;
create or replace function public.app_remove_trip_participant(p_trip uuid,p_member uuid) returns void language plpgsql security definer set search_path='' as $$ begin
 if not public.app_can_manage_trip(p_trip) then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
 if p_member=public.app_current_member_id() then raise exception 'INVALID_INPUT'; end if;
 delete from public.trip_participants where trip_id=p_trip and member_id=p_member;
 perform app_phase1.audit('trip.participant_removed','trip',p_trip);
end $$;
-- Only explicit relationships may be added. No global profile search, no new platform admission.
create or replace function public.app_add_trip_participant(p_trip uuid,p_member uuid) returns void language plpgsql security definer set search_path='' as $$ begin
 if not public.app_can_manage_trip(p_trip) then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
 if not exists(select 1 from public.trips t join public.group_members gm on gm.group_id=t.group_id join public.trip_members m on m.id=gm.member_id where t.id=p_trip and gm.member_id=p_member and m.status in ('active','unbound')) then raise exception 'EXISTING_MEMBER_REQUIRED' using errcode='42501'; end if;
 insert into public.trip_participants(trip_id,member_id,kind,added_by) select p_trip,p_member,case when status='unbound' then 'unbound' else 'group_member' end,public.app_current_member_id() from public.trip_members where id=p_member on conflict do nothing;
 perform app_phase1.audit('trip.participant_added','trip',p_trip);
end $$;
create or replace function public.app_publish_trip_item(p_trip uuid,p_kind text,p_id uuid,p_shared boolean) returns void language plpgsql security definer set search_path='' as $$ begin
 if not public.app_can_manage_trip(p_trip) then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
 if p_kind='itinerary' then update public.trip_itinerary set phase1_shared=p_shared where id=p_id and trip_id=p_trip and item_type='activity';
 elsif p_kind='place' then update public.trip_bucket_list set phase1_shared=p_shared where id=p_id and trip_id=p_trip and category='attraction';
 elsif p_kind='album' then update public.trip_photos set phase1_shared=p_shared where id=p_id and trip_id=p_trip;
 else raise exception 'INVALID_INPUT'; end if;
 if not found then raise exception 'TARGET_INVALID'; end if;
 perform app_phase1.audit('trip.publication_changed','trip',p_trip);
end $$;
-- Replace ONLY named hotfix policies on affected tables. Restrictive fences survive unknown permissive policies.
do $$ declare t text; p record; cmd text; expr text; rd text; wr text; begin
 foreach t in array array['trips','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals'] loop
  for p in select policyname from pg_policies where schemaname='public' and tablename=t and (policyname in ('hotfix_allow_select','hotfix_guard_select','hotfix_allow_insert','hotfix_guard_insert','hotfix_allow_update','hotfix_guard_update','hotfix_allow_delete','hotfix_guard_delete','hotfix_allow_all','hotfix_guard_all') or policyname in ('phase1_allow_select','phase1_guard_select','phase1_allow_insert','phase1_guard_insert','phase1_allow_update','phase1_guard_update','phase1_allow_delete','phase1_guard_delete')) loop execute format('drop policy %I on public.%I',p.policyname,t); end loop;
  if t='trips' then
   rd:='public.app_is_active_member() and (organizer_member_id=public.app_current_member_id() or public.app_can_edit_trip(id))'; wr:='public.app_can_edit_trip(id)';
  elsif t in ('trip_member_ticket_status','trip_journals','trip_accommodations') then
   -- No fixed ticket owner/grants, journal author, or private booking split yet.
   -- Legacy co-editing is never authority to read or write these private rows.
   rd:='false'; wr:=rd;
  else
   rd:='public.app_can_edit_trip(trip_id)'; wr:=rd;
   if t='trip_itinerary' then
    rd:=rd||' and item_type=''activity'''; wr:=rd;
   elsif t='trip_bucket_list' then
    rd:=rd||' and category=''attraction'''; wr:=rd;
   elsif t='trip_expenses' then
    wr:=wr||' and exists(select 1 from public.trips t where t.id=trip_id and t.legacy_eligible and t.legacy_group_edit)';
   elsif t='trip_memos' then
    rd:=rd||' and member_id=public.app_current_member_id()'; wr:=rd;
   end if;
  end if;
  foreach cmd in array array['select','insert','update','delete'] loop
   expr:=case when cmd='select' then rd else wr end;
   if t='trip_photos' and cmd in ('update','delete') then expr:=expr||' and exists(select 1 from public.trips t where t.id=trip_id and t.legacy_eligible and t.legacy_group_edit)'; end if;
   if t='trips' and cmd='insert' then expr:='public.app_is_active_member() and group_id in(select public.app_member_group_ids())'; end if;
   if t='trips' and cmd='delete' then expr:='public.app_can_manage_trip(id)'; end if;
   execute format('create policy phase1_allow_%s on public.%I for %s to authenticated %s',cmd,t,cmd,case when cmd='insert' then 'with check ('||expr||')' when cmd='update' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
   execute format('create policy phase1_guard_%s on public.%I as restrictive for %s to authenticated %s',cmd,t,cmd,case when cmd='insert' then 'with check ('||expr||')' when cmd='update' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
  end loop;
 end loop;
end $$;
-- Prevent participant writes from publishing sensitive content behind an organizer's back.
create or replace function app_phase1.publication_guard() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if current_user='authenticated' then
  if tg_op='INSERT' then
   if new.phase1_shared then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
  elsif new.phase1_shared or old.phase1_shared then
   -- Editing published data unpublishes it until explicit organizer review.
   new.phase1_shared:=false;
  end if;
 end if; return new;
end $$;
do $$ declare t text; begin
 foreach t in array array['trip_itinerary','trip_bucket_list','trip_photos'] loop
  execute format('drop trigger if exists phase1_publication on public.%I',t);
  execute format('create trigger phase1_publication before insert or update on public.%I for each row execute function app_phase1.publication_guard()',t);
 end loop;
end $$;
create or replace function public.app_can_manage_invitation(p_invitation uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select app_phase1.can_manage_invite(i) from public.invitations i where i.id=p_invitation),false)
$$;
create or replace function public.app_list_invite_applications(p_invitation uuid) returns table(id uuid,status text,nickname text,masked_email text,created_at timestamptz,decided_at timestamptz)
language plpgsql stable security definer set search_path='' as $$ begin
 if not public.app_can_manage_invitation(p_invitation) then raise exception 'INVITE_FORBIDDEN' using errcode='42501'; end if;
 return query select a.id,a.status,a.applicant_display_name,a.applicant_masked_email,a.created_at,a.decided_at from public.invite_applications a where a.invitation_id=p_invitation;
end $$;
create or replace function public.app_withdraw_application(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare i public.invitations; a public.invite_applications; begin
 select inv.* into i from public.invitations inv join public.invite_applications ap on ap.invitation_id=inv.id where ap.id=p_id for update of inv;
 select * into a from public.invite_applications where id=p_id for update;
 if not found or a.applicant_user_id is distinct from auth.uid() or (public.app_current_member_id() is not null and not public.app_is_active_member()) then raise exception 'INVITE_FORBIDDEN' using errcode='42501'; end if;
 if a.status<>'pending' then raise exception 'APPLICATION_NOT_PENDING'; end if;
 update public.invite_applications set status='withdrawn',decided_at=now() where id=p_id;
 perform app_phase1.audit('application.withdrawn','application',p_id);
end $$;
create or replace function public.app_set_legacy_group_edit(p_trip uuid,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$ begin
 if not public.app_is_admin() and not public.app_can_manage_trip(p_trip) then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
 -- Client RPC is one-way, even for Owner. Re-enabling is a separately reviewed
 -- human Owner maintenance action, only WHERE legacy_eligible; never a client API.
 if p_enabled is distinct from false then raise exception 'LEGACY_ENABLE_FORBIDDEN' using errcode='42501'; end if;
 update public.trips set legacy_group_edit=p_enabled where id=p_trip;
 perform app_phase1.audit('trip.legacy_changed','trip',p_trip);
end $$;
create or replace function public.app_set_trip_visibility(p_trip uuid,p_visibility text) returns void language plpgsql security definer set search_path='' as $$ begin
 if not public.app_can_manage_trip(p_trip) then raise exception 'ORGANIZER_REQUIRED' using errcode='42501'; end if;
 if p_visibility is null or p_visibility not in ('private','limited','group_shared') then raise exception 'INVALID_INPUT'; end if;
 update public.trips set visibility=p_visibility where id=p_trip;
 perform app_phase1.audit('trip.visibility_changed','trip',p_trip);
end $$;
create or replace function public.app_current_membership() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',m.id,'nickname',m.nickname,'status',m.status,'platformRole',m.platform_role,'groups',coalesce((select jsonb_agg(jsonb_build_object('groupId',gm.group_id,'role',gm.role)) from public.group_members gm where gm.member_id=m.id),'[]'))
 from public.trip_members m where m.id=public.app_current_member_id() and public.app_is_active_member()
$$;
create or replace function public.app_list_trip_participants(p_trip uuid) returns table(member_id uuid,nickname text,kind text)
language plpgsql stable security definer set search_path='' as $$ begin
 if public.app_trip_role(p_trip) not in ('organizer','participant') then raise exception 'TRIP_FORBIDDEN' using errcode='42501'; end if;
 return query select p.member_id,m.nickname,p.kind from public.trip_participants p join public.trip_members m on m.id=p.member_id where p.trip_id=p_trip;
end $$;
create or replace function public.app_my_applications() returns table(id uuid,invitation_id uuid,status text,created_at timestamptz,decided_at timestamptz)
language sql stable security definer set search_path='' as $$
 select a.id,a.invitation_id,a.status,a.created_at,a.decided_at from public.invite_applications a where a.applicant_user_id=auth.uid() and (public.app_current_member_id() is null or public.app_is_active_member())
$$;
create or replace function public.app_list_invitations() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'targetType',i.target_type,'groupId',i.group_id,'tripId',i.trip_id,'mode',i.mode,'expiresAt',i.expires_at,'maxUses',i.max_uses,'usedCount',i.used_count,'revokedAt',i.revoked_at,'createdAt',i.created_at)),'[]') from public.invitations i where public.app_is_active_member() and (app_phase1.can_manage_invite(i) or i.created_by=public.app_current_member_id())
$$;
create or replace function public.app_list_audit_logs(p_limit integer default 50) returns setof public.audit_logs language plpgsql stable security definer set search_path='' as $$ begin
 if not public.app_is_admin() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 if p_limit is null or p_limit<1 or p_limit>500 then raise exception 'INVALID_INPUT'; end if;
 return query select * from public.audit_logs order by created_at desc,id desc limit p_limit;
end $$;
-- Media hotfix still has a legacy global-admin bypass. Keep protected Storage
-- closed until batch B replaces that helper with participant/document authorization.
-- Do not alter emergency lockdown or unknown existing policies.
do $$ begin
 if to_regclass('storage.objects') is not null then
  execute 'drop policy if exists phase1_media_pending on storage.objects';
  execute $policy$create policy phase1_media_pending on storage.objects as restrictive for all to anon,authenticated using(bucket_id not in ('trip-covers','trip-photos')) with check(bucket_id not in ('trip-covers','trip-photos'))$policy$;
 end if;
end $$;
-- Personal collections keep their owner scope; unknown legacy ownership is denied,
-- including the platform Owner outside maintenance (spec 1.1, 7.2).
drop policy if exists phase1_wish_owner_guard on public.wish_places;
create policy phase1_wish_owner_guard on public.wish_places as restrictive for all to authenticated
 using(public.app_is_active_member() and found_by=public.app_current_member_id())
 with check(public.app_is_active_member() and found_by=public.app_current_member_id());
-- All new tables: no anonymous access, no direct client writes, explicit SELECT fences.
do $$ declare t text; expr text; begin
 foreach t in array array['trip_participants','invitations','invite_applications','invitation_receipts','audit_logs'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  if t='trip_participants' then expr:='public.app_trip_role(trip_id) in (''organizer'',''participant'')';
  elsif t='invitations' then expr:='public.app_is_active_member() and (public.app_can_manage_invitation(id) or created_by=public.app_current_member_id())';
  elsif t='invite_applications' then expr:='(applicant_user_id=auth.uid() and (public.app_current_member_id() is null or public.app_is_active_member())) or public.app_is_admin()';
  elsif t='invitation_receipts' then expr:='public.app_is_active_member() and user_id=auth.uid()';
  else expr:='public.app_is_admin()'; end if;
  execute format('drop policy if exists phase1_read on public.%I',t);
  execute format('drop policy if exists phase1_read_guard on public.%I',t);
  execute format('create policy phase1_read on public.%I for select to authenticated using (%s)',t,expr);
  execute format('create policy phase1_read_guard on public.%I as restrictive for select to authenticated using (%s)',t,expr);
 end loop;
end $$;
grant select on public.trip_participants,public.invitation_receipts,public.audit_logs to authenticated;
-- Hashes, bound email and notes never appear in the regular invitation list.
grant select(id,target_type,group_id,trip_id,mode,expires_at,max_uses,used_count,created_by,revoked_at,created_at) on public.invitations to authenticated;
-- Pending users get only their own status, not identities or reviewer IDs.
grant select(id,invitation_id,status,created_at,decided_at) on public.invite_applications to authenticated;
-- Remove direct group mutation; admin appointment and removal go through audited RPCs.
revoke insert,update,delete on public.group_members from authenticated;
-- Existing member INSERT grants would let clients supply newly added sensitive fields.
revoke insert,delete on public.trip_members from authenticated;
-- No client execute on internal routines, including triggers. Public APIs are explicitly enumerated.
do $$ declare p record; begin
 for p in select oid::regprocedure as signature from pg_proc where pronamespace='app_phase1'::regnamespace loop execute format('revoke all on function %s from public,anon,authenticated',p.signature); end loop;
 for p in select fn.oid::regprocedure as signature from pg_proc fn join pg_namespace n on n.oid=fn.pronamespace where n.nspname='public' and fn.proname in (
 'app_set_legacy_group_edit','app_current_membership','app_list_trip_participants','app_my_applications','app_list_invitations','app_list_audit_logs','app_can_manage_invitation','app_list_invite_applications','app_withdraw_application','app_set_trip_visibility','app_trip_role','app_can_read_trip','app_can_edit_trip','app_can_manage_trip','app_create_invitation','app_preview_invitation','app_accept_invitation','app_approve_application','app_reject_application','app_batch_approve_applications','app_revoke_invitation','app_trip_summaries','app_trip_shared_content','app_set_group_admin','app_set_member_status','app_remove_group_member','app_remove_trip_participant','app_add_trip_participant','app_publish_trip_item') loop
 execute format('alter function %s owner to postgres',p.signature);
 execute format('revoke all on function %s from public,anon,authenticated',p.signature);
 execute format('grant execute on function %s to authenticated',p.signature);
 end loop;
end $$;
insert into app_phase1.state values(true,true) on conflict(singleton) do update set active=true;
-- Reapplication does not implicitly unlock RPCs while maintenance fences remain.
do $$ declare fn record; begin
 if exists(select 1 from pg_policies where schemaname='public' and policyname='phase1_maintenance_lock') then
  for fn in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' loop
   execute format('revoke all on function %s from public,anon,authenticated',fn.signature);
  end loop;
 end if;
end $$;
