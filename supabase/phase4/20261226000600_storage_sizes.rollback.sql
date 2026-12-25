-- Fail closed; retain metadata and deny the extended RPC until forward replay.
begin;
revoke all on function public.app_storage_usage_rows(),app_usage.bytes(jsonb) from public,anon,authenticated;
commit;
