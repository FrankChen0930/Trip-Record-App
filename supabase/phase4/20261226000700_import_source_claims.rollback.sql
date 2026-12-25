-- Fail closed; no source, claim or ledger data is discarded.
begin;
revoke all on function public.app_candidate_source_claims(uuid,uuid) from public,anon,authenticated;
commit;
