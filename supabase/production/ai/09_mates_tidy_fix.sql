-- Incremental 08 hardening. Legacy array RPCs retain their exact conflict check.
-- New clients return an opaque server snapshot token, avoiding JSON display-data
-- round trips. No permission, lock order, source sharing or receipt semantics change.
begin;
create or replace function app_mates.tidy_digest(p_trip uuid,p_rows jsonb) returns text
language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_object('v',1,'trip',p_trip,'rows',p_rows)::text,'UTF8')),'hex')
$$;
revoke all on function app_mates.tidy_digest(uuid,jsonb) from public,anon,authenticated;
create or replace function public.app_mates_tidy_preview_v2(p_trip uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare rows jsonb; begin
 perform app_mates.assert_participant(p_trip);
 rows:=app_mates.tidy_rows(p_trip);
 return jsonb_build_object('rows',rows,'token',app_mates.tidy_digest(p_trip,rows));
end $$;
revoke all on function public.app_mates_tidy_preview_v2(uuid) from public,anon;
grant execute on function public.app_mates_tidy_preview_v2(uuid) to authenticated;
create or replace function public.app_mates_tidy(p_trip uuid,p_preview jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare receipt app_mates.tidy_receipts; r jsonb; ids jsonb:='[]'; source jsonb; iid uuid; rows jsonb; expected jsonb; digest_mode boolean; begin
 perform app_mates.assert_participant(p_trip,true);
 digest_mode:=jsonb_typeof(p_preview)='object';
 if p_request is null or p_preview is null or jsonb_typeof(p_preview) not in ('array','object') then raise exception 'MATES_INVALID'; end if;
 if digest_mode and (jsonb_typeof(p_preview->'token') is distinct from 'string'
   or (p_preview->>'token') !~ '^[a-f0-9]{64}$' or p_preview<>jsonb_build_object('token',p_preview->>'token')) then
 raise exception 'MATES_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_trip::text,606));
 select * into receipt from app_mates.tidy_receipts where trip_id=p_trip and actor=public.app_current_member_id() and request_id=p_request;
 if found then
 if receipt.preview<>p_preview then raise exception 'MATES_REPLAY_MISMATCH'; end if;
 return receipt.result;
 end if;
 perform id from public.flight_segments where trip_id=p_trip order by id for update;
 perform id from public.lodging_stays where trip_id=p_trip order by id for update;
 rows:=app_mates.tidy_rows(p_trip);
 expected:=case when digest_mode then jsonb_build_object('token',app_mates.tidy_digest(p_trip,rows)) else rows end;
 if expected is distinct from p_preview then raise exception 'MATES_CONFLICT' using errcode='40001'; end if;
 -- Always sync server rows, never client display data. The digest covers the same
 -- ordered candidate set, summaries and source-version tokens as the legacy check.
 for r in select value from jsonb_array_elements(rows) loop
 if r->>'kind'='flight' then select to_jsonb(f) into source from public.flight_segments f where id=(r->>'source_id')::uuid and trip_id=p_trip;
 else select to_jsonb(l) into source from public.lodging_stays l where id=(r->>'source_id')::uuid and trip_id=p_trip; end if;
 iid:=app_mates.sync_source(r->>'kind',source);
 ids:=ids||jsonb_build_array(iid);
 end loop;
 insert into app_mates.tidy_receipts values(p_trip,public.app_current_member_id(),p_request,p_preview,jsonb_build_object('item_ids',ids));
 return jsonb_build_object('item_ids',ids);
end $$;
notify pgrst,'reload schema';
commit;
