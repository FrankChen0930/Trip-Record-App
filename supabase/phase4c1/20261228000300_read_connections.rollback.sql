-- Only removes this experiment. Refuses if unexpected dependent objects exist.
begin;
drop function public.ai_connect_consent(uuid,uuid,text,timestamptz);
drop function public.ai_connect_revoke(uuid);
drop table ai_connect.tokens;
drop table ai_connect.grants;
drop table ai_connect.clients;
drop schema ai_connect;
drop role ai_connect_broker;
commit;
