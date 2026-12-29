begin;
do $migration$ begin
 if to_regnamespace('app_mates') is null then return; end if;
 execute $uninstall$
-- Accepted memberships/receipts intentionally survive rollback. No private booking is modified.
drop function if exists public.app_mates_read(uuid);
drop function if exists public.app_mates_write(uuid,uuid,integer,uuid,text,jsonb,boolean);
drop function if exists public.app_mates_planner(uuid,uuid,integer,uuid);
drop function if exists public.app_mates_undo(uuid,uuid,uuid);
drop function if exists public.app_mates_share(uuid,text,uuid,uuid,jsonb);
drop function if exists public.app_mates_invite(uuid);
drop function if exists public.app_mates_revoke_invite(uuid);
drop function if exists public.app_mates_accept(text);
-- Prevent leftover links from admitting anyone through another invitation endpoint.
update public.invitations set revoked_at=coalesce(revoked_at,clock_timestamp()) where id in(select id from app_mates.invites);
drop schema app_mates cascade;
$uninstall$;
end $migration$;
commit;
