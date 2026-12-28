-- Production copy. Source: supabase/hotfix/20261225000100_hotfix_rls.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- Assumptions: inferred baseline columns; 13 public tables; postgres owner; Supabase auth.uid()/auth.users.
-- trips.group_id is scalar UUID; no photo uploader column; wish_places.found_by is member UUID.
-- Existing policies retained but bounded by restrictive guards; unknown exposed views/RPCs require dump review.
-- VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING

-- Avoid accidental success against a different table inventory.
do $$ begin
 if (select count(*) from pg_catalog.pg_tables where schemaname='public') <> 13 then
 raise exception 'HOTFIX_SCHEMA_REVIEW_REQUIRED'; end if;
end $$;
-- Private metadata only: preserve the actual ACLs for exact emergency rollback.
-- Never exposed through PostgREST and never contains application rows or PII.
create schema if not exists app_hotfix_1_0 authorization postgres;
revoke all on schema app_hotfix_1_0 from public,anon,authenticated;
create table if not exists app_hotfix_1_0.acl_restore (position bigint generated always as identity, statement text not null);
revoke all on app_hotfix_1_0.acl_restore from public,anon,authenticated;
revoke all on all sequences in schema app_hotfix_1_0 from public,anon,authenticated;
do $$
declare o record; a record; column_acl record; target text; kind text; acl aclitem[]; owner_id oid; scope text; objtype text;
begin
 if exists(select 1 from app_hotfix_1_0.acl_restore) then return; end if;
 if exists(select 1 from pg_catalog.pg_tables where schemaname='public' and rowsecurity)
 then raise exception 'HOTFIX_RLS_STATE_REVIEW_REQUIRED'; end if;
 if exists(select 1 from pg_catalog.pg_policies where schemaname='public' and policyname like 'hotfix\_%' escape '\')
 then raise exception 'HOTFIX_POLICY_COLLISION'; end if;
 if exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('app_current_member_id','app_is_active_member','app_is_admin','app_member_group_ids','app_can_access_trip','app_can_read_member','app_list_members','app_claim_member_by_verified_email','app_admin_update_member','app_photo_object_shared','app_storage_media_allowed','app_check_photo_reference'))
 then raise exception 'HOTFIX_FUNCTION_COLLISION'; end if;
 for o in select c.oid,n.nspname as schema_name,c.relname,c.relkind,c.relowner,c.relacl from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where (n.nspname='public' and c.relkind in ('r','S')) or c.oid in (select distinct seq.oid from pg_catalog.pg_class seq
 join pg_catalog.pg_depend d on (
   (d.classid='pg_catalog.pg_class'::regclass and d.refclassid='pg_catalog.pg_class'::regclass and d.objid=seq.oid and d.deptype in ('a','i'))
   or (d.refclassid='pg_catalog.pg_class'::regclass and d.refobjid=seq.oid and d.classid='pg_catalog.pg_attrdef'::regclass)
 )
 left join pg_catalog.pg_attrdef ad on d.classid='pg_catalog.pg_attrdef'::regclass and ad.oid=d.objid
 join pg_catalog.pg_class t on t.oid=case when ad.oid is not null then ad.adrelid else d.refobjid end
 join pg_catalog.pg_namespace tn on tn.oid=t.relnamespace
 join pg_catalog.pg_attribute col on col.attrelid=t.oid and col.attnum=case when ad.oid is not null then ad.adnum else d.refobjsubid end and not col.attisdropped
 where seq.relkind='S' and tn.nspname='public'
 and t.relname=any(array['groups','trips','trip_members','group_members','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places'])
) loop
   target := format('%I.%I',o.schema_name,o.relname);
   kind := case when o.relkind='S' then 'sequence' else 'table' end;
   insert into app_hotfix_1_0.acl_restore(statement) values(format('revoke all on %s %s from public,anon,authenticated',kind,target));
   for a in select * from pg_catalog.aclexplode(coalesce(o.relacl,pg_catalog.acldefault(case when o.relkind='S' then 'S'::"char" else 'r'::"char" end,o.relowner))) where grantee in (0,(select oid from pg_catalog.pg_roles where rolname='anon'),(select oid from pg_catalog.pg_roles where rolname='authenticated')) loop
     insert into app_hotfix_1_0.acl_restore(statement) values(format('grant %s on %s %s to %s%s',a.privilege_type,kind,target,case when a.grantee=0 then 'public' else quote_ident(pg_catalog.pg_get_userbyid(a.grantee)) end,case when a.is_grantable then ' with grant option' else '' end));
   end loop;
   if o.relkind='r' then
     for a in select attname,attacl from pg_catalog.pg_attribute where attrelid=o.oid and attnum>0 and not attisdropped loop
       insert into app_hotfix_1_0.acl_restore(statement) values(format('revoke all (%I) on %s from public,anon,authenticated',a.attname,target));
       for column_acl in select x.*,a.attname as col from pg_catalog.aclexplode(a.attacl) x where grantee in (0,(select oid from pg_catalog.pg_roles where rolname='anon'),(select oid from pg_catalog.pg_roles where rolname='authenticated')) loop
         insert into app_hotfix_1_0.acl_restore(statement) values(format('grant %s (%I) on %s to %s%s',column_acl.privilege_type,column_acl.col,target,case when column_acl.grantee=0 then 'public' else quote_ident(pg_catalog.pg_get_userbyid(column_acl.grantee)) end,case when column_acl.is_grantable then ' with grant option' else '' end));
       end loop;
     end loop;
   end if;
 end loop;
 for o in select p.oid,p.proname,p.proowner,p.proacl from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' loop
   target:=format('public.%I(%s)',o.proname,pg_catalog.pg_get_function_identity_arguments(o.oid));
   insert into app_hotfix_1_0.acl_restore(statement) values(format('revoke all on function %s from public,anon,authenticated',target));
   for a in select * from pg_catalog.aclexplode(coalesce(o.proacl,pg_catalog.acldefault('f',o.proowner))) where grantee in (0,(select oid from pg_catalog.pg_roles where rolname='anon'),(select oid from pg_catalog.pg_roles where rolname='authenticated')) loop
     insert into app_hotfix_1_0.acl_restore(statement) values(format('grant execute on function %s to %s%s',target,case when a.grantee=0 then 'public' else quote_ident(pg_catalog.pg_get_userbyid(a.grantee)) end,case when a.is_grantable then ' with grant option' else '' end));
   end loop;
 end loop;
 select oid into owner_id from pg_catalog.pg_roles where rolname='postgres';
 foreach scope in array array['',' in schema public'] loop
   foreach kind in array array['r','S','f'] loop
     objtype:=case kind when 'r' then 'tables' when 'S' then 'sequences' else 'functions' end;
     insert into app_hotfix_1_0.acl_restore(statement) values(format('alter default privileges for role postgres%s revoke all on %s from public,anon%s',scope,objtype,case when kind='S' then ',authenticated' else '' end));
     select d.defaclacl into acl from pg_catalog.pg_default_acl d where d.defaclrole=owner_id and d.defaclobjtype=kind::"char" and d.defaclnamespace=case when scope='' then 0::oid else 'public'::regnamespace::oid end;
     if scope='' then acl:=coalesce(acl,pg_catalog.acldefault(kind::"char",owner_id)); end if;
     for a in select * from pg_catalog.aclexplode(acl) where grantee in (0,(select oid from pg_catalog.pg_roles where rolname='anon')) or (kind='S' and grantee=(select oid from pg_catalog.pg_roles where rolname='authenticated')) loop
       insert into app_hotfix_1_0.acl_restore(statement) values(format('alter default privileges for role postgres%s grant %s on %s to %s%s',scope,a.privilege_type,objtype,case when a.grantee=0 then 'public' else quote_ident(pg_catalog.pg_get_userbyid(a.grantee)) end,case when a.is_grantable then ' with grant option' else '' end));
     end loop;
   end loop;
 end loop;
end $$;
revoke all on all tables in schema public from anon, authenticated, public;
-- Table-level REVOKE does not remove pre-existing column ACLs.
do $$ declare t record; cols text; begin
 for t in select c.oid,c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind='r' loop
 select string_agg(quote_ident(a.attname),',') into cols from pg_catalog.pg_attribute a where a.attrelid=t.oid and a.attnum>0 and not a.attisdropped;
 execute format('revoke all (%s) on public.%I from anon,authenticated,public',cols,t.relname);
 end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated, public;
-- Only sequences owned by, or referenced in defaults of, reviewed columns support client inserts.
do $$ declare s record; begin
 for s in select distinct seq.oid::regclass as name from pg_catalog.pg_class seq
 join pg_catalog.pg_depend d on (
   (d.classid='pg_catalog.pg_class'::regclass and d.refclassid='pg_catalog.pg_class'::regclass and d.objid=seq.oid and d.deptype in ('a','i'))
   or (d.refclassid='pg_catalog.pg_class'::regclass and d.refobjid=seq.oid and d.classid='pg_catalog.pg_attrdef'::regclass)
 )
 left join pg_catalog.pg_attrdef ad on d.classid='pg_catalog.pg_attrdef'::regclass and ad.oid=d.objid
 join pg_catalog.pg_class t on t.oid=case when ad.oid is not null then ad.adrelid else d.refobjid end
 join pg_catalog.pg_namespace tn on tn.oid=t.relnamespace
 join pg_catalog.pg_attribute col on col.attrelid=t.oid and col.attnum=case when ad.oid is not null then ad.adnum else d.refobjsubid end and not col.attisdropped
 where seq.relkind='S' and tn.nspname='public'
 and t.relname=any(array['groups','trips','trip_members','group_members','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places'])
 loop
   execute format('revoke all on sequence %s from public,anon,authenticated',s.name);
   execute format('grant usage on sequence %s to authenticated',s.name);
 end loop;
end $$;
revoke execute on all functions in schema public from anon, public;
-- Minimal allowlist for UUID defaults located in public; ACL snapshot above includes authenticated.
do $$ declare f record; begin
 for f in select distinct p.oid::regprocedure as signature from pg_proc p
 join pg_depend d on d.refclassid='pg_proc'::regclass and d.refobjid=p.oid
 join pg_attrdef ad on d.classid='pg_attrdef'::regclass and d.objid=ad.oid
 join pg_class c on c.oid=ad.adrelid
 where p.pronamespace='public'::regnamespace and p.proname in ('uuid_generate_v4','gen_random_uuid')
 and p.pronargs=0 and p.prorettype='uuid'::regtype and not p.prosecdef
 and c.relnamespace='public'::regnamespace
 loop execute format('grant execute on function %s to authenticated',f.signature); end loop;
end $$;

-- Schema-scoped REVOKE alone cannot override global PUBLIC EXECUTE defaults.
alter default privileges for role postgres revoke all on tables from anon, public;
alter default privileges for role postgres revoke all on sequences from anon, authenticated, public;
alter default privileges for role postgres revoke execute on functions from anon, public;
alter default privileges for role postgres in schema public revoke all on tables from anon, public;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, public;
alter default privileges for role postgres in schema public revoke execute on functions from anon, public;

-- Fail closed on unreviewed owner-bypass interfaces; never silently publish a partial fix.
do $$ begin
 if exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind in ('v','m')) then raise exception 'HOTFIX_VIEW_REVIEW_REQUIRED'; end if;
 if exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prosecdef and not exists(select 1 from unnest(array['public.app_current_member_id()','public.app_is_active_member()','public.app_is_admin()','public.app_member_group_ids()','public.app_can_access_trip(uuid)','public.app_can_read_member(uuid)','public.app_list_members()','public.app_claim_member_by_verified_email()','public.app_admin_update_member(uuid,text,text,uuid)','public.app_photo_object_shared(uuid)','public.app_storage_media_allowed(text,text,text,uuid,uuid)']) as a(signature) where p.oid=to_regprocedure(a.signature))
 and has_function_privilege('authenticated',p.oid,'EXECUTE')) then raise exception 'HOTFIX_RPC_REVIEW_REQUIRED'; end if;
end $$;

create or replace function public.app_current_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
 select case when count(*)=1 then (array_agg(m.id))[1] end
 from public.trip_members m where m.user_id=auth.uid()
$$;
create or replace function public.app_is_active_member() returns boolean
language sql stable security definer set search_path = '' as $$
 select public.app_current_member_id() is not null
$$;
create or replace function public.app_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.trip_members m where m.id=public.app_current_member_id() and m.role='admin')
$$;
create or replace function public.app_member_group_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
 select gm.group_id from public.group_members gm where gm.member_id=public.app_current_member_id()
$$;
create or replace function public.app_can_access_trip(trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.app_is_active_member() and exists(select 1 from public.trips t where t.id=trip
 and (public.app_is_admin() or t.group_id in (select public.app_member_group_ids())))
$$;
create or replace function public.app_can_read_member(member uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.app_is_active_member() and (public.app_is_admin() or member=public.app_current_member_id()
 or exists(select 1 from public.group_members gm where gm.member_id=member
 and gm.group_id in (select public.app_member_group_ids())))
$$;
-- Safe roster: PIN never returned; email only self/admin. No caller-supplied identity.
create or replace function public.app_list_members() returns table
(id uuid, real_name text, nickname text, role text, user_id uuid, email text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
 select m.id,m.real_name,m.nickname,m.role,m.user_id,
 case when public.app_is_admin() or m.id=public.app_current_member_id() then m.email end,m.created_at
 from public.trip_members m where public.app_can_read_member(m.id) order by m.created_at
$$;
create or replace function public.app_claim_member_by_verified_email() returns text
language plpgsql security definer set search_path = '' as $$
declare verified_email text; candidate uuid; n bigint;
begin
 if auth.uid() is null then return 'AUTH_REQUIRED'; end if;
 -- Serialize claims, including duplicate/parallel attempts. No data rewrite.
 lock table public.trip_members in share row exclusive mode;
 if exists(select 1 from public.trip_members m where m.user_id=auth.uid()) then return 'ALREADY_BOUND'; end if;
 -- Trust only the Google provider identity, never user metadata or auto-confirmed email signup.
 select lower(btrim(i.identity_data->>'email')) into verified_email
 from auth.identities i where i.user_id=auth.uid() and i.provider='google'
 and lower(i.identity_data->>'email_verified') = 'true'
 and nullif(btrim(i.identity_data->>'email'),'') is not null;
 if verified_email is null then return 'EMAIL_UNVERIFIED'; end if;
 select count(*),(array_agg(m.id))[1] into n,candidate from public.trip_members m
 where lower(btrim(m.email))=verified_email;
 if n=0 then return 'EMAIL_MISMATCH'; end if;
 if n<>1 then return 'EMAIL_AMBIGUOUS'; end if;
 if exists(select 1 from public.trip_members m where m.id=candidate and m.user_id is not null) then return 'MEMBER_BOUND'; end if;
 update public.trip_members set user_id=auth.uid() where id=candidate and user_id is null;
 return 'CLAIMED';
end $$;
-- Boolean-only global reference check, authorized using the requested photo's trip.
-- Conservative retention: original/thumbnail alias collisions never trigger object deletion.
create or replace function public.app_photo_object_shared(p_photo uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare photo public.trip_photos%rowtype; shared boolean;
begin
 select * into photo from public.trip_photos where id=p_photo;
 if not found or not public.app_can_access_trip(photo.trip_id) then
   raise exception 'PHOTO_FORBIDDEN' using errcode='42501';
 end if;
 if photo.storage_path is null then return false; end if;
 with references_expanded as (
   select p.id,p.storage_path as key from public.trip_photos p where p.storage_path is not null
   union all
   select p.id,regexp_replace(p.storage_path,'\.[^/.]+$','') || '_thumb.webp'
   from public.trip_photos p where p.storage_path is not null and p.storage_path !~* '\.(mp4|mov)$'
   union all
   -- objectReferenceKeys(thumbnail) aliases original extensions, including video and mixed case.
   select p.id,left(p.storage_path,length(p.storage_path)-length('_thumb.webp')) || '.' || e.ext
   from public.trip_photos p cross join unnest(array['webp','jpg','jpeg','png','gif','mp4','mov']) e(ext)
   where p.storage_path ~* '_thumb\.webp$'
 ), keys as (
   -- Compare extension case variants like objectReferenceKeys; path/base remain case sensitive.
   select id,regexp_replace(key,'\.[^/.]+$','') as base,lower(substring(key from '\.[^/.]+$')) as ext,key
   from references_expanded
 )
 select exists(select 1 from keys mine join keys other on other.id<>p_photo
   and (mine.key=other.key or (mine.base=other.base and mine.ext=other.ext))
   where mine.id=p_photo) into shared;
 return shared;
end $$;
-- Sensitive updates use this admin-only RPC. Email prep may also be done by owner SQL.
create or replace function public.app_admin_update_member(member uuid, new_email text, new_role text, new_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.app_is_admin() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
 if new_role is null or new_role not in ('admin','member') then raise exception 'INVALID_MEMBER_ROLE' using errcode='22023'; end if;
 new_email := lower(btrim(new_email));
 if new_email is not null and new_email='' then raise exception 'BLANK_MEMBER_EMAIL' using errcode='22023'; end if;
 lock table public.trip_members in share row exclusive mode;
 if new_user_id is not null and exists(select 1 from public.trip_members m where m.user_id=new_user_id and m.id<>member)
 then raise exception 'USER_ALREADY_BOUND' using errcode='23505'; end if;
 update public.trip_members set email=new_email,role=new_role,user_id=new_user_id where id=member;
end $$;
alter table public.groups enable row level security;
grant select,insert,update,delete on public.groups to authenticated;
drop policy if exists hotfix_allow_select on public.groups;
create policy hotfix_allow_select on public.groups for select to authenticated using (public.app_is_active_member() and (public.app_is_admin() or id in (select public.app_member_group_ids())));
drop policy if exists hotfix_guard_select on public.groups;
create policy hotfix_guard_select on public.groups as restrictive for select to authenticated using (public.app_is_active_member() and (public.app_is_admin() or id in (select public.app_member_group_ids())));
drop policy if exists hotfix_allow_insert on public.groups;
create policy hotfix_allow_insert on public.groups for insert to authenticated with check (public.app_is_admin());
drop policy if exists hotfix_guard_insert on public.groups;
create policy hotfix_guard_insert on public.groups as restrictive for insert to authenticated with check (public.app_is_admin());
drop policy if exists hotfix_allow_update on public.groups;
create policy hotfix_allow_update on public.groups for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());
drop policy if exists hotfix_guard_update on public.groups;
create policy hotfix_guard_update on public.groups as restrictive for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());
drop policy if exists hotfix_allow_delete on public.groups;
create policy hotfix_allow_delete on public.groups for delete to authenticated using (public.app_is_admin());
drop policy if exists hotfix_guard_delete on public.groups;
create policy hotfix_guard_delete on public.groups as restrictive for delete to authenticated using (public.app_is_admin());
alter table public.trips enable row level security;
grant select,insert,update,delete on public.trips to authenticated;
drop policy if exists hotfix_allow_select on public.trips;
create policy hotfix_allow_select on public.trips for select to authenticated using (public.app_is_active_member() and (public.app_is_admin() or group_id in (select public.app_member_group_ids())));
drop policy if exists hotfix_guard_select on public.trips;
create policy hotfix_guard_select on public.trips as restrictive for select to authenticated using (public.app_is_active_member() and (public.app_is_admin() or group_id in (select public.app_member_group_ids())));
drop policy if exists hotfix_allow_insert on public.trips;
create policy hotfix_allow_insert on public.trips for insert to authenticated with check (public.app_is_active_member() and (public.app_is_admin() or group_id in (select public.app_member_group_ids())));
drop policy if exists hotfix_guard_insert on public.trips;
create policy hotfix_guard_insert on public.trips as restrictive for insert to authenticated with check (public.app_is_active_member() and (public.app_is_admin() or group_id in (select public.app_member_group_ids())));
drop policy if exists hotfix_allow_update on public.trips;
create policy hotfix_allow_update on public.trips for update to authenticated using (public.app_can_access_trip(id)) with check (public.app_is_active_member() and (public.app_is_admin() or group_id in (select public.app_member_group_ids())));
drop policy if exists hotfix_guard_update on public.trips;
create policy hotfix_guard_update on public.trips as restrictive for update to authenticated using (public.app_can_access_trip(id)) with check (public.app_is_active_member() and (public.app_is_admin() or group_id in (select public.app_member_group_ids())));
drop policy if exists hotfix_allow_delete on public.trips;
create policy hotfix_allow_delete on public.trips for delete to authenticated using (public.app_can_access_trip(id));
drop policy if exists hotfix_guard_delete on public.trips;
create policy hotfix_guard_delete on public.trips as restrictive for delete to authenticated using (public.app_can_access_trip(id));
alter table public.trip_members enable row level security;
revoke all on public.trip_members from authenticated;
revoke all (id,real_name,nickname,pin,email,user_id,role,created_at) on public.trip_members from authenticated,anon,public;
grant select(id,real_name,nickname,user_id,role,created_at), update(nickname), insert, delete on public.trip_members to authenticated;
drop policy if exists hotfix_allow_select on public.trip_members;
create policy hotfix_allow_select on public.trip_members for select to authenticated using (public.app_can_read_member(id));
drop policy if exists hotfix_guard_select on public.trip_members;
create policy hotfix_guard_select on public.trip_members as restrictive for select to authenticated using (public.app_can_read_member(id));
drop policy if exists hotfix_allow_insert on public.trip_members;
create policy hotfix_allow_insert on public.trip_members for insert to authenticated with check (public.app_is_admin());
drop policy if exists hotfix_guard_insert on public.trip_members;
create policy hotfix_guard_insert on public.trip_members as restrictive for insert to authenticated with check (public.app_is_admin());
drop policy if exists hotfix_allow_update on public.trip_members;
create policy hotfix_allow_update on public.trip_members for update to authenticated using (public.app_is_active_member() and (public.app_is_admin() or id=public.app_current_member_id())) with check (public.app_is_active_member() and (public.app_is_admin() or id=public.app_current_member_id()));
drop policy if exists hotfix_guard_update on public.trip_members;
create policy hotfix_guard_update on public.trip_members as restrictive for update to authenticated using (public.app_is_active_member() and (public.app_is_admin() or id=public.app_current_member_id())) with check (public.app_is_active_member() and (public.app_is_admin() or id=public.app_current_member_id()));
drop policy if exists hotfix_allow_delete on public.trip_members;
create policy hotfix_allow_delete on public.trip_members for delete to authenticated using (public.app_is_admin());
drop policy if exists hotfix_guard_delete on public.trip_members;
create policy hotfix_guard_delete on public.trip_members as restrictive for delete to authenticated using (public.app_is_admin());
alter table public.group_members enable row level security;
grant select,insert,update,delete on public.group_members to authenticated;
drop policy if exists hotfix_allow_select on public.group_members;
create policy hotfix_allow_select on public.group_members for select to authenticated using (public.app_is_active_member() and (public.app_is_admin() or group_id in (select public.app_member_group_ids())));
drop policy if exists hotfix_guard_select on public.group_members;
create policy hotfix_guard_select on public.group_members as restrictive for select to authenticated using (public.app_is_active_member() and (public.app_is_admin() or group_id in (select public.app_member_group_ids())));
drop policy if exists hotfix_allow_insert on public.group_members;
create policy hotfix_allow_insert on public.group_members for insert to authenticated with check (public.app_is_admin());
drop policy if exists hotfix_guard_insert on public.group_members;
create policy hotfix_guard_insert on public.group_members as restrictive for insert to authenticated with check (public.app_is_admin());
drop policy if exists hotfix_allow_update on public.group_members;
create policy hotfix_allow_update on public.group_members for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());
drop policy if exists hotfix_guard_update on public.group_members;
create policy hotfix_guard_update on public.group_members as restrictive for update to authenticated using (public.app_is_admin()) with check (public.app_is_admin());
drop policy if exists hotfix_allow_delete on public.group_members;
create policy hotfix_allow_delete on public.group_members for delete to authenticated using (public.app_is_admin());
drop policy if exists hotfix_guard_delete on public.group_members;
create policy hotfix_guard_delete on public.group_members as restrictive for delete to authenticated using (public.app_is_admin());
alter table public.trip_itinerary enable row level security;
grant select,insert,update,delete on public.trip_itinerary to authenticated;
drop policy if exists hotfix_allow_all on public.trip_itinerary;
create policy hotfix_allow_all on public.trip_itinerary for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
drop policy if exists hotfix_guard_all on public.trip_itinerary;
create policy hotfix_guard_all on public.trip_itinerary as restrictive for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
alter table public.trip_accommodations enable row level security;
grant select,insert,update,delete on public.trip_accommodations to authenticated;
drop policy if exists hotfix_allow_all on public.trip_accommodations;
create policy hotfix_allow_all on public.trip_accommodations for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
drop policy if exists hotfix_guard_all on public.trip_accommodations;
create policy hotfix_guard_all on public.trip_accommodations as restrictive for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
-- A core rerun after the media batch must not downgrade its URL guard.
do $install_photo_guard$
begin
 if to_regprocedure('public.app_check_photo_reference()') is null then
  execute $definition$
create or replace function public.app_check_photo_reference()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 -- R6-1: WITH CHECK cannot compare OLD. Preserve legacy paths only when the
 -- media identity is unchanged; changing is_storage or trip_id must revalidate.
 if tg_op='INSERT' then
  if new.storage_path is not null and not (
   new.storage_path like 'trips/' || new.trip_id::text || '/%' or
   (new.is_storage is false and new.storage_path ~* '^https?://')
  ) then
   raise exception using errcode='42501', message='HOTFIX_PHOTO_PATH_INVALID';
  end if;
 elsif new.storage_path is distinct from old.storage_path or
       new.is_storage is distinct from old.is_storage or new.trip_id is distinct from old.trip_id then
  if new.storage_path is not null and not (
   new.storage_path like 'trips/' || new.trip_id::text || '/%' or
   (new.is_storage is false and new.storage_path ~* '^https?://')
  ) then
   raise exception using errcode='42501', message='HOTFIX_PHOTO_PATH_INVALID';
  end if;
 end if;
 return new;
end $$;
  $definition$;
 end if;
end $install_photo_guard$;
alter function public.app_check_photo_reference() owner to postgres;
revoke all on function public.app_check_photo_reference() from public,anon,authenticated;
drop trigger if exists hotfix_photo_reference on public.trip_photos;
create trigger hotfix_photo_reference before insert or update on public.trip_photos
 for each row execute function public.app_check_photo_reference();
alter table public.trip_photos enable row level security;
grant select,insert,update,delete on public.trip_photos to authenticated;
drop policy if exists hotfix_allow_all on public.trip_photos;
create policy hotfix_allow_all on public.trip_photos for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
drop policy if exists hotfix_guard_all on public.trip_photos;
create policy hotfix_guard_all on public.trip_photos as restrictive for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
alter table public.trip_member_ticket_status enable row level security;
grant select,insert,update,delete on public.trip_member_ticket_status to authenticated;
drop policy if exists hotfix_allow_all on public.trip_member_ticket_status;
create policy hotfix_allow_all on public.trip_member_ticket_status for all to authenticated using (exists(select 1 from public.trip_itinerary i where i.id=itinerary_id and public.app_can_access_trip(i.trip_id))) with check (exists(select 1 from public.trip_itinerary i where i.id=itinerary_id and public.app_can_access_trip(i.trip_id)));
drop policy if exists hotfix_guard_all on public.trip_member_ticket_status;
create policy hotfix_guard_all on public.trip_member_ticket_status as restrictive for all to authenticated using (exists(select 1 from public.trip_itinerary i where i.id=itinerary_id and public.app_can_access_trip(i.trip_id))) with check (exists(select 1 from public.trip_itinerary i where i.id=itinerary_id and public.app_can_access_trip(i.trip_id)));
alter table public.trip_expenses enable row level security;
grant select,insert,update,delete on public.trip_expenses to authenticated;
drop policy if exists hotfix_allow_all on public.trip_expenses;
create policy hotfix_allow_all on public.trip_expenses for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
drop policy if exists hotfix_guard_all on public.trip_expenses;
create policy hotfix_guard_all on public.trip_expenses as restrictive for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
alter table public.trip_bucket_list enable row level security;
grant select,insert,update,delete on public.trip_bucket_list to authenticated;
drop policy if exists hotfix_allow_all on public.trip_bucket_list;
create policy hotfix_allow_all on public.trip_bucket_list for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
drop policy if exists hotfix_guard_all on public.trip_bucket_list;
create policy hotfix_guard_all on public.trip_bucket_list as restrictive for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
alter table public.trip_memos enable row level security;
grant select,insert,update,delete on public.trip_memos to authenticated;
drop policy if exists hotfix_allow_all on public.trip_memos;
create policy hotfix_allow_all on public.trip_memos for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
drop policy if exists hotfix_guard_all on public.trip_memos;
create policy hotfix_guard_all on public.trip_memos as restrictive for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
alter table public.trip_journals enable row level security;
grant select,insert,update,delete on public.trip_journals to authenticated;
drop policy if exists hotfix_allow_all on public.trip_journals;
create policy hotfix_allow_all on public.trip_journals for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
drop policy if exists hotfix_guard_all on public.trip_journals;
create policy hotfix_guard_all on public.trip_journals as restrictive for all to authenticated using (public.app_can_access_trip(trip_id)) with check (public.app_can_access_trip(trip_id));
alter table public.wish_places enable row level security;
grant select,insert,update,delete on public.wish_places to authenticated;
drop policy if exists hotfix_allow_all on public.wish_places;
create policy hotfix_allow_all on public.wish_places for all to authenticated using (public.app_is_active_member() and (public.app_is_admin() or found_by=public.app_current_member_id())) with check (public.app_is_active_member() and (public.app_is_admin() or found_by=public.app_current_member_id()));
drop policy if exists hotfix_guard_all on public.wish_places;
create policy hotfix_guard_all on public.wish_places as restrictive for all to authenticated using (public.app_is_active_member() and (public.app_is_admin() or found_by=public.app_current_member_id())) with check (public.app_is_active_member() and (public.app_is_admin() or found_by=public.app_current_member_id()));
alter function public.app_current_member_id() owner to postgres;
revoke all on function public.app_current_member_id() from public,anon;
grant execute on function public.app_current_member_id() to authenticated;
alter function public.app_is_active_member() owner to postgres;
revoke all on function public.app_is_active_member() from public,anon;
grant execute on function public.app_is_active_member() to authenticated;
alter function public.app_is_admin() owner to postgres;
revoke all on function public.app_is_admin() from public,anon;
grant execute on function public.app_is_admin() to authenticated;
alter function public.app_member_group_ids() owner to postgres;
revoke all on function public.app_member_group_ids() from public,anon;
grant execute on function public.app_member_group_ids() to authenticated;
alter function public.app_can_access_trip(uuid) owner to postgres;
revoke all on function public.app_can_access_trip(uuid) from public,anon;
grant execute on function public.app_can_access_trip(uuid) to authenticated;
alter function public.app_can_read_member(uuid) owner to postgres;
revoke all on function public.app_can_read_member(uuid) from public,anon;
grant execute on function public.app_can_read_member(uuid) to authenticated;
alter function public.app_list_members() owner to postgres;
revoke all on function public.app_list_members() from public,anon;
grant execute on function public.app_list_members() to authenticated;
alter function public.app_claim_member_by_verified_email() owner to postgres;
revoke all on function public.app_claim_member_by_verified_email() from public,anon;
grant execute on function public.app_claim_member_by_verified_email() to authenticated;
alter function public.app_admin_update_member(uuid,text,text,uuid) owner to postgres;
revoke all on function public.app_admin_update_member(uuid,text,text,uuid) from public,anon;
grant execute on function public.app_admin_update_member(uuid,text,text,uuid) to authenticated;
alter function public.app_photo_object_shared(uuid) owner to postgres;
revoke all on function public.app_photo_object_shared(uuid) from public,anon;
grant execute on function public.app_photo_object_shared(uuid) to authenticated;
-- Explicit anonymous restrictive fence also survives accidental table re-grants.
do $$ declare t record; begin
 for t in select tablename from pg_tables where schemaname='public' loop
  execute format('drop policy if exists hotfix_guard_anon on public.%I',t.tablename);
  execute format('create policy hotfix_guard_anon on public.%I as restrictive for all to anon using(false) with check(false)',t.tablename);
 end loop;
end $$;
