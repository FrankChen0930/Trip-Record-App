-- GENERATED from supabase/seed.sql sha256=c68513d0e698f1c24b31a99e785f0fd43e30e1bcaf5aef6b4817bab56263783f; regenerate with scripts/staging/generate-seed.mjs
-- STAGING ONLY. Synthetic Auth users do not enable Google OAuth login. Seed BEFORE Phase 1 snapshot.
-- SYNTHETIC ONLY. Fixed UUIDs/timestamps; no real accounts, media, PINs or production IDs.

-- Safe to reapply to this local fixture (ON CONFLICT DO NOTHING). No password login seeded.

begin;
do $$ begin if to_regclass('app_phase1.state') is not null then raise exception 'SEED_BEFORE_PHASE1_REQUIRED'; end if; end $$;

insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, email_confirmed_at) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000000', 'authenticated', 'authenticated', 'admin@example.test', '{"provider": "email", "providers": ["email"]}'::jsonb, '{"synthetic": true}'::jsonb, '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000000', 'authenticated', 'authenticated', 'alpha@example.test', '{"provider": "email", "providers": ["email"]}'::jsonb, '{"synthetic": true}'::jsonb, '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.groups (id, name, color, icon, created_at) values
  ('00000000-0000-4000-8000-000000000010', 'Synthetic Circle Alpha', '#3b82f6', '🧪', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000011', 'Synthetic Circle Beta', '#f97316', '🧪', '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.trip_members (id, real_name, nickname, pin, email, user_id, role, created_at) values
  ('00000000-0000-4000-8000-000000000020', 'Synthetic Admin', 'FixtureAdmin', null, 'admin@example.test', '00000000-0000-4000-8000-000000000001', 'admin', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000021', 'Synthetic Alpha', 'FixtureAlpha', null, 'alpha@example.test', '00000000-0000-4000-8000-000000000002', 'member', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000022', 'Synthetic Beta', 'FixtureBeta', null, null, null, 'member', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000023', 'Synthetic Shared', 'FixtureShared', null, null, null, 'member', '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.group_members (id, group_id, member_id) values
  ('00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000020'),
  ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000021'),
  ('00000000-0000-4000-8000-000000000032', '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000022'),
  ('00000000-0000-4000-8000-000000000033', '00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000023'),
  ('00000000-0000-4000-8000-000000000034', '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000023')
on conflict do nothing;

insert into public.trips (id, name, start_date, end_date, cover_url, group_id, default_transport, created_at) values
  ('00000000-0000-4000-8000-000000000040', 'Synthetic Taiwan history', '2026-04-01', '2026-04-03', null, '00000000-0000-4000-8000-000000000010', '機車', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000041', 'Synthetic Korea January', '2027-01-15', '2027-01-18', null, '00000000-0000-4000-8000-000000000011', '大眾運輸', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000042', 'Synthetic past weekend', '2025-11-01', '2025-11-02', null, '00000000-0000-4000-8000-000000000010', '汽車', '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.trip_itinerary (id, trip_id, day, start_time, end_time, location, transport_type, item_type, note, map_url, lat, lng, place_id, opening_hours) values
  ('00000000-0000-4000-8000-000000000050', '00000000-0000-4000-8000-000000000040', 1, '09:00', '10:00', 'Synthetic Taiwan park', '機車', 'activity', 'Synthetic spot', 'https://example.test/park', 22.6, 120.3, null, '{"weekdayDescriptions": []}'::jsonb),
  ('00000000-0000-4000-8000-000000000051', '00000000-0000-4000-8000-000000000041', 1, '10:00', '11:00', 'Synthetic Korea rail ticket', '大眾運輸', 'ticket', 'No real booking reference', 'https://example.test/ticket', 37.55, 126.97, null, null),
  ('00000000-0000-4000-8000-000000000052', '00000000-0000-4000-8000-000000000041', 1, '12:00', '13:00', 'Synthetic Korea restaurant', '步行', 'activity', 'Restaurant represented as an activity', 'https://example.test/food', 37.56, 126.98, null, '{"weekdayDescriptions": ["Friday: 12:00-20:00"]}'::jsonb),
  ('00000000-0000-4000-8000-000000000053', '00000000-0000-4000-8000-000000000041', 2, '09:00', '11:00', 'Synthetic Korea museum', '步行', 'activity', 'Synthetic attraction', null, 37.57, 126.99, null, null),
  ('00000000-0000-4000-8000-000000000054', '00000000-0000-4000-8000-000000000042', 1, '14:00', '15:00', 'Synthetic past cafe', '汽車', 'activity', 'Historical fixture', null, null, null, null, null)
on conflict do nothing;

insert into public.trip_accommodations (id, trip_id, day, name, map_url, booking_url, check_in, check_out, note, created_at) values
  ('00000000-0000-4000-8000-000000000060', '00000000-0000-4000-8000-000000000040', 1, 'Synthetic Taiwan inn', 'https://example.test/map', 'https://example.test/stay', '15:00', '11:00', 'No actual reservation', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-000000000041', 1, 'Synthetic Korea hotel', 'https://example.test/map', 'https://example.test/stay', '15:00', '11:00', 'Fixture only', '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.trip_member_ticket_status (id, itinerary_id, member_name, ticket_link, is_ready) values
  ('00000000-0000-4000-8000-000000000070', '00000000-0000-4000-8000-000000000051', 'FixtureBeta', 'https://example.test/claim', true),
  ('00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000051', 'FixtureShared', null, false)
on conflict do nothing;

insert into public.trip_expenses (id, trip_id, item_name, amount, payer, participants, split_type, split_details, is_transfer, created_at) values
  ('00000000-0000-4000-8000-000000000080', '00000000-0000-4000-8000-000000000040', 'Synthetic equal lunch', 600, 'FixtureAlpha', array['FixtureAlpha','FixtureShared']::text[], 'equal', null, false, '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000081', '00000000-0000-4000-8000-000000000041', 'Synthetic custom dinner', 900, 'FixtureShared', array['FixtureBeta','FixtureShared']::text[], 'custom', '{"FixtureBeta": 300, "FixtureShared": 600}'::jsonb, false, '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000082', '00000000-0000-4000-8000-000000000041', 'Synthetic repayment', 300, 'FixtureBeta', array['FixtureShared']::text[], 'equal', null, true, '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.trip_bucket_list (id, trip_id, category, title, note, link, price, lat, lng, place_id, address, rating, created_at) values
  ('00000000-0000-4000-8000-000000000090', '00000000-0000-4000-8000-000000000041', 'attraction', 'Synthetic palace', 'Fixture spot', 'https://example.test/place', 100, 37.58, 126.97, null, 'Synthetic address', 4.5, '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000041', 'accommodation', 'Synthetic alternative hotel', 'Fixture stay', 'https://example.test/hotel', 1000, null, null, null, null, null, '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000041', 'note', 'Synthetic packing research', 'No future product fields', 'https://example.test/note', null, null, null, null, null, null, '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.wish_places (id, title, place_id, lat, lng, address, rating, found_by, source_type, source_url, note, expires_at, business_status, status_checked_at, created_at) values
  ('00000000-0000-4000-8000-000000000100', 'Synthetic Korea wish', null, 37.56, 126.98, 'Synthetic address', 4.2, '00000000-0000-4000-8000-000000000022', 'friend', 'https://example.test/wish', 'Synthetic global wish', '2027-02-01', 'OPERATIONAL', '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000101', 'Synthetic Taiwan wish', null, null, null, null, null, '00000000-0000-4000-8000-000000000021', 'visited', null, 'Shared global list', null, null, null, '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.trip_memos (id, trip_id, member_id, title, content, is_checked, type, sort_order, created_at) values
  ('00000000-0000-4000-8000-000000000110', '00000000-0000-4000-8000-000000000041', null, '', 'Synthetic shared memo', false, 'text', 0, '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000111', '00000000-0000-4000-8000-000000000041', '00000000-0000-4000-8000-000000000022', '', 'Synthetic member memo', false, 'text', 1, '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000112', '00000000-0000-4000-8000-000000000041', null, '', 'Synthetic packing todo', true, 'todo', 2, '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.trip_journals (id, trip_id, day, content, created_at, updated_at) values
  ('00000000-0000-4000-8000-000000000120', '00000000-0000-4000-8000-000000000040', 1, 'Synthetic Taiwan memory', '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000121', '00000000-0000-4000-8000-000000000041', 1, 'Synthetic Korea planning journal', '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z')
on conflict do nothing;

insert into public.trip_photos (id, trip_id, day, url, storage_path, is_storage, created_at) values
  ('00000000-0000-4000-8000-000000000130', '00000000-0000-4000-8000-000000000040', 1, '', 'trips/00000000-0000-4000-8000-000000000040/day1/00000000-0000-4000-8000-000000000140.webp', true, '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000131', '00000000-0000-4000-8000-000000000041', 1, '', 'trips/00000000-0000-4000-8000-000000000041/day1/00000000-0000-4000-8000-000000000141.webp', true, '2026-12-24T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000132', '00000000-0000-4000-8000-000000000042', 0, '', 'trips/00000000-0000-4000-8000-000000000042/day0/00000000-0000-4000-8000-000000000142.webp', true, '2026-12-24T00:00:00Z')
on conflict do nothing;

update public.trip_members set email='beta@example.test' where id='00000000-0000-4000-8000-000000000022' and user_id is null;
update public.trip_members set email='shared@example.test' where id='00000000-0000-4000-8000-000000000023' and user_id is null;
commit;
