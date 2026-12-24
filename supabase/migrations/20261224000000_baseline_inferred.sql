-- INFERRED, NOT VERIFIED AGAINST PRODUCTION. LOCAL RECONSTRUCTION ONLY.
-- Replace with a reviewed pg_dump-based baseline once a real schema dump is available.
-- Sources: audit-2026-12-24 evidence/worker-reports/D_database.md (authoritative
-- confidence ledger), app/DATABASE.md, lib/types.ts, feature APIs, legacy p2a/p5/p7/p8/p9/p10.
-- M = migration DDL/high; D = document SQL/medium; C = code inference/medium or low.
-- Assumptions (all deviations/unknowns are intentional, NOT production claims):
-- 1. Seven original base tables lack DDL. Their UUID PKs are inferred (D/C);
--    gen_random_uuid() defaults are local conveniences, not known production defaults.
-- 2. Original columns remain nullable unless explicit DDL says otherwise; TS required
--    properties do NOT establish DB NOT NULL. Unknown created_at types use timestamptz
--    and now() defaults locally (trips/members/photos/accommodations/expenses).
-- 3. Logical trip_id FKs on itinerary/accommodations/photos/expenses and the ticket
--    itinerary_id FK are inferred as NO ACTION (no unproven cascade behavior).
-- 4. trip_members.trip_id is NOT included: only one stale memo query uses it (C/low).
--    That existing query can fail locally; no invented per-trip membership model.
-- 5. trip_memos.title is nullable text; trip_expenses.is_transfer nullable boolean
--    with NO default (C/medium). No false default is asserted.
-- 6. Ticket UNIQUE(itinerary_id,member_name) inferred from required onConflict API (C).
-- 7. uuid_generate_v4() memo default replaced by gen_random_uuid() locally to avoid
--    uuid-ossp extension dependency; same UUID-v4 purpose, not literal production DDL.
-- 8. Documented groups/journals/bucket/memos DDL preserved otherwise (D), including
--    nullable FK columns, defaults and delete actions. p7 wish_places DDL is M/high.
-- 9. p9 data rewrites are NOT included. No real member/group UUIDs or data copied.
-- 10. No speculative nickname/user_id/place_id/storage_path/accommodation uniques,
--     day/time/amount constraints, additional indexes, grants, policies or triggers.
--     Actual production grants/indexes/triggers/policies remain unknown.
-- 11. RLS remains DISABLED by CREATE TABLE defaults, per documented current state.
--     p2b is excluded. This is a DATA SHAPE fixture, NOT an authorization boundary.
-- auth.users is supplied by Supabase; tests bootstrap a separate minimal auth stub.

create table public.groups (
  id uuid primary key default gen_random_uuid(), name text not null,
  color text default '#3b82f6', icon text default '👥', created_at timestamptz default now()
);
create table public.trips (
  id uuid primary key default gen_random_uuid(), name text, start_date date, end_date date,
  cover_url text, group_id uuid references public.groups(id),
  default_transport text not null default '機車', created_at timestamptz default now()
);
create table public.trip_members (
  id uuid primary key default gen_random_uuid(), real_name text, nickname text, pin text,
  email text, user_id uuid references auth.users(id),
  role text not null default 'member' check (role in ('admin', 'member')),
  created_at timestamptz default now()
);
create unique index trip_members_email_unique on public.trip_members(lower(email)) where email is not null;
create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.groups(id) on delete cascade,
  member_id uuid references public.trip_members(id) on delete cascade,
  unique(group_id, member_id)
);
create table public.trip_itinerary (
  id uuid primary key default gen_random_uuid(), trip_id uuid references public.trips(id),
  day int4, start_time time, end_time time, location text, transport_type text,
  item_type text, note text, map_url text, lat double precision, lng double precision,
  place_id text, opening_hours jsonb
);
create table public.trip_accommodations (
  id uuid primary key default gen_random_uuid(), trip_id uuid references public.trips(id),
  day int4, name text, map_url text, booking_url text, check_in time, check_out time,
  note text, created_at timestamptz default now()
);
create table public.trip_photos (
  id uuid primary key default gen_random_uuid(), trip_id uuid references public.trips(id),
  day int4, url text, storage_path text, is_storage boolean, created_at timestamptz default now()
);
create table public.trip_member_ticket_status (
  id uuid primary key default gen_random_uuid(), itinerary_id uuid references public.trip_itinerary(id),
  member_name text, ticket_link text, is_ready boolean, unique(itinerary_id, member_name)
);
create table public.trip_expenses (
  id uuid primary key default gen_random_uuid(), trip_id uuid references public.trips(id),
  item_name text, amount numeric, payer text, participants text[],
  split_type text default 'equal', split_details jsonb, is_transfer boolean,
  created_at timestamptz default now()
);
create table public.trip_bucket_list (
  id uuid primary key default gen_random_uuid(), trip_id uuid references public.trips(id) on delete cascade,
  category text check (category in ('accommodation', 'attraction', 'note')), title text not null,
  note text, link text, price numeric,
  created_at timestamptz not null default timezone('utc'::text, now()),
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
