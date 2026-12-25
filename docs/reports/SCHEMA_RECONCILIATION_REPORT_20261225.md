# Schema reconciliation 報告

日期：2026-12-25。依 coordinator 已確認的 FACTS3 與本機交付文件整理；本次僅更新文件，沒有重跑產品測試、讀取真實環境檔／憑證、連線遠端、套 SQL、部署或 commit／push／merge。數字為協調者驗證結果的轉錄。

狀態用語：IMPLEMENTED＝已有實作；LOCALLY TESTED＝本機合成測試；INTEGRATION TESTED＝真服務整合；PRODUCTION VERIFIED＝正式環境已核實；BLOCKED＝有前置阻礙；NOT TESTED＝尚未驗收。Owner 提供的正式唯讀事實標為 PRODUCTION VERIFIED（Owner 回報），不代表本文件工作者親自連線。

PRODUCTION VERIFIED（Owner 唯讀 metadata 回報）：原 8 DIFF tables 共 81 columns／18 constraints／10 indexes。IMPLEMENTED / LOCALLY TESTED：baseline／fixtures 已修正，R11 以記憶體比對確認型別、nullability、default、欄位順序、constraints、indexes 相等；catalog ordinal gaps 不冒充現存欄位。原始 metadata 僅在 owner 私有位置，本報告只摘要 identifier-level 差異，不能當正式 schema dump。

## 八表對舊 inferred baseline 的差異

| Table | 本機 baseline 校正摘要 |
|---|---|
| `trip_accommodations` | `day/name` 改 NOT NULL；`id` default 對齊 `uuid_generate_v4()`；`note/created_at/check_in/check_out` 順序；補 `UNIQUE(trip_id,day)`；trip FK 對齊 CASCADE |
| `trip_bucket_list` | `category` 改 NOT NULL，移除虛構 category CHECK；`created_at` nullable、default `now()`；price/note 順序；trip FK CASCADE 已相符 |
| `trip_expenses` | `item_name/amount/payer/participants` 改 NOT NULL；`is_transfer` default false；欄位順序及 trip FK CASCADE；payer 保持 text、participants 保持 text[]，沒有 member FK |
| `trip_itinerary` | 補 `created_at/link/phone_number`；`day/location/trip_id` NOT NULL；`item_type` default activity；順序及 trip FK CASCADE；ordinal gap 不猜歷史欄名 |
| `trip_member_ticket_status` | 補 `updated_at` default now；`member_name` NOT NULL；`is_ready` default false；順序；移除虛構 pair UNIQUE；itinerary FK CASCADE |
| `trip_members` | 欄位順序校正，ordinal gap 不補猜；`user_id` 僅 FK、無 UNIQUE；email 為 lower(email) partial UNIQUE index；role CHECK 仍 admin/member |
| `trip_photos` | 補 `caption`；`day/url` NOT NULL；`is_storage` default false；`storage_path` 順序；trip FK CASCADE；沒有 uploader／size 欄位 |
| `trips` | 補 `is_multi_day` default true；`name` NOT NULL；`default_transport` nullable；created_at/group_id 順序；group_id nullable，group FK NO ACTION |

共同限制：created_at nullable，default 不保證 explicit NULL 不存在；time 欄位沒有日期／timezone。刪 trip 的 CASCADE 不會刪 R2 物件。住宿 UNIQUE 與 email partial UNIQUE 是不同用途；不得藉 baseline 修正重寫正式歷史資料（規格 §0.1、§7.2）。

## 七個 Owner 問題：答案與動作

| 問題 | 已回答事實／目前結果 | 後續動作與狀態 |
|---|---|---|
| 1. user_id 是否唯一、claim 是否有鎖、email 是否 trim | user_id 無 UNIQUE；claim/admin bind/invitation bind 有 table lock；email index 只 lower，claim 使用 lower+btrim；目前 duplicates、padded/blank 均 0 | LOCALLY TESTED：normalize／拒 blank、ambiguity fail-closed；可選 unique hardening 另案，非已套用 |
| 2. ticket pair UNIQUE 是否存在 | 不存在；rc7 onConflict 會 `42P10`，並非資料唯一就可用 | IMPLEMENTED / LOCALLY TESTED：select→update/insert＋00600 draft；索引前 first-insert race 保留；fresh duplicates 非零停止 |
| 3. 無 uploader 如何授權照片 | hotfix 依 live photo／trip／key reference；Storage object owner 不是 photo uploader | 已有程式路徑本機驗證；Phase 1 uploader-only 操作缺 facts 時拒絕，舊照片 uploader 保持 unknown，INTEGRATION TESTED 尚無 |
| 4. 費用是否能當 member UUID | payer text、participants text[]，不是 FK；暱稱／改名不能可靠映射歷史人 | BLOCKED（相關 Phase 2 切換）：逐筆 confirmed identity mapping、保留原快照；不得以當前暱稱自動重寫帳務 |
| 5. 舊住宿 UNIQUE 會否阻擋多房 | 舊每日卡有 pair UNIQUE；新 `lodging_stays/lodging_stay_members` 獨立 | 新草稿結構可並存；重疊住宿／不同成員真 staging NOT TESTED，不自動合併舊每日卡 |
| 6. NULL-group trips 如何處置 | hotfix admin-only；目前 without group=0；Phase 1 普通 Owner 無全域 read bypass | R10 後未知歸屬 triage 僅 Owner 可列／指派及稽核；保持 private、不推定同行；LOCALLY TESTED，SQL draft |
| 7. role CHECK 要否容許 owner | 舊 role 僅 admin/member；新平台 Owner 用 `platform_role`，群組角色另存 | 保留 CHECK；hotfix RPC allowlist；LOCALLY TESTED，不能合併三層角色 |

## 已檢查 SQL 與 verdict

| 草稿／檔案群 | 結論與界線 |
|---|---|
| hotfix 00100 RLS、00200 Storage、00300 Storage legacy cleanup、00400 Realtime，及 pre/postcheck／rollback | 舊表識別符相容；UUID default EXECUTE 與 Storage 原始 guards 仍是正式 gates；RC8 安全 rollback 本機通過 |
| hotfix 00500 public legacy anon cleanup、00600 ticket unique、urgent Realtime drop | 六 policy fingerprint、duplicate-abort、only-itinerary publication 形狀已本機驗；正式未套 |
| phase1 00100 membership 及 00500–00900 operations／rollback | additive 欄位／RPC，不是正式既存 schema；Owner-only triage、maintenance stub、unknown storage facts 保守拒絕，PGlite 通過；真 JWT/ACL/多 session NOT TESTED |
| phase2 `20261226000200_multi_currency.sql` | numeric 不證明舊幣別、member eligibility 或 identity mapping；新 schema 是 draft，相關金額／資格風險不可因八表對齊視為解決 |
| phase2 `20261226000300_travel_bookings.sql` | 獨立新訂單／住宿模型不受舊住宿 pair UNIQUE 阻擋；lifecycle、同行資格、rollback 資料保存仍需 staging 驗收 |
| phase3 `20261226000400_import_batches.sql` | ledger／受控 writer 本機驗；僅 actor-owned memo subset，非完整 17 kinds DB adapter；不能宣稱通用正式匯入已接線 |

五個 MATCH tables：`groups`、`group_members`、`trip_journals`、`trip_memos`、`wish_places`。已完成的 fingerprint 只覆蓋欄名／型別／NOT NULL／順序，不證明 default、完整 constraints/indexes、ACL、triggers/functions；只有使用路徑依賴未核實項時才補針對性唯讀檢查，不把五表整份 metadata 當再次必做。新 Phase 欄位、provider 行為與 extension ACL 仍未正式核實。


| MATCH table | 剩餘未涵蓋範圍（不重問已完成 fingerprint） |
|---|---|
| `groups` | default／完整 constraints/indexes／ACL 未由 fingerprint 證明；新增群組管理路徑若依賴它們，再針對性核對 |
| `group_members` | 同上；群組角色／關係及 Phase 1 additive 草稿需真 caller 驗收，不能把欄位相符當授權已驗 |
| `trip_journals` | 同上；應用使用的 conflict target／寫入權限與作者契約需獨立證據，不因 fingerprint 推定 UNIQUE 或作者 |
| `trip_memos` | 同上；Phase 3 memo subset 的目標 ACL/RLS 與 ledger writer 需 staging，PGlite 不替代真服務 |
| `wish_places` | 同上；無來源群組／未知歸屬不推定擁有者，Owner-only triage 是新 SQL draft、正式未套 |

## 已完成 preflight aggregates

PRODUCTION VERIFIED（Owner 回報）：members 5（2 bound／3 unbound）、duplicate user_ids 0、duplicate emails 0（含 lower+trim）、active admins 1、unbound admins 0、padded/blank emails 0。trips 6、without group 0、dangling 0；itinerary 118、accommodations 5、photos 543、expenses 100、bucket_list 7、memos 0、journals 1；null/dangling child trips 0、tickets missing itinerary 0、duplicate ticket pairs 0、storage photo key issues 0；sequences none。

六 public anon policies 已盤點完成。Realtime：publication 存在、puballtables false、僅 itinerary，replica identity default。Storage fingerprint MATCH、permissive 7／restrictive 1／emergency 1、RLS on、2 private buckets；本次彙整唯讀輸出沒有原始 Storage policy full text，因此 release guards 不能省略。

Reconcile v2 已完成：exit 0，543 rows／543 with object；prefix checked 543／mismatch 0；missing、unsafe、shared、duplicate、missing originals/thumbnails、orphan objects/thumbnails 全 0；影片 8 refs／8 objects／0 missing／0 orphan；is_storage 543、Supabase storage rows 0、legacy public-origin refs 543；snapshot skew 4761.757 秒，bucket verification 為 Owner attestation。不要求 Owner 再做一次「首次 reconcile」。

## 尚需的集中唯讀檢查

**BLOCKED：UUID default 函式 schema／有效 ACL 尚無已回答證據。** Owner 在 SQL Editor 以唯讀方式執行下列 identifiers／booleans-only 查詢；不回資料列、policy definitions 或函式定義。

```sql
BEGIN TRANSACTION READ ONLY;
SELECT n.nspname AS function_schema, p.proname AS uuid_function,
  has_schema_privilege('authenticated', n.oid, 'USAGE') AS authenticated_schema_usage,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
  EXISTS (
    SELECT 1 FROM pg_depend d
    JOIN pg_attrdef ad ON d.classid='pg_attrdef'::regclass AND d.objid=ad.oid
    JOIN pg_class c ON c.oid=ad.adrelid
    WHERE d.refclassid='pg_proc'::regclass AND d.refobjid=p.oid
      AND c.relnamespace='public'::regnamespace
  ) AS used_by_public_default
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE p.proname IN ('uuid_generate_v4','gen_random_uuid')
  AND p.pronargs=0 AND p.prorettype='uuid'::regtype
ORDER BY n.nspname,p.proname;
COMMIT;
```

套用前在同一維護窗重新執行 `supabase/hotfix/preflight_readonly.sql` 與 `storage_policy_preflight_readonly.sql`，保留原始 switchover guards；這是 fresh drift gate，不是重問已完成 P0-1／P0-2／policy inventory。任一 drift、權限不足或 UUID 依賴不明即停止，保持 API OFF／lockdown，由 coordinator 檢查，不自行加廣域 grant。公開只回 identifiers、counts、booleans、SQLSTATE。正式套用後仍需 postcheck 與 caller matrix。
