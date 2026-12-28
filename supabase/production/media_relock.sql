-- Emergency media-only fence; run in an owner transaction. Does not delete data.
begin;
drop policy if exists phase1_media_pending on storage.objects;
create policy phase1_media_pending on storage.objects as restrictive for all to anon,authenticated
 using(bucket_id not in ('trip-covers','trip-photos')) with check(bucket_id not in ('trip-covers','trip-photos'));
commit;
