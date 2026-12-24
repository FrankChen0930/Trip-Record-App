# Owner Storage switch-over — API OFF

**R5-1 fixed locally**：media forward SQL 加入 `BEFORE INSERT OR UPDATE` reference integrity triggers，非 admin 新封面只允許 NULL 或 `covers/<NEW.id>/<uuid>.(jpg|jpeg|png|webp|gif)`；UPDATE 可保留原 legacy 值。照片不可新增／改指向 Storage URL／非空裸物件 path（含 `trip-photos/`），外部 HTTP(S) URL 與 R4-4 storage_path 限制保留。`tests/db/hotfix-rls.test.mjs` 的 `R5-1 reference integrity preserves legacy values, binds new covers and rejects Storage photo retargeting` 與 `tests/db/storage-media.test.mjs` 的 `R5-1 references cannot grant known cross-group Storage objects` 提供回歸證據；原跨組重現已先確認 RED。正式 owner caller-role／hostile-reference gate 仍必須通過，lockdown 不因本機測試解除。

本文件只供 owner review／執行，本批未連線或套用。2026-12-25 owner 已把 R2 public development URL 關閉（無 custom domain），兩個 Supabase buckets 設 PRIVATE，並套用 emergency lockdown。不要重跑這些已完成的設定；`20261225000000_production_storage_state.sql` 只供 local/dev 重現。

先備份物件與 schema，執行 read-only `supabase/hotfix/storage_policy_preflight_readonly.sql`。它列出 **所有 storage tables**（objects、buckets、multipart、prefixes 等）的 table/name/permissive/roles/cmd/qual/with_check，也列出所有 bucket IDs／public flags。最後一列比較 storage.objects 與 owner-reported 2026-12-25 的確切八個 policies，輸出 MATCH 或 DRIFT，差異只列 policy names。詳細定義見 [production inventory](HOTFIX_1_0_DESIGN.md#storage-policy-inventory-production-2026-12-25)。re-verify at apply time；這是 owner 回報，並非本機獨立查詢正式環境。

Fingerprint 正規化為 lower-case、whitespace-collapsed，容忍 `::text` casts；policy names、roles、command、permissive 與 NULL WITH CHECK 仍須精確相同。初次 switch-over 的 DO guard 要求八個 policies MATCH；重跑要求七個 legacy + 十二個 hotfix（lockdown 可有可無），不接受未知 policies。DRIFT 會 raise exception，整個交易必須 ROLLBACK。只有 owner 完整審查新 inventory／差異、修改並重新 review SQL 後，才可明確把該檔 DO block 的 `owner_override_drift boolean := false` 改為 `true`；不得用 session setting 或略過檢查。Cleanup／cleanup rollback 各自有同樣預設 false 的 flag，不能因本機測試通過而開啟。

七個舊 PERMISSIVE policies 是 `Public Delete/Update Covers`、`Public Insert Covers`、`Public Read Covers`、`all 156oi09_0`、`all 156oi09_1`、`all 156oi09_2`、`all 156oi09_3`。新 RESTRICTIVE guards 與它們 AND，故四個 unconditional PUBLIC CRUD 不會越過 guards。初次 switch-over 保留七個 originals；下方 optional cleanup 才逐一以 exact name 移除。若已套舊 `storage_policies_draft.sql` 或有其他 objects policies，guard 應拒絕；owner 先 inventory／審查相容性，不要同時新增舊草稿。

部署已 review 的 app，確認 R2 server credentials 可 GetObject／PutObject／DeleteObject、bucket 正確、GET CORS 允許 app origin。`NEXT_PUBLIC_R2_PUBLIC_URL` 仍可存在但 optional／unused；不重開 public delivery。先完成 core RLS forward 與 public SQL gate。媒體 helper 依賴 core helpers；core/postcheck 已明列本次 review 的 media helper signature；未知 SECURITY DEFINER guard 仍保留。要 rollback core，先停 API、media rollback，再 core rollback／forward，最後 media forward。

下列是**同一連線、單一外層交易**的 owner switch-over block。SYNTHETIC UUID 都是 placeholders，必須在 owner 私有 SQL session 替換為經確認的 caller／trip／object name；文件沒有正式識別資料。空 buckets 或錯誤 caller 可能造成假通過，必須為允許／拒絕都指定已存在 objects，並檢查正例非零。不可在 SQL Editor 分開送出而遺失交易。

```sql
begin;
-- psql: \set ON_ERROR_STOP on (在 BEGIN 前設；任何非預期錯誤 -> ROLLBACK)
-- psql: \i supabase/hotfix/20261225000200_storage_media_policies.sql
-- SQL Editor: 在這裡貼完整 forward SQL；該檔刻意沒有 BEGIN/COMMIT。

-- Lockdown 仍在：即使 authenticated admin SELECT 也必須零列。
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
select count(*) from storage.objects where bucket_id in ('trip-covers','trip-photos'); -- 0
reset role;

-- 候選解鎖僅存在 savepoint 內：所有角色驗證後必須 rollback TO。
savepoint candidate_media;
drop policy trip_record_emergency_lockdown on storage.objects;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select count(*) from storage.objects where bucket_id in ('trip-covers','trip-photos'); -- 0
reset role;

set local role authenticated;
-- unbound authenticated
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000999","role":"authenticated"}';
select count(*) from storage.objects where bucket_id in ('trip-covers','trip-photos'); -- 0
-- member A: 指定 own cover／legacy photo 都應 true，他組都應 false。
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
select exists(select 1 from storage.objects where bucket_id='trip-covers' and name='covers/00000000-0000-4000-8000-000000000040/a.jpg') as own_cover;
select exists(select 1 from storage.objects where bucket_id='trip-photos' and name='legacy/a.jpg') as own_photo;
select exists(select 1 from storage.objects where bucket_id='trip-covers' and name='covers/00000000-0000-4000-8000-000000000041/b.jpg') as other_cover;
select exists(select 1 from storage.objects where bucket_id='trip-photos' and name='legacy/b.jpg') as other_photo;
-- 必要 hostile-reference gate（R5-1；兩項都必須精確得到 42501 reason）：
reset role;
savepoint reference_injection;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$ begin
 begin
  update public.trips set cover_url='https://synthetic.supabase.test/storage/v1/object/public/trip-covers/covers/00000000-0000-4000-8000-000000000041/b.jpg'
   where id='00000000-0000-4000-8000-000000000040';
  raise exception 'EXPECTED_COVER_REFERENCE_REJECTION_MISSING';
 exception when insufficient_privilege then
  if sqlerrm <> 'HOTFIX_COVER_REFERENCE_INVALID' then raise; end if;
 end;
 begin
  insert into public.trip_photos(trip_id,url,is_storage) values(
   '00000000-0000-4000-8000-000000000040',
   'https://synthetic.supabase.test/storage/v1/object/public/trip-photos/legacy/b.jpg',false);
  raise exception 'EXPECTED_PHOTO_REFERENCE_REJECTION_MISSING';
 exception when insufficient_privilege then
  if sqlerrm <> 'HOTFIX_PHOTO_STORAGE_REFERENCE_FORBIDDEN' then raise; end if;
 end;
end $$;
select not exists(select 1 from storage.objects where bucket_id='trip-covers'
 and name='covers/00000000-0000-4000-8000-000000000041/b.jpg') as must_remain_denied; -- true
select not exists(select 1 from storage.objects where bucket_id='trip-photos'
 and name='legacy/b.jpg') as must_remain_denied; -- true
rollback to savepoint reference_injection;
release savepoint reference_injection;
set local role authenticated;
-- other-group member B: 上述結果應反向。
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000022","role":"authenticated"}';
select bucket_id,count(*) from storage.objects where bucket_id in ('trip-covers','trip-photos') group by bucket_id;
-- admin: 應等於 owner 在同交易查得的總數，不能只判斷非零。
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
select bucket_id,count(*) from storage.objects where bucket_id in ('trip-covers','trip-photos') group by bucket_id;
reset role;
select bucket_id,count(*) from storage.objects where bucket_id in ('trip-covers','trip-photos') group by bucket_id;

-- owner 另外跑下方寫入矩陣，每次測試以 savepoint 隔離、然後 rollback TO。
-- 所有預期結果核對後：
rollback to savepoint candidate_media; -- 恢復 lockdown，撤銷全部測試寫入。
release savepoint candidate_media;
-- owner 再確認 lockdown 存在、所有 checks 通過；任一不符 -> ROLLBACK（不要繼續）。
select policyname from pg_policies where schemaname='storage' and tablename='objects'
 and policyname='trip_record_emergency_lockdown'; -- exactly one
-- 只有此刻才正式解鎖（explicit owner step）：
drop policy trip_record_emergency_lockdown on storage.objects;
-- 再跑 anon/unbound=0、A/B 正反例及 admin=owner 總數的 read checks。
-- 確認全部符合才送出下一行；不是自動無條件 commit 的腳本。
commit;
-- 任一失敗：rollback; （整個 forward 與解鎖都撤回，原 lockdown 留存）
```

候選期間的寫入矩陣：anon／unbound 對兩 buckets INSERT 拒絕、UPDATE／DELETE 零列；member 可 INSERT `covers/<accessible trip>/<uuid>.ext`，UPDATE／DELETE 需 own UID 且原／新 path 均可存取；他組 INSERT／移動拒絕、他組 UPDATE／DELETE 零列、legacy cover destructive writes 零列、trip-photos INSERT 拒絕及 UPDATE／DELETE 零列。Admin 讀所有、可維護 legacy covers、可刪 legacy photos，但 trip-photos INSERT／UPDATE 拒絕。每項用合成 object metadata 列與 `SAVEPOINT write_probe`，預期 SQLSTATE 42501 後先 `ROLLBACK TO write_probe; RESET ROLE;` 再測下一項。僅 SELECT 不證明寫入安全。PGlite 提供同樣矩陣的本機自動斷言，不取代本 gate。

commit 後 owner 才重新啟用 Data API，再驗真 JWT + Storage SDK signed download、album 縮圖／原圖／影片、首頁／旅程／支出封面、新 trip 封面 upload、photo upload/delete、A 不能讀 B 媒體、anon／unbound denied。複製已簽 URL 在到期前可使用是設計 residual；不要把 token／key／URL 寫 log。R2 revoke 新簽發即拒絕，但舊 URL 最長 15 分鐘有效，已下載副本無法追回。

Optional later cleanup（初次 switch-over、caller gate 與實際 smoke 全部驗證後，owner 另選維護時段、API OFF）：

1. 重新執行 preflight 的所有 inventory queries。初始八政策 fingerprint 此時預期為 DRIFT，因為 hotfix 已安裝；cleanup 自己的 DO guard 比對七個 legacy + 十二個 hotfix（19 個），或另有 lockdown（20 個）。任何非目標 bucket 都要先審查：移除四個 `all 156oi09_*` 後，storage.objects 對那些 buckets **沒有 permissive policy，所有 client CRUD 預設拒絕**，authenticated admin 也一樣。這不修改其他 storage tables 的 policies、其他 buckets 的 public delivery 設定或高權限 DB owner 權限。
2. 在同一 owner session 設定下列七個 fixture settings；用 owner 私有資料替換 placeholders。Own／other 兩組 cover/photo 都必須存在且不同；member 必須屬於 own group，admin 必須是有效 app admin，unbound 必須無成員綁定。空資料或錯誤 fixtures 會拒絕 cleanup，不可跳過正例。

```sql
select set_config('app_hotfix.check_member','00000000-0000-4000-8000-000000000002',false);
select set_config('app_hotfix.check_admin','00000000-0000-4000-8000-000000000001',false);
select set_config('app_hotfix.check_unbound','00000000-0000-4000-8000-000000000999',false);
select set_config('app_hotfix.check_own_cover','covers/00000000-0000-4000-8000-000000000040/a.jpg',false);
select set_config('app_hotfix.check_other_cover','covers/00000000-0000-4000-8000-000000000041/b.jpg',false);
select set_config('app_hotfix.check_own_photo','legacy/a.jpg',false);
select set_config('app_hotfix.check_other_photo','legacy/b.jpg',false);
```

3. Owner 執行 `supabase/hotfix/20261225000300_storage_legacy_policy_cleanup.sql` 的完整單一交易。它先 assert fingerprint，再逐一 DROP 七個 exact names，再以 anon／unbound／member own 與 other／admin 執行 read assertions，核對 admin 與 owner media 總數，並確認 non-media client reads denied。Lockdown 若仍在，僅在此未提交交易暫時移除以測 caller，commit 前重新建立，其他 sessions 不會看到空窗。任一錯誤立刻 `ROLLBACK;`，七個 originals 保留。沿用上方 savepoint 寫入矩陣，另驗 non-media INSERT 拒絕、UPDATE／DELETE 零列，再執行真實 SDK smoke。
4. 如只需撤回 cleanup，API OFF，執行 `20261225000300_storage_legacy_policy_cleanup.rollback.sql`。它只接受十二個 hotfix（lockdown optional），確認 restrictive guards 存在後，原樣重建七個 originals。這是 **pre-cleanup state，並非 pre-hotfix state**；兩個媒體 buckets 仍受 hotfix guards 約束，non-media client access 會恢復原先寬鬆狀態。若 restrictive guards 已移除，禁止執行此 rollback。

完整 emergency pre-hotfix restore path（保持 API OFF）：

1. Owner 先執行 `supabase/hotfix/storage_media_relock.sql`。它在一個交易重建確切 restrictive lockdown、確保 RLS ON，保持兩 buckets private。確認 anon／authenticated 對兩 buckets 零列。
2. 執行 `20261225000200_storage_media_policies.rollback.sql`，先建立 lockdown 再移除十二個 hotfix policies／media helper 依賴，保留 core photo path guard。若 cleanup 已做過，七個 legacy 此時仍不存在；不需要為了安全而重建它們。
3. **Optional** 要精確恢復 owner 記錄的八政策狀態時，在 lockdown 存在且定義與 production inventory 相同的前提下，owner 另開交易，僅複製 local baseline 的七個 quoted-name `CREATE POLICY` 定義（見下方）；先用 pg_policies 確認七個皆不存在，不得 drop 或覆蓋未知 policies。這個 emergency 恢復只因 lockdown 仍存在才安全。若只做 cleanup rollback，必須在 hotfix restrictive policies 還存在時使用其專用 rollback，不能在此步直接執行該檔。
4. 若需 core rollback，現在才執行 `20261225000100_hotfix_rls.rollback.sql`。最後重跑 preflight 必須 MATCH，並再次驗證 anon／authenticated 媒體零列。Never re-open buckets to public；R2 public delivery 保持 OFF。任一失敗保持 API OFF／lockdown 並人工審查。

Emergency optional legacy recreation（步驟 3；不要重跑整份 local/dev baseline）：

```sql
begin;
-- Fail closed if the emergency guard or private/RLS state drifted.
do $$ begin
 if not exists(select 1 from pg_catalog.pg_policies
  where schemaname='storage' and tablename='objects'
  and policyname='trip_record_emergency_lockdown' and permissive='RESTRICTIVE'
  and roles=array['anon','authenticated']::name[] and cmd='ALL'
  and regexp_replace(replace(lower(qual),'::text',''),'\s+',' ','g') =
   '(bucket_id <> all (array[''trip-covers'', ''trip-photos'']))'
  and regexp_replace(replace(lower(with_check),'::text',''),'\s+',' ','g') =
   '(bucket_id <> all (array[''trip-covers'', ''trip-photos'']))')
 or not (select relrowsecurity from pg_catalog.pg_class where oid='storage.objects'::regclass)
 or (select count(*) from storage.buckets where id in ('trip-covers','trip-photos') and public=false)<>2 then
  raise exception 'EMERGENCY_LOCKDOWN_OR_PRIVATE_STATE_REQUIRED';
 end if;
end $$;
create policy "Public Delete/Update Covers" on storage.objects as permissive for all to public using (bucket_id = 'trip-covers'::text);
create policy "Public Insert Covers" on storage.objects as permissive for insert to public with check (bucket_id = 'trip-covers'::text);
create policy "Public Read Covers" on storage.objects as permissive for select to public using (bucket_id = 'trip-covers'::text);
create policy "all 156oi09_0" on storage.objects as permissive for select to public using (true);
create policy "all 156oi09_1" on storage.objects as permissive for insert to public with check (true);
create policy "all 156oi09_2" on storage.objects as permissive for update to public using (true);
create policy "all 156oi09_3" on storage.objects as permissive for delete to public using (true);
commit;
```

任何 SQL rollback 不還原已刪除物件；物件需獨立備份。已簽 URLs 與下載副本的 residual 不變。
