-- Restore 08 exactly; receipts and legacy preview remain intact.
begin;
create or replace function public.app_mates_tidy(p_trip uuid,p_preview jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare receipt app_mates.tidy_receipts; r jsonb; ids jsonb:='[]'; source jsonb; iid uuid; begin
 perform app_mates.assert_participant(p_trip,true);
 if p_request is null or p_preview is null or jsonb_typeof(p_preview)<>'array' then raise exception 'MATES_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_trip::text,606));
 select * into receipt from app_mates.tidy_receipts where trip_id=p_trip and actor=public.app_current_member_id() and request_id=p_request;
 if found then
 if receipt.preview<>p_preview then raise exception 'MATES_REPLAY_MISMATCH'; end if;
 return receipt.result;
 end if;
 perform id from public.flight_segments where trip_id=p_trip order by id for update;
 perform id from public.lodging_stays where trip_id=p_trip order by id for update;
 if app_mates.tidy_rows(p_trip)<>p_preview then raise exception 'MATES_CONFLICT' using errcode='40001'; end if;
 for r in select value from jsonb_array_elements(p_preview) loop
 if r->>'kind'='flight' then select to_jsonb(f) into source from public.flight_segments f where id=(r->>'source_id')::uuid and trip_id=p_trip;
 else select to_jsonb(l) into source from public.lodging_stays l where id=(r->>'source_id')::uuid and trip_id=p_trip; end if;
 iid:=app_mates.sync_source(r->>'kind',source);
 ids:=ids||jsonb_build_array(iid);
 end loop;
 insert into app_mates.tidy_receipts values(p_trip,public.app_current_member_id(),p_request,p_preview,jsonb_build_object('item_ids',ids));
 return jsonb_build_object('item_ids',ids);
end $$;
drop function if exists public.app_mates_tidy_preview_v2(uuid);
drop function if exists app_mates.tidy_digest(uuid,jsonb);
notify pgrst,'reload schema';
commit;
