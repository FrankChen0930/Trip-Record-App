-- Production copy. Source: supabase/phase4/20261226000010_shared_memos.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- Layer C additive DRAFT / LOCAL ONLY. Spec §1.2 line "編輯行程、備選、共用筆記": organizer and
-- participants may edit shared notes (member_id is null); a personal list stays with its member.
-- Phase 1 limited every row to its own member, so the shared tab refused all writes.

do $$ declare mode text; cmd text; expr text:='public.app_can_edit_trip(trip_id) and (member_id is null or member_id=public.app_current_member_id())'; begin
 foreach mode in array array['allow','guard'] loop
  foreach cmd in array array['select','insert','update','delete'] loop
   execute format('drop policy if exists phase1_%s_%s on public.trip_memos',mode,cmd);
   execute format('create policy phase1_%s_%s on public.trip_memos %s for %s to authenticated %s',mode,cmd,case when mode='guard' then 'as restrictive' else '' end,cmd,
    case when cmd='insert' then 'with check ('||expr||')' when cmd='update' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
  end loop;
 end loop;
end $$;
-- Import ledgers follow their trip; otherwise a trip that ever imported can never be deleted.
alter table app_import.batches drop constraint batches_trip_fkey, add constraint batches_trip_fkey foreign key(trip) references public.trips(id) on delete cascade;
alter table app_import.previews drop constraint previews_trip_fkey, add constraint previews_trip_fkey foreign key(trip) references public.trips(id) on delete cascade;
alter table app_import.changes drop constraint changes_batch_fkey, add constraint changes_batch_fkey foreign key(batch) references app_import.batches(id) on delete cascade;
alter table public.import_sources drop constraint import_sources_trip_id_fkey, add constraint import_sources_trip_id_fkey foreign key(trip_id) references public.trips(id) on delete cascade;
