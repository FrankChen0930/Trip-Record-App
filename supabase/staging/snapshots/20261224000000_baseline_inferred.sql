-- 8 tables reconciled with owner metadata 2026-12-25; 5 by fingerprint; local-only
-- Local reconstruction, never apply to production. Ordinal gaps are not reconstructed.
-- auth/extension schemas supplied by the isolated bootstrap. No production row data.
create table public.groups (
  id uuid primary key default gen_random_uuid(), name text not null,
  color text default '#3b82f6', icon text default '👥', created_at timestamptz default now()
);
create table public.trips (
 id uuid primary key default gen_random_uuid(), name text not null, start_date date, end_date date,
 cover_url text, created_at timestamptz default now(), is_multi_day boolean default true,
 default_transport text default '機車', group_id uuid references public.groups(id)
);
create table public.trip_members (
 id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
 real_name text, nickname text, pin text, email text, user_id uuid references auth.users(id),
 role text not null default 'member' check (role in ('admin','member'))
);
create unique index trip_members_email_unique on public.trip_members(lower(email)) where email is not null;
create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.groups(id) on delete cascade,
  member_id uuid references public.trip_members(id) on delete cascade,
  unique(group_id, member_id)
);
create table public.trip_itinerary (
 id uuid primary key default gen_random_uuid(), day integer not null, location text not null,
 note text, created_at timestamptz default now(), link text,
 trip_id uuid not null references public.trips(id) on delete cascade,
 start_time time, transport_type text, end_time time, item_type text default 'activity',
 phone_number text, map_url text, lat double precision, lng double precision, place_id text, opening_hours jsonb
);
create table public.trip_accommodations (
 id uuid primary key default extensions.uuid_generate_v4(), trip_id uuid references public.trips(id) on delete cascade,
 day integer not null, name text not null, map_url text, booking_url text, note text,
 created_at timestamptz default now(), check_in time, check_out time, unique(trip_id,day)
);
create table public.trip_photos (
 id uuid primary key default gen_random_uuid(), trip_id uuid references public.trips(id) on delete cascade,
 day integer not null, url text not null, caption text, is_storage boolean default false,
 created_at timestamptz default now(), storage_path text
);
create table public.trip_member_ticket_status (
 id uuid primary key default gen_random_uuid(), itinerary_id uuid references public.trip_itinerary(id) on delete cascade,
 member_name text not null, is_ready boolean default false, updated_at timestamptz default now(), ticket_link text
);
create table public.trip_expenses (
 id uuid primary key default gen_random_uuid(), item_name text not null, amount numeric not null,
 payer text not null, participants text[] not null, created_at timestamptz default now(),
 trip_id uuid references public.trips(id) on delete cascade, split_type text default 'equal',
 split_details jsonb, is_transfer boolean default false
);
create table public.trip_bucket_list (
  id uuid primary key default gen_random_uuid(), trip_id uuid references public.trips(id) on delete cascade,
  category text not null, title text not null,
  price numeric, link text, note text,
  created_at timestamptz default now(),
  lat double precision, lng double precision, place_id text, address text, rating numeric
);
create table public.trip_memos (
  id uuid primary key default gen_random_uuid(), trip_id uuid references public.trips(id) on delete cascade,
  member_id uuid references public.trip_members(id) on delete set null, title text,
  content text not null, is_checked boolean default false, type varchar(20) default 'text',
  sort_order integer default 0, created_at timestamptz default now()
);
create table public.trip_journals (
  id uuid primary key default gen_random_uuid(), trip_id uuid references public.trips(id) on delete cascade,
  day int4 not null, content text not null, created_at timestamptz default now(),
  updated_at timestamptz default now(), unique(trip_id, day)
);
create table public.wish_places (
  id uuid primary key default gen_random_uuid(), title text not null, place_id text,
  lat double precision, lng double precision, address text, rating numeric,
  found_by uuid references public.trip_members(id) on delete set null,
  source_type text default 'other' check (source_type in ('instagram', 'youtube', 'friend', 'visited', 'other')),
  source_url text, note text, expires_at date, business_status text,
  status_checked_at timestamptz, created_at timestamptz default now()
);

create policy trip_expenses on public.trip_expenses as permissive for all to anon using (true) with check (true);

create policy trip_itinerary on public.trip_itinerary as permissive for all to anon using (true) with check (true);

create policy trip_member_ticket_status on public.trip_member_ticket_status as permissive for all to anon using (true) with check (true);

create policy trip_members on public.trip_members as permissive for all to anon using (true) with check (true);

create policy trip_photos on public.trip_photos as permissive for all to anon using (true) with check (true);

create policy trips on public.trips as permissive for all to anon using (true) with check (true);
