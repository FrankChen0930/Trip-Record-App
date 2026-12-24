# Owner Storage switch-over — API OFF

**R5-1 fixed locally**：media forward SQL 加入 `BEFORE INSERT OR UPDATE` reference integrity triggers，非 admin 新封面只允許 NULL 或 `covers/<NEW.id>/<uuid>.(jpg|jpeg|png|webp|gif)`；UPDATE 可保留原 legacy 值。照片不可新增／改指向 Storage URL／非空裸物件 path（含 `trip-photos/`），外部 HTTP(S) URL 與 R4-4 storage_path 限制保留。`tests/db/hotfix-rls.test.mjs` 的 `R5-1 reference integrity preserves legacy values, binds new covers and rejects Storage photo retargeting` 與 `tests/db/storage-media.test.mjs` 的 `R5-1 references cannot grant known cross-group Storage objects` 提供回歸證據；原跨組重現已先確認 RED。正式 owner caller-role／hostile-reference gate 仍必須通過，lockdown 不因本機測試解除。

本文件只供 owner review／執行，本批未連線或套用。2026-12-25 owner 已把 R2 public development URL 關閉（無 custom domain），兩個 Supabase buckets 設 PRIVATE，並套用 emergency lockdown。不要重跑這些已完成的設定；`20261225000000_production_storage_state.sql` 只供 local/dev 重現。

先備份物件與 schema，取得以下 read-only listing（不要回傳媒體內容／signed URLs）：

```sql
select policyname, permissive, roles, cmd, qual, with_check
from pg_policies where schemaname='storage' order by tablename, policyname;
```

7 個舊 PERMISSIVE policies 的名稱／定義仍待 owner 提供。新 RESTRICTIVE guards 與它們 AND，因此既有 4 個 PUBLIC 無條件 CRUD 不會越過 guards。Phase 1 才根據確切名稱逐一移除 originals；本批不猜名稱、不 drop originals。若已套舊 `storage_policies_draft.sql`，保留其更嚴寫入限制並逐項驗證；新 SQL 取代該草稿的部署用途，勿同時新增套用草稿。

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

緊急失敗先停 Data API、由 owner 執行 `supabase/hotfix/storage_media_relock.sql`（可重跑），保持 buckets private／R2 public 關閉。Media rollback 用 `20261225000200_storage_media_policies.rollback.sql`，會依首次 snapshot 恢復原有 lockdown，且必須先於 core rollback，以解除 helper 依賴。任何 SQL rollback 不還原已刪除物件；物件需獨立備份。rollback 不會重開公開媒體入口。
