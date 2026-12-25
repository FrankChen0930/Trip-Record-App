-- LOCAL ONLY. Preserve the private bucket fence, reservations and photo metadata.
begin;
do $$ begin
 if to_regprocedure('public.app_local_reserve_photo(uuid,integer,text)') is not null then
  revoke all on function public.app_local_reserve_photo(uuid,integer,text) from public,anon,authenticated;
 end if;
end $$;
commit;
