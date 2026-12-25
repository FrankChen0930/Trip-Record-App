-- LOCAL rollback. Restore conservative Phase 1 expense writes; preserve author/state data for review.
begin;
-- Safety floor deliberately survives rollback: author immutability, lifecycle
-- fences, versioning, minimized facts, and photo ownership/audit are retained.
do $$ declare mode text; cmd text; expr text; begin
 foreach mode in array array['allow','guard'] loop
  foreach cmd in array array['insert','update','delete'] loop
   execute format('drop policy phase1_%s_%s on public.trip_expenses',mode,cmd);
   expr:='false';
   execute format('create policy phase1_%s_%s on public.trip_expenses %s for %s to authenticated %s',mode,cmd,
    case when mode='guard' then 'as restrictive' else '' end,cmd,
    case when cmd='insert' then 'with check ('||expr||')' when cmd='update' then 'using ('||expr||') with check ('||expr||')' else 'using ('||expr||')' end);
  end loop;
 end loop;
end $$;
-- Retain safety helpers and columns so dependent policies/RPCs remain fail closed.
commit;
