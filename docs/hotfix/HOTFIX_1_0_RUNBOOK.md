# Hotfix 1.0 B5 — Owner 部署操作手冊（RC9 candidate）

> **2026-12-26：候選改為 `hotfix-1.0-rc9`（[RC9 readiness](HOTFIX_RC9_READINESS.md)）。** 下文的「RC8 candidate」、「RC8 SHA」一律改用 RC9；步驟與順序不變。不要部署 RC8：它的 `storage_media_relock.sql` 會失敗，備忘也可能遺失。

日期：2026-12-25；預定操作：2026-12-26（Asia/Taipei）。**目前 NO-GO：八表本地校正已完成；正式 UUID ACL／caller gates、OAuth、Realtime 與手機真機驗收尚未完成。** 本手冊是人類 owner 的操作計畫，本文件工作沒有連線正式服務、部署或套 SQL。所有正式操作由 owner 在私有介面進行；不將憑證交給 agent。

候選：`hotfix/1.0-security`，本機 tag `hotfix-1.0-rc9`（RC8 之後含 `e70ebab`、`c4fabfd`）。舊 production 基準：`c3c6686`。不 merge main；repo 公開且 main 自動部署，勿在公開 repo／Vercel logs 貼 secrets、真實 email、UID、票券、URL hash、signed URL、完整 HAR。本文 UUID、email、路徑都是合成 placeholders；owner 僅在私有 SQL session 換成已核對的 fixture，對外只給去識別化角色、PASS/FAIL、counts、SQLSTATE。不得直接拿 placeholder 執行正式寫入。

規格依據：authoritative `docs/spec/Trip_Record_Phase_1_2_Spec.md` §0.1（先核 schema／保留窄權限）、§1.1／§1.3（Google 驗證不等於平台資格／保留歷史綁定）、§2.1(1–6)（DB／API／Storage／Realtime／session 邊界）、§8（既有繁中、三主題及 BottomTabs）、§11.1（證據與未驗證界線）。本 hotfix 不宣稱完成 Phase 1 細分同行權限或 maintenance-mode 模型。本 checkout 的 `docs/spec/Trip_Record_Phase_1_2_Spec.md` 為正式規格，schema 校正摘要見 `docs/database/SCHEMA.md`。下列已抄錄必要判斷，不需為操作另開文件。背景：[既有部署設計](HOTFIX_1_0_DEPLOYMENT.md)、[Storage 詳解](STORAGE_MEDIA_SWITCHOVER.md)、[Realtime 詳解](REALTIME_RISK.md)。

每一步均列目的、位置、操作、預期、停止／回滾與 production impact。**任何 media incident：Data API OFF，第一個 SQL 動作是 `supabase/hotfix/storage_media_relock.sql`；再診斷或 rollback。** Data API OFF 不等於 Auth、Storage、R2 或獨立 Realtime 停止；舊 signed URLs 最多仍有效 15 分鐘，已下載副本無法追回。

## 0 Preconditions & go/no-go checklist

### 0.1 鎖定候選與值班人員

- 目的：避免錯版本或無人可關閉服務。位置：WSL terminal＋owner 私有工作紀錄。Production impact：**no**。
- 操作（不讀任何 `.env*`、不 fetch、不 install）：

```sh
cd /home/frank/projects/travel-record-project/my-trip-app-hotfix
git status --short
git branch --show-current
git rev-parse HEAD
git diff --stat
git rev-parse 'hotfix-1.0-rc9^{commit}'   # 必須等於 HEAD；不建立／移動 tags
```

- 預期：branch=`hotfix/1.0-security`；HEAD 等於 `hotfix-1.0-rc9` 指到的 commit，且工作區乾淨。Owner、coordinator、一位朋友測試者都在線；另備未綁定及他組非 admin 測試身分，私有紀錄指定誰能操作 Supabase／Vercel／Google、誰下 STOP，開始／結束時間與聯絡方式。
- 停止：SHA 不同、未審查異動、無 owner 或朋友在線。不要 commit／push／merge；請 coordinator 重新發候選。

### 0.15 緊急 Realtime 單表止曝（先於備份及 core）

- 目的：先前確認只有 public.trip_itinerary 發布，但 owner 可能已在 Dashboard 移除；該表 RLS disabled；Data API OFF 不會阻擋 anon-key subscriber 收取變更。位置：owner SQL Editor，postgres。Production impact：**yes**（只移除 publication membership，不刪 rows）。
- 操作：審查完整 `supabase/hotfix/realtime_drop_trip_itinerary_only.sql` 後執行；不需要 core marker。交易內先後都有唯讀 membership 查詢；拒絕 all-table/schema publications 與 OID drift，只 DROP public.trip_itinerary，不動未知表。
- 預期：只發布 itinerary 的現況變成空 membership，其他 entries 若存在原樣保留；私有首次 snapshot 保留。若 Dashboard 已移除且沒有腳本 snapshot，記錄 `was_published=false` 並 NOTICE `REALTIME_ALREADY_UNPUBLISHED`，安全跳過，不改 membership；Dashboard 本身不會產生此 snapshot。若 publication 整個不存在，記錄 NULL OID／false 並 NOTICE `REALTIME_PUBLICATION_ABSENT`，不建立 publication。保存去識別化前後結果。
- 唯讀判讀：preflight／postcheck 的 `publication_status` 區分 `published`／`not published`／`publication absent`／`all-tables`／`schema-scoped`；後兩者仍是必須停止審查的 scope drift，不能當成安全跳過。
- 停止：任何 scope／OID drift → ROLLBACK，交 coordinator。`.rollback.sql` 僅在自身 snapshot 的 `was_published=true` 時加回 itinerary，會重新開啟未受 RLS 保護的 Realtime 暴露；false 不加回，absent 不建立 publication。無 snapshot（含空 snapshot）一律 `REALTIME_RESTORE_SNAPSHOT_REQUIRED`；publication OID 改變一律 `REALTIME_PUBLICATION_DRIFT`。不作日常 rollback，由 owner 明確接受風險才用。
- 回滾順序防護（規格 §0.1、§2.1(2/6)、A07）：只要 00400 的私有 snapshot 有紀錄，urgent rollback 一律拒絕 `REALTIME_00400_SNAPSHOT_ACTIVE`。00400 rollback 保留 snapshot，因此執行後防護仍有效；不要刪 snapshot 繞過。交 coordinator 審查後續還原需求，避免跨腳本重開暴露。

**RC8 必要順序：緊急 Realtime drop → fresh backups／reconcile → preflight → 00100 → 00500 → 00600 → optional 00400 → Storage 00200／caller validation → Data API gate → 真實 OAuth／媒體／Realtime smoke。** 00300 Storage cleanup 仍為獨立後續可選步驟。所有 SQL 草稿均未由 agent 套正式環境。

### 0.2 備份與維護窗

- 目的：確認資料／物件有可還原副本。位置：owner WSL terminal（已配置私有 PGSERVICE、互動密碼、repo 外加密磁碟）＋Supabase Dashboard → Storage。Production impact：**yes**（owner 備份唯讀正式資料，有 I/O；不改 rows）。
- 操作：暫停共編；owner 設定 repo 外**已加密且已解鎖**的 `BACKUP_DIR`，以 PG17 相容工具執行；以下只供 owner，不由 agent 執行，不把連線字串／密碼放 command arguments：

```sh
pg_dump --version
pg_dump --format=custom --file="$BACKUP_DIR/pre-hotfix.dump"
pg_dump --schema-only --file="$BACKUP_DIR/pre-hotfix-schema.sql"
pg_restore --list "$BACKUP_DIR/pre-hotfix.dump"
sha256sum "$BACKUP_DIR/pre-hotfix.dump" "$BACKUP_DIR/pre-hotfix-schema.sql"
```

- 預期：fresh encrypted DB backup、checksum、時間、受控副本、解密／隔離還原驗證均有證據；`pg_restore --list` 成功本身不足。另有同批 Supabase Storage（covers／legacy photos）及 R2 原圖／縮圖／影片的物件備份、inventory、checksum、還原抽查與時間差說明；DB dump 不含物件。私有記錄逐項填「已備份／未備份／缺口及 owner 決定」，未備份不能填完成。
- 停止：無 fresh 可還原 DB 備份、物件缺口未釐清、schema-only 未審查；維持 OFF。SQL rollback 不恢復已刪物件，不可代替備份。

### 0.3 確認防護現況

- 目的：在安全維護狀態準備。位置：Supabase Dashboard → Integrations → Data API（部分版面位於 Project Settings → Data API）及 Storage → Buckets；SQL Editor。Production impact：**no**（確認）；需要關閉開關／relock 時 **yes**。
- 操作：確認 Data API=`Disabled`；`trip-covers`／`trip-photos` 都 private；owner 已回報 R2 public development URL OFF、無 custom domain，維持現況。SQL Editor 以 postgres 執行下列唯讀 query：

```sql
begin read only;
select id,public from storage.buckets where id in ('trip-covers','trip-photos');
select policyname,permissive,roles,cmd,qual,with_check from pg_policies
where schemaname='storage' and tablename='objects'
 and policyname='trip_record_emergency_lockdown';
select relrowsecurity from pg_class where oid='storage.objects'::regclass;
commit;
```

- 預期：2 個 `public=false`、RLS=true；1 個 RESTRICTIVE ALL policy，roles={anon,authenticated}，USING／WITH CHECK 都排除兩 media buckets。完整定義由 §1 fingerprint 確認。
- 停止：Data API ON 時先 owner 關閉；lockdown 缺失／異常時先貼完整 `supabase/hotfix/storage_media_relock.sql`（自帶 BEGIN/COMMIT），再重驗。不要重跑 local/dev production-state migration。

## 1 Read-only preflight — SQL Editor

### 1.1 核對八表已校正結構與其餘環境漂移

- 目的：八表 81 欄／18 constraints／10 indexes 已依 owner metadata 校正本機；五表只有 fingerprint。正式函式位置、ACL／Auth／Storage 仍須核對。位置：Supabase SQL Editor，postgres。Production impact：**no**。
- 操作：先貼以下只列 metadata 的 SQL，將輸出私下與 fresh schema-only dump 比對；**任何依賴缺失、型別／nullable 不相容或未知 uploader 都 STOP，傳去識別化 metadata 給 coordinator**，不要為了通過 gate 猜測欄位或改資料。

```sql
begin read only;
select table_schema,table_name,column_name,data_type,udt_name,is_nullable,ordinal_position
from information_schema.columns
where (table_schema='public' and table_name in
 ('groups','group_members','trip_journals','trip_memos','wish_places',
  'trip_accommodations','trip_bucket_list','trip_expenses','trip_members',
  'trip_itinerary','trip_member_ticket_status','trip_photos','trips'))
 or (table_schema='auth' and table_name in ('users','identities'))
 or (table_schema='storage' and table_name in ('objects','buckets'))
order by table_schema,table_name,ordinal_position;
commit;
```

| 表／fingerprint | Hotfix SQL 直接欄位依賴（不是全部 app 欄位）／相容條件 |
|---|---|
| trip_accommodations — DIFF | `id` UUID、`trip_id` UUID → trips；其他 columns/defaults/constraints 仍須 dump review |
| trip_bucket_list — DIFF | `id` UUID、`trip_id` UUID |
| trip_expenses — DIFF | `id` UUID、`trip_id` UUID；帳務其他欄位仍須 app smoke |
| trip_members — DIFF | `id`,`user_id` UUID；`real_name`,`nickname`,`role`,`email`,`pin` text；`created_at` timestamptz。safe roster 回傳型別須相容、email/UID 唯一性需核對；pin 不授讀；無推測新增欄位 |
| trip_itinerary — DIFF（14→17） | `id`,`trip_id` UUID；已確認 created_at/link/phone_number；day/location/trip_id NOT NULL |
| trip_member_ticket_status — DIFF（5→6） | `id`,`itinerary_id` UUID → itinerary；已確認 updated_at；無 pair UNIQUE |
| trip_photos — DIFF（7→8） | `id`,`trip_id` UUID、`url`,`storage_path` text、`is_storage` boolean；已確認 caption；沒有 uploader 欄。若新盤點發現 uploader／owner 欄，STOP 交 coordinator 補授權設計／測試，不能假設群組可刪除 |
| trips — DIFF（8→9） | `id` UUID、**scalar** `group_id` UUID、`cover_url` text；非 group_ids 陣列；NULL group admin-only；已確認 is_multi_day |
| groups — MATCH | `id` UUID |
| group_members — MATCH | `group_id`,`member_id` UUID |
| trip_journals／trip_memos — MATCH | 各 `id`,`trip_id` UUID |
| wish_places — MATCH | `id`,`found_by` UUID（member FK，NULL-owner admin-only） |
| auth（未由上述 public fingerprints 證明） | `users.id` UUID；`identities.user_id` UUID、`provider` text、`identity_data` jsonb；`auth.uid()` 來自受驗證 JWT；verified Google email 由 identities 提供 |
| storage（另核 metadata／SDK） | objects.`id` UUID、`bucket_id`,`name` text、`owner` UUID／可正確 cast UUID（含 SDK 真正填哪欄）；測試寫入另需 `metadata` jsonb。buckets.`id` text、`public` boolean。若只有 owner_id、或 owner 未填，STOP |

MATCH 只證明當時欄名／型別／NOT NULL／順序指紋相同，**不證明** defaults、FK、ACL、triggers 或行為。上表所有 id 也供 rollback 私有 ACL snapshot 與測試定位；逐表核對 owner=postgres、沒有 inherited BYPASSRLS client role、所有 default sequences／extension function grants、exposed schemas/views/RPC、trigger bodies／owners／search_path。未知 exposed view／SECURITY DEFINER 會使 core guard 拒絕；不可跳過、不可 CASCADE、不可直接套舊 p2b。所有未逐欄核實部分維持 UNVERIFIED。

### 1.2 跑兩份唯讀檔

- 目的：檢查 aggregates、舊政策 fingerprint、publication。位置：Supabase SQL Editor，postgres。Production impact：**no**。
- 操作：依序貼**完整檔案** `supabase/hotfix/preflight_readonly.sql`、`supabase/hotfix/storage_policy_preflight_readonly.sql`；各自有 read-only transaction，不與 forward 包一起。
- 預期：duplicate_user_ids/emails=0、active_admins≥1；owner 回報基準 members=5/bound=2/unbound=3、trips=6（後續若不同須有合法變更說明）；dangling/null child／ticket 關係無未解異常。NULL group 可存在但僅 admin；legacy photo prefix、duplicate keys 不自動改資料，先 reconcile。Storage inventory 包括**所有** storage tables／buckets，初次應 `MATCH`＝7 legacy permissive＋1 emergency restrictive 的名稱、roles、cmd、permissive、qual、with_check 都符合 owner-reported baseline。
- 停止：`DRIFT`＝任一 fingerprint 欄不同／缺／多政策，或未知 aggregate／sequence／publication scope。保持 OFF／lockdown，傳 sanitized metadata／counts 給 coordinator；不要改 `owner_override_drift`、不要刪 guard。安裝 hotfix 後，這個「初始八政策」比較預期 DRIFT；重跑／cleanup 要用各檔自己的 19/20-policy guard，不能混用。

## 2 Vercel — Preview first, Production owner decision

### 2.1 只核變數名稱與 scope

- 目的：候選 app 使用最小權限憑證。位置：Vercel Dashboard → Project → Settings → Environment Variables；Google Cloud → APIs & Services → Credentials；Supabase → Authentication → Sign In / Providers → Google。Production impact：核對 **no**；修改配置及 redeploy **yes**。
- 操作：只確認下表名稱／用途／scope，不 export／print 值、不讀 `.env*`。程式 `process.env` 靜態掃描來源為 app/features/lib/scripts/next.config；shell／備份工具變數不是 app secrets。

| 名稱 | 用途與部署要求 |
|---|---|
| NEXT_PUBLIC_SUPABASE_URL | browser＋server 指向對應 Supabase project；build-time public，改後需 rebuild |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | browser＋server 使用 caller bearer／RLS 的 public anon key；不得換 service-role |
| R2_ACCOUNT_ID | server S3 endpoint account |
| R2_ACCESS_KEY_ID／R2_SECRET_ACCESS_KEY | server only；GetObject／PutObject／DeleteObject，勿 NEXT_PUBLIC_ |
| R2_BUCKET | server bucket；程式預設 trip-photos，owner 明確核對目標 |
| GOOGLE_PLACES_API_KEY | server Places API；限制 APIs／配額，無權 caller 不得消耗 quota |
| NEXT_PUBLIC_GOOGLE_MAPS_KEY | browser Maps JS key；HTTP referrer/API restrictions 配合確切 origin；不配置時有 OSM fallback，不能據此宣稱 Google Maps 已驗 |
| NEXT_PUBLIC_GOOGLE_MAP_ID | browser Google map ID；optional（程式 fallback DEMO_MAP_ID） |
| ALLOWED_ORIGINS | server API Origin allowlist；production＋選定確切 Preview origin，逗號分隔，不加 wildcard；Origin 不是授權 |
| APP_ENV | tooling validator 的 production 標記；不代表 staging 可連 production；owner 核對環境隔離 |
| NODE_ENV | Next/Vercel 管理的 runtime mode，不手動覆寫 |
| NEXT_PUBLIC_R2_PUBLIC_URL | legacy optional／unused；不要因保留變數而重開 R2 public URL |

Google OAuth Client ID／Client secret 存在 **Supabase Google provider**，不需要新增 Vercel GOOGLE_CLIENT_SECRET；程式未讀 service-role key。備份／local tooling 的 SUPABASE_DB_URL 等連線參數不加入 app deployment。Preview scope 選 **僅 hotfix/1.0-security**；Production scope 另核對，不能以 Preview 值已齊全推定 Production 已配置。方案 A 用獨立 staging project 與 synthetic media，絕不複製 production secrets；方案 B 由 owner 私下配置 production targets，API OFF 期間只驗 build／maintenance。
- 預期：變數名稱存在、對應 project／permissions／CORS 正確；GET／PUT CORS 只允許 app origins；公開傳遞維持 OFF。停止：缺值／scope 混用／不明 key 權限；不部署功能驗收，不抄值到 repo。

### 2.2 建立 Preview 並記 build provenance

- 目的：在不改 main 下建 RC8 candidate。位置：Vercel Dashboard → Project → Deployments → Create Deployment（或 Add New Deployment）。Production impact：**no**（建立 Preview；方案 B browser 呼叫正式服務屬 §5 之後 **yes**）。
- 操作：Git reference 選 `hotfix/1.0-security`，Environment 選 **Preview**，建立後 Source commit 必須=`9b5789c`，記 deployment ID、確切 Preview alias、build UTC／lockfile、build logs 成功。若 branch 未在 remote，STOP 請 coordinator 提供已授權候選；本任務不 push。使用 repo 的 lockfile 與 Next 16.5.3。Vercel 安裝還需要固定 SheetJS tarball（cdn.sheetjs.com），此為 owner 的供應商建置需求；本 worker 不連網／install。
- 預期：Ready，Google-only UI、API OFF 顯示「服務維護中，請稍後再試」；這不等於 OAuth／DB 功能通過。先依 §4 選 A/B；不要在舊 unrestricted DB 上驗 Preview。
- 停止：build failed、SHA 不符、UI 仍 Magic Link、錯誤洩漏 secrets；保留現有 Production，交 coordinator。

### 2.3 Owner promotion

- 目的：在套 SQL 前讓 production app 使用 bearer-aware RC8 candidate。位置：Vercel Dashboard → Deployments → RC8 candidate Preview → … → Promote to Production。Production impact：**yes**（production domain 指向候選）。
- 操作：owner 在 Data API OFF 下核准 promotion。先確認 Vercel promotion 對 Production env 的實際處理：若該 deployment 使用 Preview/staging 值，**不要直接 promote**；以同一 RC8 candidate Git reference 建立 Production-target build，核對 Production-scoped 變數、Source SHA／Ready 後再指派 production domain。記最終 deployment ID／Source SHA，而非只記 branch 或 tag。
- 預期：production alias=`https://trip-record-app.vercel.app` 指到 **RC8 candidate production-config build**，API OFF 維持維護狀態。停止：env 不符、別的 commit、owner 未決定；維持 OFF。App 回退見 §7，不能以 merge main 完成此步。

### 2.RC8 — 00500 legacy anon cleanup 與 00600 票券唯一鍵

00100 成功後執行完整 `20261225000500_legacy_anon_policy_cleanup.sql`：六表先鎖定，再逐一檢查 policy name/table、PERMISSIVE、roles={anon}、ALL、qual/with_check=true；缺失或漂移一律 abort，絕不刪未知政策。00100 本身必須在舊 policies 仍存在時拒絕 anon；cleanup 不是授權邊界的替代品。

接著執行 `20261225000600_ticket_status_unique.sql`：交易內 SHARE ROW EXCLUSIVE lock → duplicate group count → 非零 abort／零才 CREATE UNIQUE INDEX。不能自動修 duplicate。成功後再跑 postcheck 與票券 caller gates。App 已使用 pair select → update-by-id（多列全部更新）／insert，因此 00600 尚未套也不會再因不存在 conflict target 而 42P10；**index 前首次並行 INSERT 仍可能重複**，不得宣稱已解競態。index 後 23505 會重新查詢並更新 winner。

00500 rollback 只能在 core marker、anon table/column privileges 全無、RLS enabled 與 anon restrictive false guards 完整時重建六個政策。預設不必重建；若要重建須在 core rollback 前執行。00600 rollback 只 DROP 自己新增的 index，會恢復首次並行 INSERT 競態。

preflight/postcheck 新增 normalized lower(btrim) email collisions、空白／whitespace、ticket duplicates、六政策 fingerprint 與 UUID 函式 schema/USAGE/EXECUTE。cleanup 前六個 match，cleanup 後六個 absent 為預期；未知 policies 仍獨立審查。正式住宿 UUID 函式位置尚待 owner gate；00100 的 minimal public-default EXECUTE grant 有 ACL capture/restore，不給 anon 新權限。

## 3 SQL Editor apply order（每檔獨立交易）

### 3.1 Core RLS

- 目的：13 表最小 ACL／RLS、verified-email claim、helpers。位置：Supabase SQL Editor，以 postgres。Production impact：**yes**。
- 操作：Data API OFF、RC8 candidate app 已指向 production、§0–1 全綠後，貼完整 `supabase/hotfix/20261225000100_hotfix_rls.sql`（自帶 BEGIN/COMMIT）。不分段、不改 SQL、不從 migrations 套 baseline。
- 預期：COMMIT；13 表 RLS ON、私有 snapshot `app_hotfix_1_0` 僅 owner 可用；原資料／UUID 不重寫。
- 停止／回滾：任一 SQL error、未知 view/RPC／name collision、合法 caller 被拒或越權，立即 `ROLLBACK;`（若已 COMMIT 則保持 API OFF，先檢查 Storage 依賴）。完整撤回檔 `supabase/hotfix/20261225000100_hotfix_rls.rollback.sql`，media 已套時先 §7 的 media rollback；不可 CASCADE。

### 3.2 Core caller-role gate（不要用 postgres 成功代替）

- 目的：API OFF 時先驗實際 DB predicates。位置：Supabase SQL Editor。Production impact：**no**（以下交易都 ROLLBACK；若需準備成員 email，另由 owner 審核，屬 yes）。
- 操作：貼完整 `supabase/hotfix/postcheck_readonly.sql`。它**沒有總結 PASS 字串**；owner 必須逐列審查後在紀錄寫 PASS：13 target tables `rowsecurity=true`、`guard_count>0`（不要求 FORCE）；anon／PUBLIC 無 table/column privileges，authenticated 無 TRUNCATE 等旁路、member pin/email 不可直接讀、role/user_id/email 不可直接寫；僅 approved functions 可 EXECUTE；sequences 只有必要 USAGE，沒有 SELECT/UPDATE；default ACL／exposed schemas 不留旁路。

先 owner 私下填 fixtures 表：admin、非 admin A、他組非 admin B、未綁定 U 的 Auth UID；A/B 各自的 group、trip、member；NULL-group trip；兩組存在的 covers/photos 及 admin owner 總數。**不得以 admin 測跨組 denial**。每個 caller 另開 BEGIN/ROLLBACK，合成範例：

```sql
begin read only;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aud":"authenticated"}';
select public.app_is_active_member(), public.app_is_admin();
select public.app_can_access_trip('22222222-2222-4222-8222-222222222222'::uuid);
-- 複製本段改為 own、other、NULL-group 各一個 trip：A/B 應 true/false/false；admin 全 true；U 全 false。
select count(*) from public.trips;
-- 核對每張表的 counts 與 fixture 範圍；這裡只列 aggregates，不印資料列。
do $$ declare t text; n bigint; begin
 foreach t in array array['groups','group_members','trip_members','trips',
 'trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status',
 'trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places'] loop
 execute format('select count(*) from public.%I',t) into n;
 raise notice '% visible_count=%',t,n;
 end loop;
end $$;
rollback;
```

U：active=false/admin=false、13 表都 0；A/B：active=true/admin=false、僅其群組／旅程／self wishes；admin：active/admin=true、含 NULL-group，counts 與 owner inventory 一致。再獨立執行兩個 anon 負例，每次預期 42501 後立即 `ROLLBACK;`：

```sql
begin read only;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select count(*) from public.trips; -- permission denied，42501
rollback;
```

```sql
begin read only;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select public.app_is_active_member(); -- permission denied，42501
rollback;
```

合法 member 也須證明敏感欄位拒絕；各句另開相同 caller transaction，`select pin from public.trip_members;`、`select email from public.trip_members;`、`update public.trip_members set role=role where false;` 都應 42501（即使 WHERE false 仍需 column privilege）。不可用 `select *` 作合法名冊驗收；合法路徑為 `select count(*) from public.app_list_members();`。

以下 A 的 cross-group 寫入與 own 正例只動 fixture、最後 rollback；trip name 等 app 欄位必須先 §1 dump 核實：

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aud":"authenticated"}';
update public.trips set group_id=group_id
where id='22222222-2222-4222-8222-222222222222' returning id; -- own：恰 1，記 count，不分享 ID
update public.trips set group_id=group_id
where id='33333333-3333-4333-8333-333333333333' returning id; -- other：0
savepoint deny_move;
update public.trips set group_id='44444444-4444-4444-8444-444444444444'
where id='22222222-2222-4222-8222-222222222222'; -- other group：42501
rollback to savepoint deny_move;
rollback;
```

- 預期：上述全部符合；13 表 legal INSERT RETURNING／children CRUD／cross-group INSERT 和搬移另於 §6 合成測試旅程驗收。Claim 必須核對 `auth.identities` verified Google，不能僅設 JWT email；不要偽造正式 identities。Owner 私下核對預填 email 與原 member UUID（如 `friend-a@example.test` 只是文件示例），已有 role/user_id 保留，不按 PIN／暱稱綁定。email 無重複、至少一個唯一已綁 admin；無 email 編輯 UI，不猜 UID、不重建 member。
- 停止／回滾：任何負例成功、正例為 0、未核實 fixture，保持 OFF，記 SQLSTATE/count，交 coordinator；已套 core 是否撤回按 §7，不能放寬 grants 求通過。

### 3.3 Media — 唯一一次 in-transaction switchover

- 目的：保留舊 7 policies、建立 12 guards／reference triggers，驗證後才解除 lockdown。位置：Supabase SQL Editor，**同一 postgres 連線、單一送出內容**。Production impact：**yes**（DDL；metadata 探針皆撤回，解鎖只於最後 commit 生效）。
- 操作：下面完整 block 中，在指定位置貼 `supabase/hotfix/20261225000200_storage_media_policies.sql` 全文；該檔**沒有 BEGIN/COMMIT**，必須保留外層交易。使用 owner 私下已核對 fixtures，兩組 cover/photo 必須存在且有可讀正例，不可用空 bucket 假通過。把下一節寫入矩陣 SQL 放進 `candidate_media` savepoint 的指定位置。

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

-- 在此插入本手冊 §3.3a 的完整寫入矩陣 SQL（同一送出內容、同一交易）。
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

- 預期：lockdown 未移除前 admin=0；候選期間 anon/U=0、A own=true／other=false、B 反向、admin=owner 兩 bucket 各自總數；兩個 hostile-reference 精確 42501 reason，兩個 must_remain_denied=true；所有寫入矩陣通過。rollback to candidate 後 lockdown 恰 1，final read checks 再同樣通過才 COMMIT。postcheck 重跑須有 `hotfix_cover_reference`／`hotfix_photo_reference` enabled triggers、invoker／空 search_path，12 media policies；兩 buckets private。
- 停止／回滾：任何錯誤／正例 0／期望拒絕卻成功→整個 `ROLLBACK;`，保留原 lockdown，不可刪 savepoint 或 guard。已 commit 的媒體事故：**Data API OFF → `supabase/hotfix/storage_media_relock.sql` → `supabase/hotfix/20261225000200_storage_media_policies.rollback.sql`**（自帶交易；先 relock 再移除 policies／helpers／triggers，還原 core photo path guard）。R2 public 一律維持 OFF。

### 3.3a Storage metadata 寫入矩陣（嵌入前節，不獨立 COMMIT）

- 目的：證明 CRUD 而非只有 SELECT；不操作真實物件位元組。位置：同一 SQL Editor candidate_media savepoint。Production impact：**no persistent writes**；同一部署交易會持有鎖。
- 操作：owner 私下替換 A/B/U/admin UID、own trip、other trip、既存 legacy cover/photo object names；下列 UUID 路徑保留為 synthetic 新 metadata。驗證 §1 的 storage SDK owner／metadata 欄後才執行。每個 expected-error 子區塊會 catch **僅 42501**，其他錯誤使交易失敗；每組最後 rollback 探針。下列 helper 是臨時 SQL 測試邏輯，非安裝 RPC。

```sql
-- A：正例 + 搬移負例；嵌於 candidate_media 裡
reset role;
savepoint write_probe;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$ declare n bigint; begin
 insert into storage.objects(bucket_id,name,owner,metadata) values
 ('trip-covers','covers/00000000-0000-4000-8000-000000000040/55555555-5555-4555-8555-555555555555.jpg',auth.uid(),'{"synthetic":true}');
 update storage.objects set metadata='{"synthetic":true}' where bucket_id='trip-covers'
 and name='covers/00000000-0000-4000-8000-000000000040/55555555-5555-4555-8555-555555555555.jpg';
 get diagnostics n=row_count; if n<>1 then raise exception 'OWN_UPDATE_EXPECTED_ONE'; end if;
 begin
  update storage.objects set bucket_id='trip-photos' where bucket_id='trip-covers'
  and name='covers/00000000-0000-4000-8000-000000000040/55555555-5555-4555-8555-555555555555.jpg';
  raise exception 'BUCKET_MOVE_NOT_DENIED';
 exception when insufficient_privilege then null; end;
 begin
  update storage.objects set name='covers/00000000-0000-4000-8000-000000000041/55555555-5555-4555-8555-555555555555.jpg'
  where bucket_id='trip-covers' and name='covers/00000000-0000-4000-8000-000000000040/55555555-5555-4555-8555-555555555555.jpg';
  raise exception 'GROUP_MOVE_NOT_DENIED';
 exception when insufficient_privilege then null; end;
 begin
  insert into storage.objects(bucket_id,name,owner) values('trip-covers',
  'covers/00000000-0000-4000-8000-000000000041/66666666-6666-4666-8666-666666666666.jpg',auth.uid());
  raise exception 'OTHER_INSERT_NOT_DENIED';
 exception when insufficient_privilege then null; end;
 begin
  insert into storage.objects(bucket_id,name,owner) values('trip-photos','synthetic-probe.jpg',auth.uid());
  raise exception 'PHOTO_INSERT_NOT_DENIED';
 exception when insufficient_privilege then null; end;
 -- 他組 cover／legacy cover／legacy photo 均不可 destructive write
 update storage.objects set name=name where
 (bucket_id='trip-covers' and name in ('covers/00000000-0000-4000-8000-000000000041/b.jpg','covers/legacy.jpg'))
 or (bucket_id='trip-photos' and name='legacy/a.jpg');
 get diagnostics n=row_count; if n<>0 then raise exception 'FORBIDDEN_UPDATE_NONZERO'; end if;
 delete from storage.objects where
 (bucket_id='trip-covers' and name in ('covers/00000000-0000-4000-8000-000000000041/b.jpg','covers/legacy.jpg'))
 or (bucket_id='trip-photos' and name='legacy/a.jpg');
 get diagnostics n=row_count; if n<>0 then raise exception 'FORBIDDEN_DELETE_NONZERO'; end if;
 delete from storage.objects where bucket_id='trip-covers'
 and name='covers/00000000-0000-4000-8000-000000000040/55555555-5555-4555-8555-555555555555.jpg';
 get diagnostics n=row_count; if n<>1 then raise exception 'OWN_DELETE_EXPECTED_ONE'; end if;
end $$;
rollback to savepoint write_probe;
release savepoint write_probe;
reset role;
```

再用以下 block 分別跑 anon（無 sub）、authenticated U。每次改 caller role／claims，各自 savepoint；應兩 INSERT=42501、UPDATE/DELETE=0。

```sql
savepoint write_probe;
set local role anon; -- 第二次改 authenticated
set local request.jwt.claims = '{"role":"anon"}'; -- 第二次用已核實 U UID
-- U 格式：{"sub":"00000000-0000-4000-8000-000000000999","role":"authenticated"}
do $$ declare b text; n bigint; begin
 foreach b in array array['trip-covers','trip-photos'] loop
  begin
   insert into storage.objects(bucket_id,name,owner) values(b,'synthetic-probe.jpg',auth.uid());
   raise exception 'INSERT_NOT_DENIED';
  exception when insufficient_privilege then null; end;
 end loop;
 update storage.objects set name=name where bucket_id in ('trip-covers','trip-photos');
 get diagnostics n=row_count; if n<>0 then raise exception 'UPDATE_NONZERO'; end if;
 delete from storage.objects where bucket_id in ('trip-covers','trip-photos');
 get diagnostics n=row_count; if n<>0 then raise exception 'DELETE_NONZERO'; end if;
end $$;
rollback to savepoint write_probe;
release savepoint write_probe;
reset role;
```

Owner 還需以同一 A block 反向替換 B／own／other 測一次；admin block 如下（legacy fixtures 必須存在）：

```sql
savepoint write_probe;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ declare n bigint; begin
 update storage.objects set name=name where bucket_id='trip-covers' and name='covers/legacy.jpg';
 get diagnostics n=row_count; if n<>1 then raise exception 'ADMIN_COVER_EXPECTED_ONE'; end if;
 delete from storage.objects where bucket_id='trip-photos' and name='legacy/a.jpg';
 get diagnostics n=row_count; if n<>1 then raise exception 'ADMIN_PHOTO_DELETE_EXPECTED_ONE'; end if;
 begin
  insert into storage.objects(bucket_id,name,owner) values('trip-photos','synthetic-probe.jpg',auth.uid());
  raise exception 'ADMIN_PHOTO_INSERT_NOT_DENIED';
 exception when insufficient_privilege then null; end;
 update storage.objects set name=name where bucket_id='trip-photos' and name='legacy/b.jpg';
 get diagnostics n=row_count; if n<>0 then raise exception 'ADMIN_PHOTO_UPDATE_NONZERO'; end if;
end $$;
rollback to savepoint write_probe;
release savepoint write_probe;
reset role;
```

Ownership 負例（仍放在 candidate_media 內，owner 私下替換 UID／own trip）：

```sql
reset role;
savepoint write_probe;
insert into storage.objects(bucket_id,name,owner) values('trip-covers',
 'covers/00000000-0000-4000-8000-000000000040/77777777-7777-4777-8777-777777777777.jpg',
 '00000000-0000-4000-8000-000000000001'); -- owner=admin，A 有 trip access 但不擁有物件
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$ declare n bigint; begin
 update storage.objects set name=name where bucket_id='trip-covers'
 and name='covers/00000000-0000-4000-8000-000000000040/77777777-7777-4777-8777-777777777777.jpg';
 get diagnostics n=row_count; if n<>0 then raise exception 'NONOWNER_UPDATE_NONZERO'; end if;
 delete from storage.objects where bucket_id='trip-covers'
 and name='covers/00000000-0000-4000-8000-000000000040/77777777-7777-4777-8777-777777777777.jpg';
 get diagnostics n=row_count; if n<>0 then raise exception 'NONOWNER_DELETE_NONZERO'; end if;
end $$;
rollback to savepoint write_probe;
release savepoint write_probe;
reset role;
```

若缺 legacy fixture／任一正例不成立，不能跳過驗收，維持 lockdown 請 coordinator 排定 synthetic staging 驗證。
- 預期：全部 DO 成功且 row counts 符合；沒有 persistent test metadata。停止：任何 exception，整個 switchover `ROLLBACK;`；已 commit 的事件按 §3.3 relock 優先。

### 3.4 Optional later — legacy policy cleanup

- 目的：初次 smoke 全通過後才移除 7 個 broad legacy policies。位置：Supabase SQL Editor，獨立維護窗，postgres。Production impact：**yes**；non-media buckets 的 client CRUD 將預設拒絕（含 authenticated admin），先審查全部 buckets。
- 操作：API OFF；再跑 `supabase/hotfix/storage_policy_preflight_readonly.sql` inventory（初始八政策比較此時 DRIFT 屬預期；cleanup 內 guard 必須吻合 19 或 20 policies）。將下列七設定與**完整** `supabase/hotfix/20261225000300_storage_legacy_policy_cleanup.sql` 在同一 session／同一 SQL Editor 送出；該檔自帶 BEGIN/COMMIT。fixtures 私下替換為真實存在且已驗證的 own/other，禁止空資料通過。

```sql
select set_config('app_hotfix.check_member','00000000-0000-4000-8000-000000000002',false);
select set_config('app_hotfix.check_admin','00000000-0000-4000-8000-000000000001',false);
select set_config('app_hotfix.check_unbound','00000000-0000-4000-8000-000000000999',false);
select set_config('app_hotfix.check_own_cover','covers/00000000-0000-4000-8000-000000000040/a.jpg',false);
select set_config('app_hotfix.check_other_cover','covers/00000000-0000-4000-8000-000000000041/b.jpg',false);
select set_config('app_hotfix.check_own_photo','legacy/a.jpg',false);
select set_config('app_hotfix.check_other_photo','legacy/b.jpg',false);
-- 接貼完整 cleanup file
```

- 預期：精確移除 `Public Delete/Update Covers`、`Public Insert Covers`、`Public Read Covers`、`all 156oi09_0`、`all 156oi09_1`、`all 156oi09_2`、`all 156oi09_3`；12 hotfix policies 保留、caller assertions PASS，lockdown 原有狀態保留。再驗 non-media client SELECT=0／INSERT=42501／UPDATE/DELETE=0（沿用 §3.3a bucket 探針，改為私下核實的 non-media bucket）；真 SDK smoke 必須重做。
- 停止／回滾：未知 policy／scope、合法媒體斷、non-media 影響未核准→`ROLLBACK;`。已 commit 只撤 cleanup 時，在 guards 尚存、API OFF 下貼 `supabase/hotfix/20261225000300_storage_legacy_policy_cleanup.rollback.sql`；恢復 pre-cleanup 而非 pre-hotfix，non-media broad access 回來。**media rollback 後不能再跑 cleanup rollback**。事故先 relock。

### 3.5 Optional — Realtime publication

- 目的：app 已停全部 channels，但 hostile subscribers 不受 app flag 控制。位置：SQL Editor＋owner 私有決策紀錄。Production impact：**yes**（publication DDL，無 row 修改）。
- 操作：API OFF、core 完成，先用 preflight/postcheck inventory 核對 `supabase_realtime` 的 table membership／scope／replica identity。Owner 可選貼完整 `supabase/hotfix/20261225000400_realtime_publication.sql`（自帶交易）；不改 app flag。
- 預期：13 app tables 全不在該 publication，其他表／options／replica identity 不變；私有首次 snapshot 保留。若 absent publication 為安全 no-op 並 NOTICE `REALTIME_PUBLICATION_ABSENT`；FOR ALL TABLES／schema-scoped publication／OID drift 會拒絕，不能跳 guard。還要審查其他 publications，不能以此檔宣稱所有 replication 已關。
- Snapshot 順序：urgent → 00100 → 00400 時，00400 僅記錄 urgent 移除後的實際 membership；00400 rollback 不會加回 itinerary。若 Dashboard 已移除且直接執行 00400（core 已完成），同樣不推測或重建 itinerary membership，只恢復實際首次 snapshot 子集。
- 停止／回滾：unexpected subscriber 需求／scope drift／移錯表→ROLLBACK；已 commit 撤回用 `supabase/hotfix/20261225000400_realtime_publication.rollback.sql`，**在 core rollback 之前**，只還原首次 snapshot membership。此 rollback 重引 DELETE exposure；不為單純回退 app 自動重開 publication。
- 若 owner 保留任何敏感 publication：必須明文記錄「已理解 authenticated hostile subscriber（含 unbound）可能收到 DELETE PK／metadata；app OFF／Data API OFF 不保證阻止」，由 owner 簽時間／範圍／理由／後續期限。未簽維持 **PENDING OWNER RISK ACCEPTANCE，NO-GO**。若移除，仍須 §6 真 hostile subscriber（既存與重連）無事件的證據；SQL／PGlite 不模擬 WAL delivery。

## 4 Auth / Google checklist

### 4.1 Dashboard 現況與 redirects

- 目的：Google-only 讓新朋友能建 Auth account，但不自動授權。位置：Supabase Dashboard → Authentication → Sign In / Providers、URL Configuration、Users；Google Cloud → Google Auth Platform → Audience／Data Access／Clients（舊版 APIs & Services → OAuth consent screen／Credentials）。Production impact：核對 **no**；改 allowlist／origins **yes**。
- 操作：owner 2026-12-25 回報 inspection DONE，操作前重核：signups ENABLED；manual linking／anonymous sign-ins DISABLED；Confirm email ENABLED；Google ENABLED、Email／Phone／其他 providers DISABLED；client/callback 配好、skip nonce checks／allow users without email DISABLED。不能關 signup 來阻止未受邀，否則朋友首次 Google 建帳也被擋。
- Redirect 時序：Site URL=`https://trip-record-app.vercel.app`；KEEP `https://trip-record-app.vercel.app/`。現有 `http://localhost:3000`、`http://localhost:3000/**` 從正式 allowlist REMOVE（隔離本機不連正式 Auth）；現有無尾斜線 `https://trip-record-app.vercel.app` **等 RC8 candidate production app 確認 Google-only 後才移除**，舊 c3c6686 Magic Link 曾用它。Preview 只暫加 dashboard 複製的**確切 alias 加 `/`**；不可猜 URL、不可 `*.vercel.app`。完成 Preview 驗收就移除。若回退舊 app 仍維持 Email provider disabled／API OFF，不能為舊 UI 放寬授權。
- 預期：Google provider callback 是 Supabase callback，app redirect 是 origin + `/`，兩者不混用；app 使用 implicit flow，SDK 讀 URL hash session，沒有 `/auth/callback` PKCE exchange。停止：callback／origins 不符、誤用 wildcard、非 Google path 可入會；維持 OFF。

### 4.2 Google Testing mode 與 Preview A/B

- 目的：區分 dashboard inspection 與真 OAuth。位置：Google Cloud 上述路徑＋Vercel Preview＋桌面 browser。Production impact：A **no**（production）；B **yes**（受控正式驗收）。
- 操作：現況 project `trip-app`、Web client `Trip-Record`、External／Testing、Test users=0；scopes 僅 `openid`、`userinfo.email`、`userinfo.profile`，runtime 只有 `prompt=select_account`，沒有額外 scopes／offline。Google 官方 [Manage App Audience](https://support.google.com/cloud/answer/15549945) 的 basic profile／email／openid 例外：僅 Sign in with Google 基本範圍時，Testing **不要求列 Test users**，亦不適用該 testing 警告／7 天授權到期限制；若加其他 scopes 必須重核資格與 publishing/test-user 限制。本輪禁止網路，這是既有 owner 2026-12-25 文件引用，**未由本 worker 連線重驗**。真實登入仍必測。
- A：owner 決定建立獨立 staging Supabase project，只裝 synthetic 資料／SQL／Storage、獨立 media credentials；在 Google client 加 staging callback，staging Supabase allowlist 加確切 Preview `/`。Preview scope 指 staging。先完成 OAuth／SQL／media acceptance，再另做 production smoke；獨立 schema 不能隔離 Auth。
- B：Preview 使用正式 Auth／DB，**必須 §3 core/media gates 全過、RC8 candidate production 已部署、§5 owner 啟用條件滿足後**才短暫開 Data API 測；用 owner＋一位朋友、加確切 Preview redirect／origin，失敗立即 OFF。不是對舊 DB 提前測試的捷徑。
- 預期：私有紀錄明選 A 或 B、deployment ID／環境、redirect 項目、操作者。保持同帳號至一次真 TOKEN_REFRESHED，內容／草稿不閃失、不重 claim，API 只用新 token；401 同 user 最多一次 refresh retry、403 不 retry。停止：real OAuth／refresh／claim 未過，不能標 service restored；B 失敗關 API。

## 5 Data API re-enable GATE

### 5.1 全綠後才開「受控驗收窗口」

- 目的：開 API 前先完成可離線於 API 的安全驗證；開啟不等於服務恢復。位置：owner 私有 go/no-go 紀錄＋Supabase Dashboard → Integrations → Data API（或 Project Settings → Data API）。Production impact：**yes**。
- 操作：逐格記 evidence/time/operator，**全部**勾選才由 owner 切 Enable Data API 並 Save；若 UI 路徑改名，找 Data API 的 enabled toggle，不是單改 exposed schemas、不重啟 project。

- [ ] §0 fresh encrypted DB／schema backup＋Storage/R2 backup state／restore 證據齊備，coordinator＋owner＋朋友在線。
- [ ] §1 八 DIFF 表逐欄相容＋無未知 uploader／FK／RPC/view／default ACL；historical reconcile missing／unsafe 已釐清（§8 命令）。
- [ ] 13 表：groups、group_members、trip_members、trips、trip_itinerary、trip_accommodations、trip_photos、trip_member_ticket_status、trip_expenses、trip_bucket_list、trip_memos、trip_journals、wish_places，**RLS 全 enabled、restrictive guards 全存在**。
- [ ] anon／PUBLIC 無 table/column privileges；敏感 member columns／sequences／functions／defaults 不留旁路。
- [ ] `supabase/hotfix/postcheck_readonly.sql` 逐列 review 記 PASS；anon/U/A/B/admin role-switch 正負例全 PASS（postcheck 不會自行印全域 PASS）。
- [ ] Storage switchover 已 commit 並驗證 fence：private buckets、12 guards、reference triggers、caller read/write matrix、R2 public OFF；不是在 lockdown 撤掉但沒驗權限的空窗。
- [ ] Vercel production domain 的 deployment **Source SHA=coordinator 審查後交付的 RC8 SHA**，Production env／lockfile／Ready 證據已記。
- [ ] Auth／Google callback／redirect／provider inspection PASS，Preview A/B 已選；real OAuth 尚未驗時只允許本受控窗口，不標服務恢復。
- [ ] Realtime 13 表已移除且 catalog 證據齊，或 owner 已明文接受仍保留 publication 的 DELETE residual；沒有 PENDING 未決。
- [ ] owner＋一位朋友帳號、預填且唯一 email、原固定 member UUID 私下核對；兩個群組非 admin 與 unbound／anon 測試計畫、真手機、rollback 操作者已準備。

- 預期：開關 Enabled，記 UTC／本地時間；原 session reload/retry 後可走 PostgREST/RPC member gate，接著立刻 §6。停止：任一未勾、不明 HTTP／RLS／media 結果，維持／恢復 Disabled。

### 5.2 立即 kill-switch

- 目的：阻止新的 Data API 資料請求。位置：同一 Supabase Data API toggle。Production impact：**yes**（服務進維護）。
- 操作：owner 切 Disabled、Save；記時間，以 browser 重新整理／重試現有 app 資料請求核對維護錯誤，勿記 bearer。media incident 緊接完整貼 `supabase/hotfix/storage_media_relock.sql`。
- 預期：新的 Data API REST/RPC 不可用、app 顯示維護／錯誤且不洩漏資料；已在途請求／前端已顯資料不一定立即消失，需登出／reload。Auth 可仍登入，Storage／R2／Realtime 是獨立面，不能以此開關宣稱全數撤權。
- 停止：仍有新資料越權可讀，維持 OFF／relock、停止 smoke、啟動 §7；不為驗收重開 public delivery。

## 6 Browser smoke（桌面）與 mobile smoke（真手機）

### 6.1 共同操作規則

- 目的：補足 mock/PGlite 無法證明的真 JWT／OAuth／SDK／R2。位置：桌面 Chrome／無痕＋朋友另一 session；**真實 iOS Safari 或 Android Chrome**，行動網路／Wi-Fi（記 OS/browser/version）。Production impact：**yes**（owner 核准受控操作，僅 fictional 新資料，例如「示範山城行」、「測試午餐」，無真訂單）。
- 操作：§5 窗口內以同一 RC8 candidate production build 逐列測；手機完整重做，**emulation 不算真機**。每列記 desktop PASS/FAIL、phone PASS/FAIL、time、deployment ID、匿名化角色、HTTP status／reason、count；遮掉姓名／email／票券／signed URL／URL hash，別存原始 HAR。任何 authorization 洩漏立即 §5.2→§7；主功能阻斷未能迅速排除也 OFF；本文件工作不跑 e2e/build。

| 操作（桌面與真手機各一次） | 預期結果 | 必記證據 |
|---|---|---|
| Google login：owner＋朋友，implicit callback 回 `/`；同 user idle 至 refresh | Google-only UI，無 Magic Link／PIN；合法 session、refresh 後內容／草稿／media 保留，無重 claim／舊 bearer 新請求 | redirect 成功、session event／過期時間（無 token）、刷新前後 UI 狀態 |
| Claim：朋友用預先指定的 verified Google email 首登，再登入 | CLAIMED 一次→ALREADY_BOUND；原 member UUID 不變、歷史支出／票券引用不變；非 Google／未驗證／email mismatch 不授權；第二 UID 不可搶綁 | owner 私下比對前後 UUID equality=true、bound aggregate +1、重登無新增 row（不分享 UUID） |
| Trips list：A/B 各自群組、admin NULL-group | A 只見 A 範圍，B 只見 B；admin 可見 NULL-group；不可將錯誤當空清單 | 每角色各 group list counts、無權直接 trip URL 結果 |
| Create trip：「示範山城行」＋日期＋本人 group，再改名／封面 | member 只能選本人 group，無 group 禁建；INSERT RETURNING 成功，新 cover NULL→取得 trip id→UUID path upload；admin 可保留 no-group | created row count=1、group 合法、重載仍存在、cover 流程次序 |
| Itinerary：在合成旅程新增／改時間／拖曳再 reload | 保存成功、RETURNING／實際 row count 符合；合法 batch 零列不假報失敗，DB 錯誤可見；別 session visible 約20s＋網路延遲或回前景 refetch | 畫面前後 fictional 內容、保存／重載結果、兩 session 更新延遲；hidden 不 poll |
| Expenses：「測試午餐」合成金額／付款人／分攤，修改再 reload | 正確保存與計算、歷史資料不改、cross-group 寫入拒絕 | 合成 row count／顯示金額、HTTP結果；不使用真帳單 |
| Photos：舊 covers／legacy photos／R2 縮圖／原圖／影片；上傳合成小圖，刪除僅本次新資料 | private signed GET 及 PUT 成功、no-store／TTL≤15m、無 public R2 requests；缺縮圖 fallback 原圖；他組／anon/U 無新簽名；共享 reference 刪 row 留 object | 各媒體類型載入／影片 seek、status／TTL、不保存完整 URLs；新資料 cleanup count；R2 部分失敗可見且不任意刪 key |
| Memo：合成旅程輸入「示範備忘」並等待 autosave／reload | 保存可見；保存途中 sign-out／A→B 不補送舊 queue，B 不見 A 文字 | 保存後 reload、換人前後資料／請求狀態 |
| Sign-out／A→B→A（分別在上傳／mutation 等待時操作） | 舊頁文字／圖片卸載，query／member／media／偏好清除；舊 continuation 不以 B token 繼續寫；同 user refresh 不清資料 | 每次角色與 UI、取消狀態、無新的舊 bearer 操作（不記 token）；已送出請求可能已完成，核對 rows |
| Unbound：未受邀 Google 帳號＋無痕 anon | U 顯示尚未授權、13 表／媒體／群組／名冊不可見；anon 登入畫面。8 API 無 bearer=401、U=403，無 Places quota／簽名／上傳副作用 | 所有 route status：/api/photos/urls、/api/photos/presign、DELETE /api/photos/object、/api/places/search、/api/places/nearby、/api/places/details、/api/places/hours、/api/places/import-list；使用已審查合法請求格式，不記 bearer |
| Cross-group：非 admin A 直接開 B trip、嘗試讀／改子資料、取得 B 新媒體簽名 | DB SELECT=0／access=false，越權 INSERT/搬移=42501 或 app/API 403，UPDATE/DELETE=0 且顯示權限錯誤；不能透過已知 object path／reference injection 授權 | SQL/API status、affected count、B 前後 aggregate 不變；admin 不作拒絕負例 |
| Realtime／refetch：A同組兩 session＋U/B hostile subscriber，既存連線與重連 | app 無 channels，visible 20s/focus 更新；若004套用，hostile subscribers 對13表 INSERT/UPDATE/DELETE 均無事件；若保留則附 owner residual acceptance，不宣稱已隔離 | catalog＋事件 counts、scope／replica identity、refetch 延遲／hidden 停止；不要保存 payload 個資 |
| Mobile UI：三主題、BottomTabs、登入返回、照片選擇器／上傳、memo 鍵盤 | 繁中與既有樣式，三主題可用、tabs不遮內容、實機 Google redirect 可回站、相簿／編輯可觸控 | 手機型號／OS／browser、每主題 screenshot（去識別）、各項 PASS/FAIL |

- 預期：桌面＋真手機全表 PASS，claim／historical references／media／group isolation 全驗，owner 才記 service restored 時間。若無他組 fixtures、legacy media 或真機，該項 **NOT VERIFIED／blocker**，不可以 mock 替代。
- 停止／回滾：任何資料外洩、錯 claim、資料損失或主要操作中斷→§7；手機未驗即保留 release blocker。所有合成寫入只清理由 owner 確認本次新建的資料；不要依 orphan aggregate 刪歷史物件。

## 7 Production rollback criteria & procedure

### 7.0 預設回退與高風險舊 ACL 還原分開

`20261225000100_hotfix_rls.rollback.sql` 不再恢復舊 ACL，也不關閉 RLS。其私有 snapshot 會保留，供審查與明確 legacy restore。若 owner 決定恢復已知不安全的 pre-hotfix ACL，必須另選 `20261225000100_hotfix_rls.rollback_legacy_acl.sql`；檔案在交易內檢查 session setting，缺少即 abort：

```sql
-- 僅限 owner 已明確接受重新開放 anon 的離線事故處理；Data API 必須 OFF。
set app.hotfix_confirm_legacy_restore = 'I_UNDERSTAND_ANON_REOPEN';
-- 接著執行完整 rollback_legacy_acl 檔（自帶交易），完成後 reset。
reset app.hotfix_confirm_legacy_restore;
```

也可在同一顯式 transaction 以 SET LOCAL 配合檔案內容執行，但不得在檔案自帶 BEGIN 前使用無效的 SET LOCAL。舊 ACL restore 不是安全可恢復服務版本；成功不代表可重開 Data API。此檔還原 snapshot 後刪除 core 私有 schema；預設 rollback 保留它。rollback 不改已完成的綁定或歷史 rows。

### 7.1 觸發與隔離

- 目的：保護資料先於恢復舊 app。位置：Supabase Data API Dashboard → SQL Editor。Production impact：**yes**。
- 操作：越權、錯 claim／歷史引用變更、媒體洩漏／誤刪、持續 401/403／合法 CRUD 不通、build/config 不符、refresh／切人污染即 STOP。**第一步關 Data API、Save；media incident 第一個 SQL 貼完整 `supabase/hotfix/storage_media_relock.sql`**。暫停共編，保存 sanitized time/status/count、backup／snapshot 狀態。
- 預期：資料面進維護、兩 bucket private/RLS ON、anon/authenticated media=0（relock 後 admin client 也0）；public delivery 不重開。停止：不能確認隔離就保持 OFF，人工處理；不先恢復 broad grants。

### 7.2 App rollback

- 目的：撤回壞 app build。位置：Vercel Dashboard → Project → Deployments → 選 Source commit **c3c6686** 的既有 Production deployment → … → Instant Rollback（或 Promote to Production）。Production impact：**yes**。
- 操作：owner 核對 Source SHA 後回退，記 deployment ID／domain。不可選 branch 當作舊 deployment；找不到則 STOP，請 coordinator 提供既有 artifact，不自行改 main／merge。
- 預期：domain 指 c3c6686；**Data API 繼續 OFF**，舊 app 不相容新權限時仍是維護；此回退不是安全修補。停止：alias／SHA 不符或無 artifact，維持 OFF；app rollback 不要求自動 DB rollback。

### 7.3 DB rollback（只在 owner 決定需要時）

- 目的：按依賴順序撤回 hotfix helper，維持 fail-closed，不留下 helper/policy 依賴。位置：Supabase SQL Editor，postgres。Production impact：**yes**。各檔完整執行、自帶獨立交易；每步成功才下一步。
- 操作順序：
  1. 確認 Data API OFF，先跑 `supabase/hotfix/storage_media_relock.sql`（可冪等重跑）。
  2. 若只撤 optional cleanup、且 media guards 尚存，先用 `supabase/hotfix/20261225000300_storage_legacy_policy_cleanup.rollback.sql`。這是可選分支，會恢復非媒體 broad policies；完整安全回退可不重建 legacy。**禁止等 media rollback 後再跑此檔**。
  3. 若004已套且 owner 確實要恢復 publication，先用 `supabase/hotfix/20261225000400_realtime_publication.rollback.sql`；須在 core rollback 前。可選擇維持移除以縮小暴露，記決定；恢復即重引 DELETE residual。
  4. `supabase/hotfix/20261225000200_storage_media_policies.rollback.sql`：先建立 lockdown，再去12 policies／media functions/reference triggers，保留 core photo guard。
  5. `supabase/hotfix/20261225000100_hotfix_rls.rollback.sql`：先命名依賴再 helpers，預設 fail-closed：保留 RLS enabled 與 anon revoked，撤 app table/column/sequence 能力、移除 helper 依賴，保留私有 ACL snapshot；應用鎖定，Data API 繼續 OFF。
  6. 重跑 `supabase/hotfix/preflight_readonly.sql`、`supabase/hotfix/storage_policy_preflight_readonly.sql`，核對 aggregate、ACL snapshot 與 lockdown/private。cleanup rollback 若省略，缺7 legacy 時初始 fingerprint DRIFT 是記錄在案的更窄狀態，不可為了 MATCH 刪 lockdown／補 broad policies。
- 預期：無未知依賴錯誤；media client=0、Data API OFF；歷史 counts不變（已成功 claim 的 user_id 不會被 rollback 撤銷）。snapshot 不暴露 API。SQL 不還原物件、帳號、已提交資料操作、已下載副本。
- 停止：任何缺 snapshot／OID drift／依賴錯誤→`ROLLBACK;`，停在安全狀態，交 coordinator，不猜 grants、不 DROP CASCADE、不清 policies。修正→新備份→新 review／caller gates→owner 新一輪啟用決策；不因 rollback 成功直接恢復服務。

## 8 Post-deploy follow-ups

### 8.1 配置收尾與證據

- 目的：縮小暫時 allowlist 並留下可交接狀態。位置：Supabase Authentication → URL Configuration、Google Cloud → Google Auth Platform → Clients、Vercel Deployments、owner 私有紀錄。Production impact：**yes**（設定修改）；紀錄 **no**。
- 操作：成功後移除確切 Preview redirect／ALLOWED_ORIGINS 暫時項；移除正式 Supabase localhost redirects；確認 RC8 candidate Google-only 正式生效後移除無尾斜線 production redirect。Google OAuth client 的 localhost JS origin 於驗收後移除，保留正式 origin／Supabase callback；不能把 callback 當 app origin。若選 A，清理 staging 專用 Preview allowlist，不刪未核准資源。
- 預期：保留正式精確 `/` redirect、正式 origin；重做一次 production login 回 `/`。私有紀錄包含每個 gate 時間／操作者／PASS/FAIL、deployment SHA/ID、schema/reconcile aggregates、Data API開關時間、phone 證據、rollback備妥、未決事項與負責人。停止：清理後登入失敗，還原**本次已核對的精確項目**，不加 wildcard；若影響服務先 OFF。

### 8.2 Later SQL 與 reconcile run

- 目的：處理歷史相容性與 optional 維護，不自動刪資料。位置：owner WSL terminal（離線既有備份副本）、SQL Editor。Production impact：reconcile **no**；cleanup／publication **yes**（依 §3.4／3.5）。
- 操作：**首次啟 API 前也必須完成一次 reconcile**，部署後再比較新的受控備份批次。hotfix checkout 的備份工具不含 reconcile；已確認工具在 sibling。owner 私下令 `BACKUP_ROOT` 指 repo 外既有 mode-700 備份根目錄，`DB_SET` 指成功加密 dump set，`RUN` 指同批既有 R2 inventory 目錄；不重新下載 production、不讀真實 dotenv。互動解密不落明文 SQL：

先依 [Media runbook](../ops/MEDIA_BACKUP_RUNBOOK.md) 驗證 700/600 與 dry-run。DB snapshot time 必須由 owner 依該 dump 記錄填入；舊 inventory 若無時間，另加 `--inventory-snapshot-time '<OWNER_RECORDED_ISO_TIME>'`，不可猜測。

```sh
cd /home/frank/projects/travel-record-project/my-trip-app
bash scripts/backup/reconcile.sh --backup-root "$BACKUP_ROOT" --dump-dir "$DB_SET" \
  --kind r2 --manifest "$RUN/r2-inventory.json" --target "$RUN" \
  --db-snapshot-time '<OWNER_RECORDED_DB_ISO_TIME>' \
  --report reconcile-photos.json
```

Storage covers 的離線 reconcile report 名稱統一為 `reconcile-covers.json`（依既有工具 covers 操作方式執行，勿套錯 R2 manifest）。

- 預期：checksum→decrypt→parse 成功；只分享 aggregates。約543 photo rows／1078 R2 objects 是背景數量，縮圖／shared refs 使數量不相等。`unmapped_storage_rows` 是 non-conforming，**不是已證實 missing**；`rows_missing_object - unmapped_storage_rows` 才是目前可辨識 keys missing count。另以離線私有副本 exact match 核 legacy present/missing/unsafe 與 row trip prefix；thumbnails_missing 可原圖 fallback；orphan／duplicate 先核 snapshot 時點，不自動刪。report 不覆寫，重跑用新名稱或省略 `--report`。
- 停止：checksum／解密／parse失敗、missing／unsafe／non-conforming 未釐清→release gate 未過；維持／恢復 OFF，交 coordinator。部署後可排 §3.4 exact-name legacy cleanup（另 API OFF window）與 §3.5 publication 決策／hostile subscriber 驗收；若保留 exposure，owner acceptance須有期限，Phase 1 authorized Broadcast另案，不直接打開 realtime flag。

## Remaining gates（以 RC8 readiness 為準）

1. 本 checkout 已有正式 spec／SCHEMA；八表 metadata 已校正，五表只有 fingerprint。正式 UUID schema/ACL、Auth／Storage SDK、未知 functions/views/triggers／ACL 漂移仍須 owner gate。
2. Real OAuth／JWT refresh／真 SDK／publication delivery／真機未驗；Dashboard inspection DONE 不能替代。詳 [RC8 readiness](HOTFIX_RC8_READINESS.md)。
3. 全庫 lint 原為 33 errors／6 warnings；RC8 目前 31 errors／6 warnings。歷史 28／5 是指定檔案清單，不是全庫基準；未弱化規則。部署以最後 acceptance 實測結果為準。
4. 本機測試不能替代 production caller gates；SQL 全為未套用草稿，Data API 持續 OFF。所有 Owner／coordinator／agent 分工與未完成項目集中在 readiness。
