-- Restores the Phase 1 own-rows-only rule. Shared notes are kept but become unreadable to clients.
begin;
do $$ declare mode text; cmd text; expr text:='public.app_can_edit_trip(trip_id) and member_id=public.app_current_member_id()'; begin
 foreach mode in array array['allow','guard'] loop
  foreach cmd in array array['select','insert','update','delete'] loop
   execute format('drop policy if exists phase1_%s_%s on public.trip_memos',mode,cmd);
   execute format('create policy phase1_%s_%s on public.trip_memos %s for %s to authenticated %s',mode,cmd,case when mode='guard' then 'as restrictive' else '' end,cmd,
    case when cmd='insert' then 'with check ('||expr||')' when cmd='update' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
  end loop;
 end loop;
end $$;
commit;
