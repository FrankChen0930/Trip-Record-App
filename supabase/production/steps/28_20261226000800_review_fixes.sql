-- Production copy. Source: supabase/phase4/20261226000800_review_fixes.sql
-- Reviewed rationale: supabase/production/REVIEW.md. Run only through upgrade.mjs.
-- Fixes from the independent phase 4 review. Append-only: earlier applied files stay unchanged.
-- 1. Import undo keeps a candidate that its owner has since annotated privately.
-- 2. Preference saves take locks in the same order as import, recycle and pretrip writers.
-- 3. Imported estimates use the candidate's own currency instead of assuming the trip currency.

create or replace function app_import.unchanged(p_now jsonb,p_written jsonb) returns boolean language sql immutable set search_path='' as $$
 -- Columns added by a later upgrade are absent from older receipts; while empty they are not an edit.
 select coalesce(p_now is not null and p_written is not null and p_written=p_now-coalesce((select array_agg(key) from jsonb_each(p_now) where not p_written ? key and value='null'::jsonb),'{}'),false)
$$;
create or replace function app_import.payload(c public.trip_bucket_list) returns jsonb language sql stable set search_path='' as $$
 select c.import_data || jsonb_build_object('name_zh',c.title,'intent',c.intent,'category',case c.category when 'accommodation' then 'lodging' when 'medical' then 'emergency_medical' else c.category end,'address',c.address,'description',c.note,'url',c.link,'lat',c.lat,'lng',c.lng)
 || case when c.place_id is not null then jsonb_build_object('map_ids',coalesce(c.import_data->'map_ids','{}')||jsonb_build_object('google',c.place_id)) else '{}' end
 || case when c.price is not null then jsonb_build_object('estimated_cost',coalesce(c.import_data->'estimated_cost','{}')||jsonb_build_object('amount_minor',trunc(c.price*power(10,case when coalesce(c.price_currency,(select base_currency from public.trips where id=c.trip_id)) in ('KRW','JPY') then 0 else 2 end))::text,'currency',coalesce(c.price_currency,(select base_currency from public.trips where id=c.trip_id)))) else '{}' end
$$;
create or replace function public.app_import_apply(p_trip uuid,p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare p jsonb:=p_input->'preview'; req jsonb:=p#>'{request}'; op jsonb; it jsonb; v jsonb; cell jsonb; k text;
 b app_import.batches; r jsonb; written jsonb; before_value jsonb; cid uuid; pid uuid; v_ref text; kind text; action text;
 c public.trip_bucket_list; m public.trip_memos; pl public.trip_plans; ti public.trip_itinerary; mid uuid; fields jsonb; original jsonb;
begin
 perform app_import.guard(p_trip); mid:=public.app_current_member_id();
 if octet_length(p_input::text)>8388608 or jsonb_typeof(req->'items')<>'array' or jsonb_array_length(req->'items') not between 1 and 500
 or req#>>'{target,type}' is distinct from 'trip' or req#>>'{target,id}' is distinct from p_trip::text or length(req->>'request_id') not between 1 and 128
 or p->>'actorId' is distinct from mid::text then raise exception 'INVALID_INPUT'; end if;
 if exists(select 1 from jsonb_array_elements(req->'items') group by value->>'client_ref' having count(*)>1) then raise exception 'DUPLICATE_REF'; end if;
 select * into b from app_import.batches where actor=app_import.uid() and trip=p_trip and request_id=req->>'request_id' for update;
 if found then
  if b.content is distinct from req then raise exception 'IDEMPOTENCY_CONTENT_CONFLICT'; end if;
  if b.receipt->'appliedHashes' ? (p->>'hash') then return b.receipt; end if;
 end if;
 if not exists(select 1 from app_import.previews where actor=app_import.uid() and trip=p_trip and hash=p->>'hash' and body=p and created_at>now()-interval '1 hour') then raise exception 'INVALID_PREVIEW'; end if;
 if p->'snapshot' is distinct from public.app_import_read(p_trip) then raise exception 'PREVIEW_VERSION_CONFLICT' using errcode='40001'; end if;
 if coalesce((p->>'atomic')::boolean,false) and exists(select 1 from jsonb_array_elements(req->'items') i where not (coalesce(b.receipt->'committed','{}') ? (i->>'client_ref')) and not exists(select 1 from jsonb_array_elements(p_input->'operations') o where o->>'clientRef'=i->>'client_ref')) then raise exception 'ATOMIC_UNRESOLVED'; end if;
 if b.id is null then
  insert into app_import.batches(actor,trip,request_id,content,receipt) values(app_import.uid(),p_trip,req->>'request_id',req,'{}') returning * into b;
  r:=(p_input->'receipt')||jsonb_build_object('batchId',b.id,'actorId',mid,'target',req->'target','requestId',req->>'request_id','createdIds','[]'::jsonb,'updatedIds','[]'::jsonb,'committed','{}'::jsonb,'appliedHashes','[]'::jsonb,'sources','[]'::jsonb);
 else r:=b.receipt||jsonb_build_object('pending',p_input#>'{receipt,pending}'); end if;
 if jsonb_typeof(p_input->'operations')<>'array' then raise exception 'INVALID_OPERATIONS'; end if;
 for op in
  with recursive ancestry(ref,depth) as (
   select o->>'clientRef',0 from jsonb_array_elements(p_input->'operations') o
   union
   select i->>'client_ref',a.depth+1 from ancestry a
    join jsonb_array_elements(req->'items') i on i->'depends_on' ? a.ref where a.depth<500
  ) select o from jsonb_array_elements(p_input->'operations') o
    order by (select max(depth) from ancestry where ref=o->>'clientRef')
 loop
  v_ref:=op->>'clientRef'; kind:=op->>'kind'; action:=op->>'action'; v:=op->'payload'; before_value:=null; written:=null; cid:=null;
  select value into it from jsonb_array_elements(req->'items') where value->>'client_ref'=v_ref;
  if exists(select 1 from jsonb_array_elements_text(it->'depends_on') dep where app_import.resolve_ref(dep,r,p) is null) then raise exception 'UNRESOLVED_DEPENDENCY'; end if;
  if it is null or kind is distinct from it->>'kind' or kind not in ('candidate','place','note','guide','checklist','plan_draft','itinerary')
  or action not in ('add','fill') or op->'sources' is distinct from it->'sources' then raise exception 'UNSUPPORTED_OPERATION'; end if;
  if r->'committed' ? v_ref or exists(select 1 from app_import.changes where batch=b.id and changes.ref=v_ref) then continue; end if;
  if not (p->'confirmableRefs' ? v_ref) then raise exception 'UNCONFIRMED_ITEM'; end if;
  original:=it->'payload';
  if action='add' and v is distinct from (original||case when it ? 'intent' then jsonb_build_object('intent',it->'intent') else '{}' end) then raise exception 'PAYLOAD_CONFLICT'; end if;
  -- Resolve only batch-local candidate references; never accept foreign container IDs.
  if v ? 'place_ref' then
   cid:=app_import.resolve_ref(v->>'place_ref',r,p);
   if cid is null or not exists(select 1 from public.trip_bucket_list where trip_id=p_trip and id=cid) then raise exception 'UNRESOLVED_CANDIDATE'; end if;
  end if;
  if kind in ('candidate','place') then
   if coalesce(jsonb_array_length(v->'list_ids'),0)>0 then raise exception 'LIST_IMPORT_NOT_SUPPORTED'; end if;
   if action='fill' or cid is not null then
    select * into c from public.trip_bucket_list where trip_id=p_trip and id=coalesce(cid,(op->>'targetId')::uuid) for update;
    if not found then raise exception 'CANDIDATE_NOT_FOUND'; end if;
    if cid is null and not exists(select 1 from jsonb_each_text(original->'map_ids') x where app_import.payload(c)#>>array['map_ids',x.key]=x.value)
     and (original->>'official_branch_id' is null or original->>'official_branch_id' is distinct from app_import.payload(c)->>'official_branch_id') then raise exception 'IDENTITY_REQUIRED'; end if;
    before_value:=to_jsonb(c); fields:=app_import.payload(c);
    if fields->'map_ids' is not null and fields->'map_ids'<>'null'::jsonb and exists(select 1 from jsonb_each(original->'map_ids') x where fields#>array['map_ids',x.key] is distinct from x.value) then raise exception 'FIELD_CONFLICT'; end if;
    if original ? 'official_branch_id' and fields->'official_branch_id' is not null and fields->'official_branch_id'<>'null'::jsonb and fields->'official_branch_id' is distinct from original->'official_branch_id' then raise exception 'FIELD_CONFLICT'; end if;
    if it ? 'intent' and it->>'intent' is distinct from c.intent and not exists(select 1 from app_import.changes where batch=b.id and target=c.id and before_row is null) then raise exception 'FIELD_CONFLICT'; end if;
    for k in select jsonb_object_keys(original) loop
     if k in ('map_ids','official_branch_id','list_ids','tags','place_ref','intent') then continue; end if;
     if fields->k is not null and fields->k<>'null'::jsonb and fields->k is distinct from original->k then raise exception 'FIELD_CONFLICT'; end if;
    end loop;
    if cid is not null then
     v:=v-array['place_ref','list_ids','intent'];
     for k in select jsonb_object_keys(v) loop
      if fields->k=v->k then v:=v-k; end if;
     end loop;
    end if;
    for k in select jsonb_object_keys(v) loop
     if k not in ('name_zh','name_local','name_en','branch','category','address','country','city','district','description','url','lat','lng','timezone','map_ids','official_branch_id','estimated_cost','hours','reservation_required','website','tags') or v->k is distinct from original->k or (fields->k is not null and fields->k<>'null'::jsonb) or c.import_field_state->>k in ('cleared','not_applicable') then raise exception 'FIELD_CONFLICT'; end if;
    end loop;
    v:=fields||v;
    update public.trip_bucket_list set title=v->>'name_zh',category=case v->>'category' when 'lodging' then 'accommodation' when 'emergency_medical' then 'medical' else v->>'category' end,address=v->>'address',note=v->>'description',link=v->>'url',place_id=coalesce(v#>>'{map_ids,google}',c.place_id),lat=(v->>'lat')::float8,lng=(v->>'lng')::float8,intent=case when it ? 'intent' and exists(select 1 from app_import.changes where batch=b.id and target=c.id and before_row is null) then it->>'intent' else c.intent end,import_data=v,price=case when v#>>'{estimated_cost,currency}'=(select base_currency from public.trips where id=p_trip) then (v#>>'{estimated_cost,amount_minor}')::numeric/power(10,case when v#>>'{estimated_cost,currency}' in ('KRW','JPY') then 0 else 2 end) else c.price end,price_currency=case when c.price is null and v#>>'{estimated_cost,currency}'=(select base_currency from public.trips where id=p_trip) then v#>>'{estimated_cost,currency}' else c.price_currency end where id=c.id returning to_jsonb(trip_bucket_list.*) into written;
    cid:=c.id;
   else
    insert into public.trip_bucket_list(trip_id,title,category,address,note,link,lat,lng,place_id,intent,import_data,price)
    values(p_trip,coalesce(v->>'name_zh',v->>'name_local',v->>'name_en',v->>'url'),case v->>'category' when 'lodging' then 'accommodation' when 'emergency_medical' then 'medical' else coalesce(v->>'category','attraction') end,v->>'address',v->>'description',v->>'url',(v->>'lat')::float8,(v->>'lng')::float8,v#>>'{map_ids,google}',coalesce(v->>'intent','discuss'),v,case when v#>>'{estimated_cost,currency}'=(select base_currency from public.trips where id=p_trip) then (v#>>'{estimated_cost,amount_minor}')::numeric/power(10,case when v#>>'{estimated_cost,currency}' in ('KRW','JPY') then 0 else 2 end) else null end)
    returning id,to_jsonb(trip_bucket_list.*) into cid,written;
   end if;
  elsif kind in ('note','guide','checklist') and action='add' then
   insert into public.trip_memos(trip_id,member_id,title,content,type,is_checked,import_data)
   values(p_trip,mid,v->>'title',coalesce(v->>'text',''),'text',coalesce((v->>'done')::boolean,false),v||jsonb_build_object('kind',kind,'candidate_id',cid)) returning id,to_jsonb(trip_memos.*) into cid,written;
  elsif kind='plan_draft' and action='add' then
   if (select count(*) from public.trip_plans where trip_id=p_trip)>=3 then raise exception 'PLAN_LIMIT'; end if;
   insert into public.trip_plans(trip_id,name,import_data) values(p_trip,v->>'name',v) returning id,to_jsonb(trip_plans.*) into cid,written;
  elsif kind='itinerary' and action='add' then
   pid:=(v->>'plan_id')::uuid;
   -- Auto-create a NON-active draft when no explicit draft was selected.
   if pid is null then
    select target into pid from app_import.changes where batch=b.id and changes.kind='plan_draft' order by seq limit 1;
    if pid is null then
     if (select count(*) from public.trip_plans where trip_id=p_trip)>=3 then raise exception 'PLAN_LIMIT'; end if;
     insert into public.trip_plans(trip_id,name) values(p_trip,'匯入草稿 '||b.id::text) returning * into pl; pid:=pl.id;
     insert into app_import.changes(batch,ref,kind,target,written_row) values(b.id,'@draft','plan_draft',pid,to_jsonb(pl));
     r:=jsonb_set(r,'{createdIds}',r->'createdIds'||to_jsonb(pid));
    end if;
   end if;
   if not exists(select 1 from public.trip_plans where id=pid and trip_id=p_trip) or pid=(select active_plan_id from public.trips where id=p_trip) then raise exception 'DRAFT_PLAN_REQUIRED'; end if;
   if v ? 'participants' and jsonb_array_length(v->'participants')>0 then raise exception 'PARTICIPANTS_NOT_SUPPORTED'; end if;
   insert into public.trip_itinerary(trip_id,plan_id,candidate_id,day,location,start_time,end_time,item_type,note,import_data)
   values(p_trip,pid,cid,(v->>'date')::date-(select start_date from public.trips where id=p_trip)+1,coalesce(v->>'name',(select title from public.trip_bucket_list where id=cid),'匯入行程'),(v#>>'{start,time}')::time,(v#>>'{end,time}')::time,'activity',null,v)
   returning id,to_jsonb(trip_itinerary.*) into cid,written;
  else raise exception 'UNSUPPORTED_OPERATION'; end if;
  insert into app_import.changes(batch,ref,kind,target,before_row,written_row) values(b.id,v_ref,kind,cid,before_value,written) on conflict(batch,target) do update set written_row=excluded.written_row;
  insert into public.import_sources(trip_id,batch_id,client_ref,target_id,author,source) select p_trip,b.id,v_ref,cid,app_import.uid(),value from jsonb_array_elements(op->'sources');
  r:=jsonb_set(r,case when before_value is null then '{createdIds}'::text[] else '{updatedIds}'::text[] end,(case when before_value is null then r->'createdIds' else r->'updatedIds' end)||to_jsonb(cid));
  r:=jsonb_set(r,'{committed}',r->'committed'||jsonb_build_object(v_ref,cid));
  r:=jsonb_set(r,'{sources}',coalesce(r->'sources','[]')||jsonb_build_array(jsonb_build_object('client_ref',v_ref,'target_id',cid,'sources',op->'sources')));
 end loop;
 if jsonb_array_length(p_input->'operations')>0 then r:=jsonb_set(r,'{appliedHashes}',r->'appliedHashes'||jsonb_build_array(p->>'hash')); end if;
 r:=jsonb_set(r,'{createdIds}',coalesce((select jsonb_agg(distinct value) from jsonb_array_elements(r->'createdIds')),'[]'));
 r:=jsonb_set(r,'{updatedIds}',coalesce((select jsonb_agg(distinct value) from jsonb_array_elements(r->'updatedIds') where not (r->'createdIds' @> jsonb_build_array(value))),'[]'));
 update app_import.batches set receipt=r where id=b.id;
 return r;
end $$;
create or replace function public.app_import_undo(p_trip uuid,p_batch uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b app_import.batches; ch app_import.changes; current_row jsonb; reasons jsonb; undone jsonb:='[]'; protected jsonb:='[]'; noop jsonb:='[]'; begin
 perform app_import.guard(p_trip);
 select * into b from app_import.batches where id=p_batch and trip=p_trip and actor=app_import.uid() for update;
 if not found then raise exception 'BATCH_FORBIDDEN' using errcode='42501'; end if;
 -- Children before parents; references on surviving children protect the parent.
 for ch in select * from app_import.changes where batch=b.id order by case kind when 'itinerary' then 0 when 'plan_draft' then 2 else 1 end,seq desc for update loop
  if ch.undone then noop:=noop||to_jsonb(ch.target); continue; end if;
  reasons:='[]'; current_row:=null;
  if ch.kind in ('candidate','place') then
   select to_jsonb(c) into current_row from public.trip_bucket_list c where id=ch.target and trip_id=p_trip for update;
   if exists(select 1 from public.candidate_votes where candidate_id=ch.target) then reasons:=reasons||'"voted"'::jsonb; end if;
   if exists(select 1 from public.candidate_list_items where candidate_id=ch.target) then reasons:=reasons||'"listed"'::jsonb; end if;
   if exists(select 1 from public.candidate_private_notes where candidate_id=ch.target and member_id<>public.app_current_member_id()) then reasons:=reasons||'"private_notes_by_others"'::jsonb; end if;
   if ch.before_row is null and exists(select 1 from public.candidate_private_notes where candidate_id=ch.target and member_id=public.app_current_member_id() and (coalesce(btrim(note),'')<>'' or coalesce(btrim(source_url),'')<>'')) then reasons:=reasons||'"own_private_note"'::jsonb; end if;
   if exists(select 1 from public.trip_memos where import_data->>'candidate_id'=ch.target::text) then reasons:=reasons||'"referenced_note"'::jsonb; end if;
   if exists(select 1 from public.trip_itinerary where candidate_id=ch.target) then reasons:=reasons||'"placed"'::jsonb; end if;
  elsif ch.kind='plan_draft' then
   select to_jsonb(c) into current_row from public.trip_plans c where id=ch.target and trip_id=p_trip for update;
   if exists(select 1 from public.trips where active_plan_id=ch.target) or exists(select 1 from public.trip_itinerary where plan_id=ch.target) or exists(select 1 from public.trip_plan_snapshots where plan_id=ch.target) then reasons:=reasons||'"referenced_plan"'::jsonb; end if;
  elsif ch.kind='itinerary' then
   select to_jsonb(c) into current_row from public.trip_itinerary c where id=ch.target and trip_id=p_trip for update;
   if exists(select 1 from public.trip_member_ticket_status where itinerary_id=ch.target) then reasons:=reasons||'"referenced_ticket_status"'::jsonb; end if;
   if exists(select 1 from public.activity_participation where itinerary_id=ch.target) or exists(select 1 from public.actual_visits where itinerary_id=ch.target) then reasons:=reasons||'"referenced_itinerary"'::jsonb; end if;
   if exists(select 1 from public.trips where active_plan_id=(current_row->>'plan_id')::uuid) then reasons:=reasons||'"active_plan"'::jsonb; end if;
  else select to_jsonb(c) into current_row from public.trip_memos c where id=ch.target and trip_id=p_trip for update;
  end if;
  if not app_import.unchanged(current_row,ch.written_row) then reasons:=reasons||'"edited_later"'::jsonb; end if;
  if reasons<>'[]' then protected:=protected||jsonb_build_array(jsonb_build_object('id',ch.target,'reasons',reasons)); continue; end if;
  begin
  if ch.before_row is not null then
   update public.trip_bucket_list set title=ch.before_row->>'title',category=ch.before_row->>'category',address=ch.before_row->>'address',note=ch.before_row->>'note',link=ch.before_row->>'link',place_id=ch.before_row->>'place_id',lat=(ch.before_row->>'lat')::float8,lng=(ch.before_row->>'lng')::float8,import_data=ch.before_row->'import_data',import_field_state=ch.before_row->'import_field_state',price=(ch.before_row->>'price')::numeric,price_currency=case when ch.before_row ? 'price_currency' then ch.before_row->>'price_currency' else price_currency end where id=ch.target;
  elsif ch.kind in ('candidate','place') then delete from public.trip_bucket_list where id=ch.target;
  elsif ch.kind='plan_draft' then delete from public.trip_plans where id=ch.target;
  elsif ch.kind='itinerary' then delete from public.trip_itinerary where id=ch.target;
  else delete from public.trip_memos where id=ch.target; end if;
  exception when foreign_key_violation then
   protected:=protected||jsonb_build_array(jsonb_build_object('id',ch.target,'reasons',jsonb_build_array('referenced')));
   continue;
  end;
  delete from public.import_sources where batch_id=b.id and target_id=ch.target;
  update app_import.changes set undone=true where seq=ch.seq;
  undone:=undone||to_jsonb(ch.target);
 end loop;
 return jsonb_build_object('undoableIds',undone,'protectedRows',protected,'noopIds',noop,'fieldRestores','[]'::jsonb);
end $$;
create or replace function public.app_preferences_write(p_trip uuid,p_version integer,p_values jsonb,p_share text[],p_default_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m uuid; old app_preferences.trip_values; d app_preferences.defaults; k text; v jsonb; sharing jsonb:='{}'; effective jsonb;
 allowed constant text[]:=array['pace','departAfter','returnBefore','dailyPlaceCount','walkingMinutes','transport','queueMinutes','dietaryNeeds','shopping','dailyBudget','allowSubgroups','freeMinutes','rainBackup'];
begin
 -- Serialize first creation, defaults and trip writes for the authenticated owner.
 -- Trip first like every other writer; a private lock orders one member's saves, so the
 -- member row is only share-locked and can never form a cycle with import or recycle.
 if p_trip is not null then perform 1 from public.trips where id=p_trip for update;end if;
 perform pg_advisory_xact_lock(hashtextextended('app_preferences:'||coalesce(auth.uid()::text,''),0));
 perform 1 from public.trip_members where user_id=auth.uid() for share;
 perform app_preferences.guard(p_trip);m:=public.app_current_member_id();
 if jsonb_typeof(p_values) is distinct from 'object' or p_share is null then raise exception 'PREFERENCES_INVALID';end if;
 for k,v in select * from jsonb_each(p_values) loop
 if not(k=any(allowed)) or jsonb_typeof(v)<>'string' or length(btrim(v#>>'{}')) not between 1 and 500 then raise exception 'PREFERENCES_INVALID';end if;
 end loop;
 if exists(select 1 from unnest(p_share) f where f is null or not(f=any(allowed))) or cardinality(p_share)>13 then raise exception 'PREFERENCES_INVALID';end if;
 select * into d from app_preferences.defaults where member_id=m;
 if p_trip is null then
 if cardinality(p_share)<>0 then raise exception 'PREFERENCES_INVALID';end if;
 if p_version is distinct from coalesce(d.version,0) then raise exception 'PREFERENCES_VERSION_CONFLICT' using errcode='40001';end if;
 insert into app_preferences.defaults values(m,1,p_values) on conflict(member_id) do update set version=app_preferences.defaults.version+1,values=excluded.values;
 else
 if p_default_version is distinct from coalesce(d.version,0) then raise exception 'PREFERENCES_VERSION_CONFLICT' using errcode='40001';end if;
 select * into old from app_preferences.trip_values where trip_id=p_trip and member_id=m;
 if p_version is distinct from coalesce(old.version,0) then raise exception 'PREFERENCES_VERSION_CONFLICT' using errcode='40001';end if;
 effective:=coalesce(d.values,'{}')||p_values;
 foreach k in array p_share loop
 if not(effective ? k) then raise exception 'PREFERENCES_INVALID';end if;
 sharing:=sharing||jsonb_build_object(k,effective->k);
 end loop;
 -- Archived/completed trips still permit removing existing disclosures, never new data.
 if not coalesce(public.app_trip_writable(p_trip),false) and
 (p_values is distinct from coalesce(old.values,'{}') or not(coalesce(old.shared_values,'{}') @> sharing)) then
 raise exception 'PREFERENCES_FORBIDDEN' using errcode='42501';end if;
 insert into app_preferences.trip_values values(p_trip,m,1,p_values,sharing)
 on conflict(trip_id,member_id) do update set version=app_preferences.trip_values.version+1,values=excluded.values,shared_values=excluded.shared_values;
 end if;
 -- No preference values or disclosure names in audit metadata.
 perform app_phase1.audit('preferences.save',case when p_trip is null then 'member' else 'trip' end,coalesce(p_trip,m));
 return public.app_preferences_read(p_trip);
end $$;
revoke all on function app_import.unchanged(jsonb,jsonb) from public,anon,authenticated;
grant execute on function app_import.unchanged(jsonb,jsonb) to app_import_adapter;
revoke all on function app_import.payload(public.trip_bucket_list) from public,anon;
grant execute on function app_import.payload(public.trip_bucket_list) to authenticated,app_import_adapter;
revoke all on function public.app_import_apply(uuid,jsonb),public.app_import_undo(uuid,uuid),public.app_preferences_write(uuid,integer,jsonb,text[],integer) from public,anon,authenticated;
grant execute on function public.app_import_apply(uuid,jsonb),public.app_import_undo(uuid,uuid),public.app_preferences_write(uuid,integer,jsonb,text[],integer) to authenticated;
