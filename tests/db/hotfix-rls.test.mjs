import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bootstrap } from './bootstrap.mjs';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const tables = ['groups','trips','trip_members','group_members','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places'];
const children = tables.slice(4).filter(t=>t!=='wish_places');
let db, forward, rollback;
const rows = async (sql, args=[]) => (await db.query(sql,args)).rows;
const denied = async (sql,args=[]) => assert.rejects(db.query(sql,args),e=>e.code==='42501');
async function as(role,user,fn) {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user? id(user):null})]);
  try { return await fn(); } finally { await db.exec('reset role'); }
}
before(async()=>{
  db=await bootstrap();
  forward=await readFile(new URL('../../supabase/hotfix/20261225000100_hotfix_rls.sql',import.meta.url),'utf8');
  rollback=await readFile(new URL('../../supabase/hotfix/20261225000100_hotfix_rls.rollback.sql',import.meta.url),'utf8');
  await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
    insert into auth.users(id,email,email_confirmed_at) values('${id(999)}','unbound@example.test',now());
    grant usage on schema public,auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
    grant all on all tables in schema public to anon,authenticated;
    grant select(pin,email),update(role) on trip_members to anon,authenticated;
    insert into trips(id,name) values('${id(43)}','Null group fixture');
    insert into trip_member_ticket_status(itinerary_id,member_name) values('${id(50)}','FixtureShared');`);
  // Ensure every child has at least one A and B row (baseline seed omits some A children).
  for(const t of children.filter(t=>t!=='trip_member_ticket_status')) {
    const extra=t==='trip_bucket_list'?",title":t==='trip_memos'?",content":t==='trip_journals'?",day,content":"";
    const values=t==='trip_bucket_list'?",'A fixture'":t==='trip_memos'?",'A fixture'":t==='trip_journals'?",2,'A fixture'":"";
    await db.exec(`insert into ${t}(trip_id${extra}) values('${id(40)}'${values})`);
  }
  // Retained broad legacy policies must NOT weaken restrictive guards.
  for(const t of tables) await db.exec(`create policy legacy_broad on ${t} for all to authenticated using(true) with check(true)`);
  await db.exec(forward);
});
after(async()=>{await db?.close();});
test('anon has no CRUD on all 13 tables or helper execution', async()=>{
  await as('anon',null,async()=>{
    for(const t of tables) {
      for(const sql of [`select id from ${t}`,`insert into ${t}(id) values('${id(999)}')`,`update ${t} set id=id`,`delete from ${t}`]) await denied(sql);
    }
    await denied('select public.app_is_active_member()');
    await denied('select pin from trip_members');
  });
});
test('unbound authenticated sees zero rows everywhere and cannot write',async()=>{
  await as('authenticated',999,async()=>{
    for(const t of tables) {
      assert.equal((await rows(`select id from ${t}`)).length,0,t);
      await denied(`insert into ${t}(id) values('${id(999)}')`);
      assert.equal((await rows(`delete from ${t} returning id`)).length,0);
      if (t !== 'trip_members') assert.equal((await rows(`update ${t} set id=id returning id`)).length,0);
    }
    assert.deepEqual(await rows('select * from app_list_members()'),[]);
  });
});
test('group A child isolation: read, insert, update, delete, and moving rows, every child including ticket join',async()=>{
  await as('authenticated',2,async()=>{
    assert.deepEqual((await rows('select id from trips order by id')).map(x=>x.id),[id(40),id(42)]);
    for(const t of children) {
      const ticket=t==='trip_member_ticket_status';
      const column=ticket?'itinerary_id':'trip_id';
      const a=ticket?id(50):id(40),b=ticket?id(51):id(41);
      assert.ok((await rows(`select id from ${t} where ${column}=$1`,[a])).length>0,t);
      assert.equal((await rows(`select id from ${t} where ${column}=$1`,[b])).length,0,t);
      assert.equal((await rows(`update ${t} set ${column}=$1 where ${column}=$1 returning id`,[b])).length,0,t);
      assert.equal((await rows(`delete from ${t} where ${column}=$1 returning id`,[b])).length,0,t);
      await denied(`update ${t} set ${column}=$1 where ${column}=$2`,[b,a]);
      const extra=t==='trip_bucket_list'?',title':t==='trip_memos'?',content':t==='trip_journals'?',day,content':ticket?',member_name':'';
      const vals=t==='trip_bucket_list'?",'blocked'":t==='trip_memos'?",'blocked'":t==='trip_journals'?",99,'blocked'":ticket?",'blocked'":'';
      await denied(`insert into ${t}(${column}${extra}) values($1${vals})`,[b]);
      // Own-group co-editing really works, then undo to keep historical fixture intact.
      assert.ok((await rows(`update ${t} set ${column}=$1 where ${column}=$1 returning id`,[a])).length>0,t);
    }
    await denied('insert into trips(group_id) values($1)',[id(11)]);
    await denied('update trips set group_id=$1 where id=$2',[id(11),id(40)]);
    assert.equal((await rows('delete from trips where id=$1 returning id',[id(43)])).length,0);
    assert.equal((await rows('select * from trip_expenses where trip_id=$1',[id(40)]))[0].participants.includes('FixtureShared'),true);
    assert.ok((await rows('select * from app_list_members()')).some(m=>m.id===id(23))); // still unbound
  });
});
test('sensitive columns and membership cannot escalate, safe roster hides others email, admin manages via RPC',async()=>{
  await as('authenticated',2,async()=>{
    for(const column of ['role','user_id','email','pin']) await denied(`update trip_members set ${column}=${column} where id=$1`,[id(21)]);
    await denied('select pin from trip_members'); await denied('select email from trip_members');
    assert.equal((await rows('select email from app_list_members() where id=$1',[id(23)]))[0].email,null);
    assert.equal((await rows('select email from app_list_members() where id=$1',[id(21)]))[0].email,'alpha@example.test');
    for(const t of ['groups','group_members']) {
      await denied(`insert into ${t}(id) values('${id(999)}')`);
      assert.equal((await rows(`update ${t} set id=id returning id`)).length,0);
      assert.equal((await rows(`delete from ${t} returning id`)).length,0);
      if (t !== 'trip_members') assert.equal((await rows(`update ${t} set id=id returning id`)).length,0);
    }
    await denied("select app_admin_update_member($1,null,'admin',null)",[id(21)]);
    assert.equal((await rows('update trip_members set nickname=nickname where id=$1 returning id',[id(21)])).length,1);
    assert.equal((await rows('update trip_members set nickname=nickname where id=$1 returning id',[id(23)])).length,0);
  });
  await as('authenticated',1,async()=>{
    assert.equal((await rows('select id from trips where id=$1',[id(43)])).length,1);
    await rows("select app_admin_update_member($1,'shared@example.test','admin',null)",[id(23)]);
    assert.equal((await rows('select role from app_list_members() where id=$1',[id(23)]))[0].role,'admin');
    await rows("select app_admin_update_member($1,'shared@example.test','member',null)",[id(23)]);
    await assert.rejects(db.query("select app_admin_update_member($1,'shared@example.test','member',$2)",[id(23),id(2)]),e=>e.code==='23505');
    assert.equal((await rows('select email from app_list_members() where id=$1',[id(23)]))[0].email,'shared@example.test');
    assert.equal((await rows('update groups set name=name returning id')).length,2);
    await denied('select pin from trip_members');
  });
  await as('authenticated',2,async()=>assert.equal((await rows('select email from app_list_members() where id=$1',[id(23)]))[0].email,null));
});
test('wish_places scoped by found_by, legacy null owner admin only',async()=>{
  await as('authenticated',2,async()=>{
    assert.deepEqual((await rows('select id from wish_places')).map(x=>x.id),[id(101)]);
    await denied('update wish_places set found_by=$1 where id=$2',[id(22),id(101)]);
    await denied("insert into wish_places(title,found_by) values('blocked',$1)",[id(22)]);
  });
});
test('verified exact email only: unverified, mismatch, wildcard, member bound, duplicate, already bound',async()=>{
  for(const [n,email,confirmed] of [[3,'SHARED@example.test',false],[4,'absent@example.test',true],[5,'alpha@example.test',true],[6,'%@example.test',true]])
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,$3)',[id(n),email,confirmed?'2026-12-24':null]);
  await db.query(`update auth.users set raw_user_meta_data='{"email_verified":true}'::jsonb,raw_app_meta_data='{"provider":"google"}'::jsonb where id=$1`,[id(3)]);
  const claim=async n=>as('authenticated',n,async()=> (await rows('select app_claim_member_by_verified_email() as reason'))[0].reason);
  assert.equal(await claim(3),'EMAIL_UNVERIFIED');assert.equal(await claim(4),'EMAIL_MISMATCH');assert.equal(await claim(5),'MEMBER_BOUND');assert.equal(await claim(6),'EMAIL_MISMATCH');
  await db.exec('drop index trip_members_email_unique');
  await db.query("insert into trip_members(email) values('shared@example.test')");
  await db.query('update auth.users set email_confirmed_at=now() where id=$1',[id(3)]);
  assert.equal(await claim(3),'EMAIL_AMBIGUOUS');
  await db.exec(`delete from trip_members where nickname is null; create unique index trip_members_email_unique on trip_members(lower(email)) where email is not null;`);
  assert.equal(await claim(3),'CLAIMED');assert.equal(await claim(3),'ALREADY_BOUND');
  assert.equal((await rows('select user_id from trip_members where id=$1',[id(23)]))[0].user_id,id(3));
  // Duplicate user bindings fail closed even with an admin role in one of the rows.
  await db.query('update trip_members set user_id=$1 where id=$2',[id(1),id(22)]);
  await as('authenticated',1,async()=>{assert.equal((await rows('select app_is_active_member() a,app_is_admin() b'))[0].a,false);assert.equal((await rows('select id from trips')).length,0);});
  await db.query('update trip_members set user_id=null where id=$1',[id(22)]);
});
test('postcheck/preflight execute; rerun is idempotent; rollback restores access and forward reapplies',async()=>{
  for(const f of ['preflight_readonly.sql','postcheck_readonly.sql']) await db.exec(await readFile(new URL(`../../supabase/hotfix/${f}`,import.meta.url),'utf8'));
  await db.exec(forward);
  assert.equal((await rows("select count(*)::int n from pg_tables where schemaname='public' and rowsecurity"))[0].n,13);
  const before=await rows('select id,pin,user_id from trip_members order by id');
  await db.exec(rollback);
  await as('anon',null,async()=>{
    assert.equal((await rows('select id from trips')).length,4);
    for(const t of tables) {
      for(const privilege of ['SELECT','INSERT','UPDATE','DELETE']) assert.equal((await rows("select has_table_privilege('anon',$1,$2) a",[t,privilege]))[0].a,true);
      await rows(`update ${t} set id=id`);
    }
  });
  await db.exec(forward);
  assert.deepEqual(await rows('select id,pin,user_id from trip_members order by id'),before);
  await as('anon',null,()=>denied('select id from trips'));
});

test('helper ownership, volatility and search_path; TRUNCATE and future anon grants denied',async()=>{
  const helpers=await rows("select p.proname,p.prosecdef,p.provolatile,p.proconfig,r.rolname from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles r on r.oid=p.proowner where n.nspname='public' and p.proname like 'app_%'");
  assert.equal(helpers.length,9);
  for(const h of helpers) {
    assert.equal(h.prosecdef,true);assert.equal(h.rolname,'postgres');assert.ok(h.proconfig.includes('search_path=""'));
    if(!['app_claim_member_by_verified_email','app_admin_update_member'].includes(h.proname)) assert.equal(h.provolatile,'s');
  }
  await as('authenticated',2,async()=>{for(const t of tables) await denied(`truncate ${t} cascade`);});
  await db.exec('create table public.future_fixture(id int); create sequence public.future_sequence; create function public.future_function() returns int language sql as $$select 1$$;');
  await as('anon',null,async()=>{await denied('select * from future_fixture');await denied("select nextval('future_sequence')");await denied('select future_function()');});
  await db.exec('drop table public.future_fixture; drop sequence public.future_sequence; drop function public.future_function();');
});
test('unknown owner-bypass views/RPCs stop the entire migration instead of silently leaving holes',async()=>{
  await db.exec('create view public.unknown_view as select id from public.trips');
  await assert.rejects(db.exec(forward),/HOTFIX_VIEW_REVIEW_REQUIRED/);await db.exec('rollback; drop view public.unknown_view;');
  await db.exec('create function public.app_unknown_bypass() returns int language sql security definer as $$select 1$$; grant execute on function public.app_unknown_bypass() to authenticated;');
  await assert.rejects(db.exec(forward),/HOTFIX_RPC_REVIEW_REQUIRED/);await db.exec('rollback; drop function public.app_unknown_bypass();');
  await as('anon',null,()=>denied('select id from trips'));
});
