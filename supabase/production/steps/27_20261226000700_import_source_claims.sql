-- Production copy. Source: supabase/phase4/20261226000700_import_source_claims.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- C01: derive only applied claims from the immutable request ledger.
-- FIELD_CONFLICT aborts the existing apply transaction before sources are stored.
-- Do not turn rejected previews into committed claims or weaken undo/CAS protections.

create or replace function public.app_candidate_source_claims(p_trip uuid,p_candidate uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.trip_bucket_list; result jsonb; begin
 perform app_phase1.require_operations();
 if not coalesce(public.app_is_active_member() and public.app_trip_role(p_trip) in ('organizer','participant'),false)
 or not exists(select 1 from app_import.state where enabled) then raise exception 'IMPORT_FORBIDDEN' using errcode='42501';end if;
 select * into c from public.trip_bucket_list where id=p_candidate and trip_id=p_trip and deleted_at is null;
 if not found then return '[]';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'source',s.source,
  'recorded',coalesce(i.item->'payload' ? (s.source->>'field'),false),
  'claimedValue',i.item->'payload'->(s.source->>'field'),
  'adoptedValue',app_import.payload(c)->(s.source->>'field')) order by s.id),'[]') into result
 from public.import_sources s
 left join app_import.batches b on b.id=s.batch_id and b.trip=s.trip_id and b.actor=s.author
 left join lateral (
  select value item from jsonb_array_elements(b.content->'items')
  where value->>'client_ref'=s.client_ref
  and exists(select 1 from app_import.changes ch where ch.batch=b.id and ch.target=s.target_id and not ch.undone)
 ) i on true
 where s.trip_id=p_trip and s.target_id=p_candidate
 and (s.author=auth.uid() or s.source->>'visibility' in ('public','trip')
 or (s.source->>'visibility'='group' and exists(select 1 from public.trips t where t.id=s.trip_id and t.group_id in(select public.app_member_group_ids()))));
 return result;
end $$;
revoke all on function public.app_candidate_source_claims(uuid,uuid) from public,anon,authenticated;
grant execute on function public.app_candidate_source_claims(uuid,uuid) to authenticated;
