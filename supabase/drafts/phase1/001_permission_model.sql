-- DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA; DO NOT APPLY TO PRODUCTION
-- Offline inferred-baseline experiment only. NOT in supabase/migrations.
-- §7.2: reconcile catalog/grants/policies and verify backup/restore FIRST.
-- No production values. No blanket DROP POLICY; old permissive policies must be
-- individually reviewed before cutover. RESTRICTIVE fences below intersect old policies.
-- Unlike legacy p2b, authenticated users get NO role/binding/group mutation rights.
begin;
-- Reject unreviewed anon/PUBLIC permissive policies by name; never blanket-drop.
-- Catalog output is identifiers only, not policy expressions or application data.
do $$ declare unexpected text; begin
  select string_agg(format('%I.%I:%I',schemaname,tablename,policyname), ', ' order by tablename,policyname)
    into unexpected from pg_policies
    where schemaname='public' and permissive='PERMISSIVE'
      and roles && array['public','anon']::name[]
      and tablename in ('groups','group_members','trip_members','trips','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places');
  if unexpected is not null then raise exception 'phase1_unexpected_policies: %',unexpected; end if;
end $$;
-- NULL has no trustworthy provenance: it may be an orphaned PRIVATE memo.
-- No legacy row is assumed shared. Only a separately reviewed creation/history
-- mapping can promote a legacy row to shared; the default also protects future orphans.
-- ON DELETE SET NULL is safe because visibility is independent of the author FK.
alter table public.trip_memos add column visibility text not null default 'private'
  check (visibility in ('shared','private'));
create table public.platform_accounts (
  id uuid primary key references auth.users(id), suspended boolean not null default false
);
alter table public.trip_members
  add column platform_role text not null default 'member' check (platform_role in ('owner','member')),
  add column status text not null default 'unbound' check (status in ('unbound','active','suspended','archived'));
-- Stop on duplicate bindings; never merge people to satisfy the index.
create unique index phase1_account_binding_unique on public.trip_members(user_id) where user_id is not null;
alter table public.group_members
  add column group_role text not null default 'member' check (group_role in ('admin','member')),
  add column appointed_by_owner_id uuid references public.trip_members(id),
  add constraint phase1_admin_appointment check (group_role = 'member' or appointed_by_owner_id is not null);
alter table public.trips
  add column organizer_member_id uuid references public.trip_members(id),
  -- Historical unknown visibility is PRIVATE. New-trip service explicitly selects
  -- group_shared (the product default); this default never expands old exposure.
  add column visibility text not null default 'private' check (visibility in ('private','limited','group_shared')),
  add column lifecycle text not null default 'planning' check (lifecycle in ('planning','traveling','wrap_up','completed','archived')),
  add column manual_lifecycle text check (manual_lifecycle in ('wrap_up','completed','archived')),
  add column start_timezone text, add column end_timezone text,
  add column content_version bigint not null default 0,
  add column reopen_records jsonb not null default '[]'::jsonb;
create table public.trip_participants (
  trip_id uuid not null references public.trips(id), member_id uuid not null references public.trip_members(id),
  kind text not null check (kind in ('group_member','cross_group','one_off','unbound')),
  primary key (trip_id, member_id)
);
-- Organizer must be a participant at commit; legacy unknown organizers stay NULL and quarantined.
alter table public.trips add constraint phase1_organizer_participant
  foreign key (id, organizer_member_id) references public.trip_participants(trip_id,member_id) deferrable initially deferred;
create table public.invitations (
  id uuid primary key default gen_random_uuid(), name text not null default '',
  group_id uuid not null references public.groups(id), trip_id uuid references public.trips(id),
  target text not null check (target in ('group','group_trip','trip')),
  mode text not null default 'review' check (mode in ('quick','review','email_bound')),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  bound_email text, binding_member_id uuid references public.trip_members(id), existing_account_id uuid references auth.users(id), max_uses integer not null default 10 check (max_uses > 0),
  used_count integer not null default 0 check (used_count >= 0 and used_count <= max_uses),
  version bigint not null default 0 check (version >= 0),
  expires_at timestamptz not null default (now() + interval '7 days'), revoked_at timestamptz,
  created_by_member_id uuid not null references public.trip_members(id), note text not null default '',
  check ((target = 'group' and trip_id is null) or (target <> 'group' and trip_id is not null)),
  check (binding_member_id is null or mode='email_bound'),
  check (existing_account_id is null or target='trip'),
  check (mode <> 'email_bound' or (bound_email is not null and max_uses = 1))
);
create table public.invite_applications (
  id uuid primary key default gen_random_uuid(), invitation_id uuid not null references public.invitations(id),
  account_id uuid not null references auth.users(id), member_id uuid not null references public.trip_members(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired','withdrawn')),
  created_at timestamptz not null default now()
);
create unique index phase1_one_pending_application on public.invite_applications(invitation_id,account_id) where status='pending';
create table public.invitation_receipts (
  invitation_id uuid not null references public.invitations(id), account_id uuid not null references auth.users(id),
  member_id uuid not null references public.trip_members(id), primary key(invitation_id,account_id)
);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(), actor_member_id uuid references public.trip_members(id),
  target_type text not null, target_id uuid not null, action text not null, result text not null,
  at timestamptz not null default now(), metadata jsonb not null default '{}'::jsonb
  -- Metadata contains identifiers/outcome only, never raw tokens, emails, tickets or document contents.
);
create table public.maintenance_sessions (
  id uuid primary key default gen_random_uuid(), owner_account_id uuid not null references auth.users(id),
  reason text not null check (length(btrim(reason)) > 0), target_trip_id uuid not null references public.trips(id),
  scope text[] not null, read_only boolean not null default true, write_grants text[] not null default '{}',
  reauthenticated_at timestamptz not null, created_at timestamptz not null default now(), expires_at timestamptz not null, ended_at timestamptz,
  check (expires_at > created_at and reauthenticated_at <= created_at and reauthenticated_at >= created_at - interval '5 minutes')
);
create table public.mcp_grants (
  id uuid primary key default gen_random_uuid(), created_by_owner_id uuid not null references public.trip_members(id),
  account_id uuid not null references auth.users(id), trip_id uuid not null references public.trips(id),
  scopes text[] not null check (scopes <@ array['read_summary','read_planning','read_votes','add_draft','preview_import','apply_import']::text[]),
  revoked_at timestamptz, expires_at timestamptz
);
-- Published data is deliberately separate from legacy itinerary.notes/booking_url/drafts.
create table public.trip_shared_content (
  trip_id uuid primary key references public.trips(id), published_itinerary jsonb not null default '[]',
  places jsonb not null default '[]', map jsonb not null default '[]'
  -- Trusted projection writer must apply the TS field allowlist recursively; no raw row JSON.
);
create table public.private_documents (
  id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id),
  owner_member_id uuid not null references public.trip_members(id), object_key text not null
);
create table public.private_document_grants (
  document_id uuid not null references public.private_documents(id), member_id uuid not null references public.trip_members(id), primary key(document_id,member_id)
);
alter table public.trip_photos add column uploader_member_id uuid references public.trip_members(id),
  add column media_class text not null default 'unclassified' check (media_class in ('album','unclassified'));
alter table public.wish_places add column owner_member_id uuid references public.trip_members(id), add column group_id uuid references public.groups(id);
create table public.phase1_nickname_mapping (
  id uuid primary key default gen_random_uuid(), source_table text not null, source_row_id uuid not null,
  source_field text not null, legacy_display_snapshot text not null, member_id uuid references public.trip_members(id),
  resolution text not null default 'pending' check (resolution in ('pending','confirmed','ambiguous','unmatched')),
  unique(source_table,source_row_id,source_field,legacy_display_snapshot)
);
-- §7.2 backfill list: expenses.payer, expenses.participants[], split_details keys,
-- transfers/repayments, ticket_status.member_name. Preserve original snapshots,
-- zero amounts, departed members; duplicate nicknames/renames -> pending, NEVER merge.
-- Trip participants: per-trip tickets/expense evidence + explicit confirmation only.
-- NEVER INSERT ... SELECT all group_members as historical participants.
-- Unknown organizer/group/visibility/timezone, wish ownership and photo class -> quarantine.

create function public.is_platform_active() returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$
  select exists(select 1 from public.trip_members m join public.platform_accounts a on a.id=m.user_id
    where a.id=auth.uid() and not a.suspended and m.status='active')
$$;
create function public.is_trip_participant(p_trip uuid) returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$
  select public.is_platform_active() and exists(select 1 from public.trip_participants p join public.trip_members m on m.id=p.member_id
    where p.trip_id=p_trip and m.user_id=auth.uid())
$$;
create function public.is_group_admin(p_group uuid) returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$
  select public.is_platform_active() and exists(select 1 from public.trip_members m
    where m.user_id=auth.uid() and (m.platform_role='owner' or exists(select 1 from public.group_members g
      where g.group_id=p_group and g.member_id=m.id and g.group_role='admin' and g.appointed_by_owner_id is not null)))
$$;
create function public.can_view_trip(p_trip uuid) returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$
  select public.is_platform_active() and exists(select 1 from public.trips t where t.id=p_trip and
    (public.is_trip_participant(t.id) or (t.visibility in ('limited','group_shared') and exists(
      select 1 from public.group_members g join public.trip_members m on m.id=g.member_id where g.group_id=t.group_id and m.user_id=auth.uid()))))
$$;
create function public.phase1_in_group(p_group uuid) returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$
  select public.is_platform_active() and exists(select 1 from public.group_members g join public.trip_members m on m.id=g.member_id where g.group_id=p_group and m.user_id=auth.uid())
$$;
create function public.phase1_owns_member(p_member uuid) returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$ select public.is_platform_active() and exists(select 1 from public.trip_members m where m.id=p_member and m.user_id=auth.uid()) $$;
create function public.phase1_is_owner() returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$ select public.is_platform_active() and exists(select 1 from public.trip_members m where m.user_id=auth.uid() and m.platform_role='owner') $$;
-- Only this typed projection exposes limited/group_shared trip summary to spectators.
create function public.phase1_trip_summaries() returns table(id uuid,name text,cover_url text,start_date date,end_date date)
language sql stable security definer set search_path = pg_catalog, public as $$
  select t.id,t.name,t.cover_url,t.start_date,t.end_date from public.trips t where public.can_view_trip(t.id)
$$;
-- Consent, verified identity, approver, target, lifecycle and application checks happen
-- in a trusted server transaction before invoking this internal reservation primitive.
-- It has NO client EXECUTE grant. CAS and receipt are inseparable from relation writes.
create function public.phase1_reserve_invite(p_invite uuid,p_account uuid,p_member uuid,p_count integer,p_version bigint,p_now timestamptz)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  -- Lock first: concurrent repeats see committed receipts, revocation serializes too.
  perform 1 from public.invitations where id=p_invite for update;
  if exists(select 1 from public.invitation_receipts where invitation_id=p_invite and account_id=p_account) then return false; end if;
  update public.invitations set used_count=used_count+1,version=version+1
    where id=p_invite and used_count=p_count and version=p_version and used_count<max_uses and revoked_at is null and expires_at>p_now;
  if not found then return false; end if;
  insert into public.invitation_receipts(invitation_id,account_id,member_id) values(p_invite,p_account,p_member);
  return true;
end $$;
-- Deferred invariant makes a reserved group_trip seat impossible to commit with
-- just one relation, and review seats require an approved application.
create function public.phase1_check_invite_relations() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
declare i public.invitations%rowtype;
begin
  select * into strict i from public.invitations where id=new.invitation_id;
  if i.binding_member_id is not null and i.binding_member_id <> new.member_id then raise exception 'phase1_binding_target_mismatch'; end if;
  if i.existing_account_id is not null and (i.existing_account_id <> new.account_id or not exists(select 1 from public.trip_members m where m.id=new.member_id and m.user_id=new.account_id and m.status='active')) then raise exception 'phase1_existing_account_required'; end if;
  if i.target <> 'trip' and not exists(select 1 from public.group_members g where g.group_id=i.group_id and g.member_id=new.member_id) then
    raise exception 'phase1_missing_group_relation';
  end if;
  if i.target <> 'group' and not exists(select 1 from public.trip_participants p join public.trips t on t.id=p.trip_id where p.trip_id=i.trip_id and p.member_id=new.member_id and t.group_id=i.group_id) then
    raise exception 'phase1_missing_trip_relation';
  end if;
  if i.mode='review' and not exists(select 1 from public.invite_applications a where a.invitation_id=i.id and a.account_id=new.account_id and a.member_id=new.member_id and a.status='approved') then
    raise exception 'phase1_missing_approval';
  end if;
  if not exists(select 1 from public.trip_members m join public.platform_accounts a on a.id=m.user_id where m.id=new.member_id and m.user_id=new.account_id and m.status='active' and not a.suspended) then raise exception 'phase1_missing_account_binding'; end if;
  return new;
end $$;
revoke all on function public.phase1_check_invite_relations() from public,anon,authenticated;
create constraint trigger phase1_invite_atomic_relations after insert on public.invitation_receipts
  deferrable initially deferred for each row execute function public.phase1_check_invite_relations();
create function public.phase1_application_self(p_account uuid) returns boolean language sql stable security definer
set search_path=pg_catalog,public as $$
 select p_account=auth.uid() and not exists(select 1 from public.platform_accounts a where a.id=auth.uid() and a.suspended)
 and not exists(select 1 from public.trip_members m where m.user_id=auth.uid() and m.status in ('suspended','archived'))
$$;
revoke all on function public.phase1_application_self(uuid) from public,anon;
grant execute on function public.phase1_application_self(uuid) to authenticated;
revoke all on function public.phase1_reserve_invite(uuid,uuid,uuid,integer,bigint,timestamptz) from public,anon,authenticated;
-- Explicit helper grants; default PUBLIC function execute must not remain.
do $$ declare f text; begin
  foreach f in array array['is_platform_active()','is_trip_participant(uuid)','is_group_admin(uuid)','can_view_trip(uuid)','phase1_in_group(uuid)','phase1_owns_member(uuid)','phase1_is_owner()','phase1_trip_summaries()'] loop
    execute 'revoke all on function public.' || f || ' from public,anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
-- Every table has a restrictive read fence and a restrictive write fence. This
-- prevents unknown legacy permissive policies from re-opening these rows.
-- Authenticated mutations are deliberately default-denied until typed transactional
-- server writers have been reconciled, reviewed and exercised on local Supabase.
do $$ declare t text; col text; seq record; unexpected text; begin
  foreach t in array array['platform_accounts','groups','group_members','trip_members','trips','trip_participants','invitations','invite_applications','invitation_receipts','audit_logs','maintenance_sessions','mcp_grants','trip_shared_content','private_documents','private_document_grants','phase1_nickname_mapping','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    -- Table REVOKE does not revoke independently granted column privileges.
    for col in select attname from pg_attribute where attrelid=format('public.%I',t)::regclass and attnum>0 and not attisdropped loop
      execute format('revoke all (%I) on public.%I from public,anon,authenticated',col,t);
    end loop;
    for seq in select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      join pg_depend d on d.objid=c.oid and d.classid='pg_class'::regclass
      where c.relkind='S' and d.refobjid=format('public.%I',t)::regclass and d.deptype in ('a','i') loop
      execute format('revoke all on sequence %I.%I from public,anon,authenticated',seq.nspname,seq.relname);
      if has_sequence_privilege('anon',format('%I.%I',seq.nspname,seq.relname),'USAGE,SELECT,UPDATE')
        or has_sequence_privilege('authenticated',format('%I.%I',seq.nspname,seq.relname),'USAGE,SELECT,UPDATE') then
        raise exception 'phase1_unexpected_grants: sequence %.% (inherited client privileges)',seq.nspname,seq.relname;
      end if;
    end loop;
    -- Detect inherited ACLs that direct REVOKEs cannot remove. Stop for operator review.
    select string_agg(r||':'||p,', ') into unexpected
      from unnest(array['anon','authenticated']) r cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
      where has_table_privilege(r,format('public.%I',t),p)
        or (p in ('SELECT','INSERT','UPDATE','REFERENCES') and has_any_column_privilege(r,format('public.%I',t),p));
    if unexpected is not null then raise exception 'phase1_unexpected_grants: public.% %',t,unexpected; end if;
    execute format('create policy phase1_anon_deny on public.%I as restrictive for all to anon using(false) with check(false)',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy phase1_no_insert on public.%I as restrictive for insert to authenticated with check(false)',t);
    execute format('create policy phase1_no_update on public.%I as restrictive for update to authenticated using(false) with check(false)',t);
    execute format('create policy phase1_no_delete on public.%I as restrictive for delete to authenticated using(false)',t);
  end loop;
end $$;
-- Helper to install one restrictive fence AND corresponding permissive policy.
-- Called only during this draft transaction, then removed (no runtime dynamic SQL).
create function public.phase1_install_read(p_table text,p_predicate text) returns void language plpgsql as $$
begin
  execute format('create policy phase1_read_fence on public.%I as restrictive for select to authenticated using (%s)',p_table,p_predicate);
  execute format('create policy phase1_read on public.%I for select to authenticated using (%s)',p_table,p_predicate);
end $$;
select public.phase1_install_read('platform_accounts','public.is_platform_active() and id=auth.uid()');
select public.phase1_install_read('groups','public.phase1_in_group(id) or public.is_group_admin(id)');
select public.phase1_install_read('group_members','public.phase1_in_group(group_id) or public.is_group_admin(group_id)');
-- Even self rows include legacy PIN/email, so use a future minimal-profile RPC instead.
select public.phase1_install_read('trip_members','false');
select public.phase1_install_read('trips','public.is_trip_participant(id)');
select public.phase1_install_read('trip_participants','public.is_trip_participant(trip_id)');
select public.phase1_install_read('invitations','public.is_group_admin(group_id)');
-- Pending applicants may read only their own status through this table; no admission needed.
select public.phase1_install_read('invite_applications','public.phase1_application_self(account_id)');
-- Status-only RPC is required at integration: direct SELECT is column-limited below.
select public.phase1_install_read('invitation_receipts','public.is_platform_active() and account_id=auth.uid()');
select public.phase1_install_read('audit_logs','public.phase1_is_owner()');
select public.phase1_install_read('maintenance_sessions','public.phase1_is_owner() and owner_account_id=auth.uid()');
select public.phase1_install_read('mcp_grants','public.is_platform_active() and account_id=auth.uid()');
select public.phase1_install_read('trip_shared_content','public.is_trip_participant(trip_id) or (public.can_view_trip(trip_id) and exists(select 1 from public.phase1_trip_summaries() s where s.id=trip_id) and exists(select 1 from public.trips t where t.id=trip_id and t.visibility=''group_shared''))');
-- trips RLS deliberately hides spectators. A definer helper supplies only the boolean.
create function public.phase1_group_shared(p_trip uuid) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select public.can_view_trip(p_trip) and exists(select 1 from public.trips t where t.id=p_trip and t.visibility='group_shared')
$$;
revoke all on function public.phase1_group_shared(uuid) from public,anon;
grant execute on function public.phase1_group_shared(uuid) to authenticated;
-- Replace only this draft's own policies, never an existing product policy.
alter policy phase1_read_fence on public.trip_shared_content using(public.is_trip_participant(trip_id) or public.phase1_group_shared(trip_id));
alter policy phase1_read on public.trip_shared_content using(public.is_trip_participant(trip_id) or public.phase1_group_shared(trip_id));
select public.phase1_install_read('private_documents','public.is_trip_participant(trip_id) and (public.phase1_owns_member(owner_member_id) or exists(select 1 from public.private_document_grants g where g.document_id=id and public.phase1_owns_member(g.member_id)))');
select public.phase1_install_read('private_document_grants','public.phase1_owns_member(member_id)');
select public.phase1_install_read('phase1_nickname_mapping','false');
select public.phase1_install_read('trip_itinerary','public.is_trip_participant(trip_id)');
select public.phase1_install_read('trip_accommodations','false'); -- booking URLs/notes await field split
select public.phase1_install_read('trip_photos','media_class=''album'' and (public.is_trip_participant(trip_id) or public.phase1_group_shared(trip_id))');
select public.phase1_install_read('trip_member_ticket_status','false'); -- nickname -> fixed ID + private doc grants first
select public.phase1_install_read('trip_expenses','public.is_trip_participant(trip_id)');
select public.phase1_install_read('trip_bucket_list','public.is_trip_participant(trip_id)');
select public.phase1_install_read('trip_memos','public.is_trip_participant(trip_id) and (visibility=''shared'' or (visibility=''private'' and public.phase1_owns_member(member_id)))');
select public.phase1_install_read('trip_journals','public.is_trip_participant(trip_id)');
select public.phase1_install_read('wish_places','public.is_platform_active() and (public.phase1_owns_member(owner_member_id) or public.phase1_in_group(group_id))');
drop function public.phase1_install_read(text,text);
revoke select on public.invite_applications from authenticated;
grant select(id,status,created_at) on public.invite_applications to authenticated;
-- Storage/R2: private objects; scoped short-lived signed URLs only after current
-- authorization + object/trip/owner/classification checks. Thumbnails/covers too.
-- Existing public cover URLs MUST be replaced with controlled references before
-- exposing summaries. Revocation prevents new URLs, not downloaded copies.
-- Maintenance never grants broad RLS bypass. A human-only service checks the TS
-- session action/target/reauth/expiry and appends audit events in the same transaction.
-- MCP cannot access this service; grant intersection is rechecked on preview/apply/retry.
-- Rollback: before COMMIT use ROLLBACK. After a rehearsed cutover, disable affected
-- writes, restore verified isolated snapshot + ID mappings, verify balances/objects/
-- authorizations. Keep new audit/receipt evidence; do not DROP tables with data,
-- restore PIN login, public media or old permissive policies as a rollback shortcut.
commit;
