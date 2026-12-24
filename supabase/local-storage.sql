-- LOCAL Supabase only; not part of the application baseline or PGlite chain.
insert into storage.buckets (id, name, public) values ('trip-covers', 'trip-covers', true)
on conflict (id) do nothing;
-- Production Storage policies are unknown. No policy/RLS changes in Phase 0.
