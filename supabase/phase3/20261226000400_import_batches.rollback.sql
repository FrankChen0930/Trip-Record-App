-- DRAFT LOCAL ONLY. Before rollback, export receipts through authorized tooling.
-- Does not delete imported target memos. Undo safely through RPC before rollback.
begin;
drop function if exists public.app_undo_import(uuid);
drop function if exists public.app_apply_import(uuid,text,jsonb,text[],text);
drop table if exists public.import_batch_items;
drop table if exists public.import_batches;
revoke usage on schema public,auth from app_import_writer;
revoke authenticated from app_import_writer;
drop role if exists app_import_writer;
commit;
