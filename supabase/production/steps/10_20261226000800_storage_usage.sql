-- Production copy. Source: supabase/phase1/20261226000800_storage_usage.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- DRAFT — not reconciled with production schema (see docs/database/SCHEMA.md)
-- No speculative size column. Metadata capacity is unknown; no provider calls or quota enforcement.

create or replace function public.app_storage_usage_rows() returns jsonb language plpgsql security definer set search_path='' as $$ begin
 perform app_phase1.require_operations();
 if not public.app_is_admin() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 perform app_phase1.audit('usage.read','platform',null);
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'tripId',p.trip_id,'groupId',t.group_id,'isStorage',p.is_storage,'storagePath',p.storage_path)) from public.trip_photos p join public.trips t on t.id=p.trip_id),'[]');
end $$;
revoke all on function public.app_storage_usage_rows() from public,anon,authenticated;
grant execute on function public.app_storage_usage_rows() to authenticated;
