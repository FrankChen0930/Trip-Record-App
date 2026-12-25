#!/usr/bin/env bash
# Optional synthetic PostgreSQL multi-session check. Never invoked by npm test.
set -euo pipefail
set +x
umask 077
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
node "$ROOT/scripts/backup/operator-options.mjs" concurrency-invite "$@" || exit $?
sudo -n true # Owner runs sudo -v separately; never read credentials or dotenv.
CONTAINER="$(sudo -n docker ps -q --filter label=com.docker.compose.project=trip-record-drill --filter label=com.docker.compose.service=pg)"
[[ "$CONTAINER" =~ ^[a-f0-9]{12,64}$ ]] || { echo 'One running isolated drill container required'; exit 1; }
[[ "$(sudo -n docker exec "$CONTAINER" sh -c 'printf "%s" "$PGDATA"')" == /var/lib/postgresql/data ]] || exit 1
# No published ports and no TCP listener: only docker exec Unix-socket psql.
[[ -z "$(sudo -n docker port "$CONTAINER")" ]] || exit 1
DB="r6_concurrency_$$"
psql_db() { sudo -n docker exec -i "$CONTAINER" psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d "$DB" "$@"; }
sudo -n docker exec "$CONTAINER" psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d postgres -c "CREATE DATABASE $DB" >/dev/null
SCRATCH="$(mktemp -d /tmp/r6-concurrency.XXXXXX)"
cleanup() {
 sudo -n docker exec "$CONTAINER" psql -X -qAt -U postgres -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null
 rm -f "$SCRATCH/a.log" "$SCRATCH/b.log"
 rmdir "$SCRATCH"
}
trap cleanup EXIT
psql_db < "$ROOT/scripts/drill/prerequisites.sql" >/dev/null
psql_db < "$ROOT/supabase/migrations/20261224000000_baseline_inferred.sql" >/dev/null
psql_db < "$ROOT/supabase/hotfix/20261225000100_hotfix_rls.sql" >/dev/null
psql_db <<'SQL' >/dev/null
create table auth.identities(user_id uuid,provider text,identity_data jsonb);
create or replace function auth.uid() returns uuid language sql stable as $$ select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
grant usage on schema public,auth to authenticated;
SQL
psql_db < "$ROOT/supabase/phase1/20261226000100_phase1_membership.sql" >/dev/null
psql_db <<'SQL' >/dev/null
insert into auth.users(id) select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid from generate_series(901,903) n;
insert into auth.identities select id,'google',jsonb_build_object('email','demo'||right(id::text,3)||'@example.test','email_verified',true,'name','合成申請者') from auth.users;
insert into trip_members(id,user_id,nickname,status,platform_role) values('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901','合成擁有者','active','owner');
insert into groups(id,name) values('00000000-0000-4000-8000-000000000910','合成並行群組');
create schema r6_harness;
create table r6_harness.invite(result jsonb);
create table r6_harness.apps(n integer,result jsonb);
SQL
# Lock order is deterministic: A holds the real invitation row while B enters RPC.
# statement_timeout bounds both sessions; logs are synthetic, temporary and removed.
for CASE in accept approve revoke_accept accept_revoke revoke_approve expiry; do
 psql_db <<SQL >/dev/null
truncate r6_harness.invite,r6_harness.apps;
delete from group_members where group_id='00000000-0000-4000-8000-000000000910';
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000901"}',false);
insert into r6_harness.invite select app_create_invitation('{"type":"group","groupId":"00000000-0000-4000-8000-000000000910"}',case when '$CASE' in ('approve','revoke_approve') then 'review' else 'quick' end,null,1);
SQL
 if [[ "$CASE" == approve || "$CASE" == revoke_approve ]]; then
  for N in 902 903; do
   psql_db <<SQL >/dev/null
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000$N"}',false);
insert into r6_harness.apps select $N,app_accept_invitation((select result->>'token' from r6_harness.invite));
SQL
  done
 fi
 A="select app_accept_invitation(:'token');"; B="$A"; AU=902; BU=903
 case "$CASE" in
  approve) A="select app_approve_application(:'app902');"; B="select app_approve_application(:'app903');"; AU=901; BU=901 ;;
  revoke_accept|revoke_approve) A="select app_revoke_invitation(:'invite'::uuid);"; AU=901
    if [[ "$CASE" == revoke_approve ]]; then B="select app_approve_application(:'app903');"; BU=901; fi ;;
  accept_revoke) B="select app_revoke_invitation(:'invite'::uuid);"; BU=901 ;;
  expiry) A="select 1;"; AU=901
    psql_db -c "update invitations set expires_at=clock_timestamp()+interval '1 second' where id=(select (result->>'id')::uuid from r6_harness.invite)" >/dev/null ;;
 esac
 session() {
  local USER_ID="$1" ACTION="$2" FIRST="$3"
  psql_db <<SQL
set statement_timeout='15s';
set application_name='r6_invite_$FIRST';
select result->>'token' token,result->>'id' invite from r6_harness.invite \gset
select coalesce((select result->>'applicationId' from r6_harness.apps where n=902),'') app902,coalesce((select result->>'applicationId' from r6_harness.apps where n=903),'') app903 \gset
begin;
$(if [[ "$FIRST" == A ]]; then echo "select id from invitations where id=:'invite'::uuid for update; select pg_sleep(3);"; fi)
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000$USER_ID"}',true);
$ACTION
commit;
SQL
 }
 session "$AU" "$A" A > "$SCRATCH/a.log" 2>&1 & APID=$!
 READY=false
 for _ in {1..40}; do
  if [[ "$(psql_db -c "select count(*) from pg_stat_activity where application_name='r6_invite_A' and wait_event='PgSleep'")" == 1 ]]; then READY=true; break; fi
  sleep 0.05
 done
 [[ "$READY" == true ]] || { wait "$APID"; echo 'FAIL barrier'; exit 1; }
 session "$BU" "$B" B > "$SCRATCH/b.log" 2>&1 & BPID=$!
 AS=0; BS=0; wait "$APID" || AS=$?; wait "$BPID" || BS=$?
 [[ "$AS" == 0 ]] || { echo "FAIL $CASE session A"; exit 1; }
 EXPECT=1; [[ "$CASE" == accept_revoke ]] && EXPECT=0
 if [[ "$EXPECT" == 1 ]]; then
  [[ "$BS" != 0 ]] || { echo "FAIL $CASE session B unexpectedly succeeded"; exit 1; }
  CODE=INVITE_FULL; [[ "$CASE" == revoke* ]] && CODE=INVITE_REVOKED; [[ "$CASE" == expiry ]] && CODE=INVITE_EXPIRED
  rg -q "$CODE" "$SCRATCH/b.log" || { echo "FAIL $CASE wrong denial"; exit 1; }
 else [[ "$BS" == 0 ]] || { echo "FAIL $CASE revoke"; exit 1; }; fi
 USED="$(psql_db -c "select used_count from invitations where id=(select (result->>'id')::uuid from r6_harness.invite)")"
 EXPECT_USED=1; [[ "$CASE" == revoke* || "$CASE" == expiry ]] && EXPECT_USED=0
 [[ "$USED" == "$EXPECT_USED" ]] || { echo "FAIL $CASE seat count"; exit 1; }
 RECEIPTS="$(psql_db -c "select count(*) from invitation_receipts where invitation_id=(select (result->>'id')::uuid from r6_harness.invite)")"
 [[ "$RECEIPTS" == "$EXPECT_USED" ]] || { echo "FAIL $CASE receipt atomicity"; exit 1; }
 echo "PASS $CASE | used_count=$USED | receipts=$RECEIPTS"
done
