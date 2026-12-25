-- LOCAL ONLY: preserve all existing production-shaped lockdown policies.
-- Legacy permissive policies also match new buckets, so explicitly fence the local S3 bucket.
create policy trip_record_local_media_private on storage.objects as restrictive for all to anon,authenticated
 using(bucket_id <> 'trip-photos-local') with check(bucket_id <> 'trip-photos-local');
