# Schema：owner 核對與本機重建

更新：2026-12-25（RC8 candidate，未部署）。RC8 來源回報八表的 81 個欄位、18 個 constraints、10 個 indexes 已完成本機形狀校正；本次依該來源移植，未讀私人 metadata、未連線 production。正式環境證據仍以 owner fingerprint 為準；下表 defaults、constraints、indexes 等超出 fingerprint 的細節均為 **production UNVERIFIED**，不能將來源報告或合成測試視為本 worker 的正式核實。

[本機 baseline](../../supabase/migrations/20261224000000_baseline_inferred.sql) 只供隔離重建，不可套用既有正式 DB。八表的本機定義已依 RC8 校正；所有表的 default／constraint 細節仍不能由 fingerprint 證明；本地沒有重建已刪欄位的 ordinal gaps，因此不宣稱 catalog byte-for-byte 相同。

| 表 | RC8 本機重建與相容性（超出 fingerprint 者 production UNVERIFIED） |
|---|---|
| `trips` | name NOT NULL；group_id nullable；is_multi_day default true；default_transport nullable、default 機車；group FK NO ACTION |
| `trip_members` | user_id → auth.users、無 UNIQUE；email 只有 lower(email) partial UNIQUE，未 trim；role NOT NULL、限 admin/member；沒有 trip_id |
| `trip_itinerary` | trip_id/day/location NOT NULL；created_at/link/phone_number 已補；item_type default activity；trip FK CASCADE；time 無時區 |
| `trip_accommodations` | day/name NOT NULL；UNIQUE(trip_id,day)；trip FK CASCADE；UUID default 為 uuid_generate_v4 |
| `trip_photos` | day/url NOT NULL；caption 已補；is_storage default false、可 NULL；trip FK CASCADE；沒有 uploader／owner 欄位 |
| `trip_member_ticket_status` | member_name NOT NULL；is_ready default false、updated_at default now()；itinerary FK CASCADE；正式舊表沒有 pair UNIQUE |
| `trip_expenses` | item_name/amount/payer/participants NOT NULL；is_transfer default false、可 NULL；trip FK CASCADE；payer/participants 仍是文字，不能當成已驗證身分 FK |
| `trip_bucket_list` | category/title NOT NULL；沒有 category CHECK；created_at 可 NULL、default now()；trip FK CASCADE |
| `groups`、`group_members`、`trip_journals`、`trip_memos`、`wish_places` | 五表 fingerprint 相符；僅涵蓋欄名／型別／NOT NULL／順序，不證明 default、ACL、所有 constraints |

now()／boolean default 不禁止 explicit NULL；票券 updated_at 沒有已驗證 UPDATE trigger。住宿唯一鍵可能回 23505，app 必須呈現儲存失敗而不能靜默覆蓋。歷史照片 unknown uploader 維持未知，不推測作者。未加入 phase-1 欄位或重寫歷史帳務。

## 權限與 Realtime 基線

Owner 確認六個 public legacy policies：trip_expenses、trip_itinerary、trip_member_ticket_status、trip_members、trip_photos、trips；各 policy 與表同名，PERMISSIVE、TO anon、ALL、USING true、WITH CHECK true。13 表 RLS disabled。這六個 policies 已放入 baseline，因此所有 DB tests 都會帶著它們啟動。

Owner 確認 supabase_realtime：puballtables=false、無 schema publication、只發布 public.trip_itinerary；13 表 replica identity default。Data API OFF 不會停止既有 Realtime 暴露。Storage 仍依獨立 verified fixture／fingerprint gate。

## UUID default 與未驗證邊界

PGlite bootstrap 使用已安裝 uuid_ossp contrib，將 uuid-ossp 安裝到 extensions schema，UUID default 不以 public 假函式替代。正式 UUID 函式所屬 schema／有效 EXECUTE **仍需 owner 執行 preflight/postcheck**；不能由 default expression 字串推論位置。00100 保留全面 public EXECUTE 撤權，只對確實被 public table default 引用、零參數回傳 UUID、非 SECURITY DEFINER 的 uuid_generate_v4/gen_random_uuid 給 authenticated EXECUTE，並在原 ACL snapshot 納入 authenticated，以供明確 legacy restore 精確還原。

Auth／Storage services、extension 版本與 schema、函式／trigger／view／ACL 漂移、caller JWT 及正式 OAuth 尚未由本地測試證明；所有依賴這些狀態的正式操作仍受 runbook gate 約束。五表未核實的 default／約束維持 UNVERIFIED。不得執行舊 p2b 或把 baseline 當正式 migration。

## RC8 獨立草稿

- 00500 只清除六個 exact-name＋fingerprint policies，任何缺失／漂移 abort；未知 policies 保留。
- 00600 在 transaction 鎖表後計數 duplicate pairs；非零 abort，零才建唯一索引，不修資料。rollback 只移除新增 index。
- user_id 與 lower(btrim(email)) partial UNIQUE hardening（可選 00700）本輪未新增；維持 RPC table lock 與 ambiguity fail-closed，另列 Owner／coordinator 後續決策。
- default core rollback 維持 anon revoked、13 表 RLS enabled、應用鎖定及私有 ACL snapshot；只有獨立 rollback_legacy_acl 檔接受明確 session setting 才還原舊 ACL。

參照 [操作手冊](../hotfix/HOTFIX_1_0_RUNBOOK.md)、[RC8 readiness](../hotfix/HOTFIX_RC8_READINESS.md)。正式 schema reconciliation 應使用 owner 受控備份與去識別化差異，不讀應用 .env、不把私人原文貼入 Git。

## 2026-12-25 addendum — owner-confirmed DB backup / restore PASS

本節取代上方較早的 DB drill pending／NOT VERIFIED 紀錄；證據來自 owner 回報，worker 未讀取真實備份或報告、未連線服務。

- **0.3 DB 備份與還原 PASS（public-schema、隔離演練範圍）**：owner 於 2026-12-24 建立新的加密 public-schema dump（批次 timestamp `20261224T183837Z`），作為 PRIMARY baseline；較早 dump 的密語無法確認，因此建立新副本。舊成功、failed／partial dumps 全部保留，沒有刪除。分類位置僅記 `~/trip-record-backups/database/`。
- Synthetic **PASS（exit 0）**；新 dump real drill **PASS**，image `postgres:17.6`、`server_version_num=170006`，faithful／compatibility 兩模式各 **0 restore errors**。Faithful：`data_restore=pass`、`schema_objects=pass`、`permissions_acl=pass`（ACL restored）；compatibility（`--no-owner --no-acl`）：data／schema pass，permissions `not_verified`。兩模式 `external_dependencies=not_verified`、`app_usability=not_verified`。Teardown **PASS**，無殘留 containers。
- 已還原 13 public tables；13 PK、14 FK 全 validated、0 orphan rows；唯一外部 FK 為 `trip_members.user_id → auth.users`。3 unique、2 check constraints；17 indexes、0 invalid；0 sequences（UUID PK）、0 triggers、0 public functions。Extensions：pgcrypto、plpgsql、uuid-ossp；extension reference inventory 不完整，外部依賴仍未驗證。
- 13 表 RLS 全 disabled；anon、authenticated、service_role 各自對每表持有全部 8 種 table privileges。這是 dump 還原事實，不是安全上線狀態。Data API 維持 disabled、Storage lockdown 保留，待 owner release gates。
- R2 inventory 為 2026-12-24T17:18Z，新 DB dump 為 2026-12-24T18:38Z，約 **80 分鐘 snapshot skew**。Reconcile 必須記錄此時間差，小幅差異須依快照時間解讀，不能直接推定物件遺失。

DB PASS 不涵蓋 Auth users／identities、完整 Supabase services、外部依賴或應用可用性。Phase 0 整體仍 **PARTIAL**：Auth export scope、Storage service restore、完整 local Supabase integration、正式／實機功能驗收、其餘雲端盤點與治理項目依原清單追蹤；完整本機媒體還原屬可選。R2 sample restore 已 PASS。RC8 已依八表 owner metadata 校正本機結構；五表仍僅有 fingerprint 證據。

### Owner-confirmed restored row counts

| Public table | Rows |
|---|---:|
| trips | 6 |
| trip_members | 5 |
| groups | 3 |
| group_members | 6 |
| trip_itinerary | 118 |
| trip_expenses | 100 |
| trip_photos | 543 |
| trip_accommodations | 5 |
| trip_bucket_list | 7 |
| trip_journals | 1 |
| trip_member_ticket_status | 0 |
| trip_memos | 0 |
| wish_places | 0 |

既有六項 baseline counts（trips、trip_members、groups、trip_itinerary、trip_expenses、trip_photos）全部相符。


## 2026-12-25 — Phase 1 整合範圍

RC8 production-shaped baseline、六個 legacy anon policies 與完整 hotfix SQL 副本已同步至
Phase 1 整合樹；只變更本機檔案，沒有套用 SQL、啟用 RLS 或連線正式服務。
Phase 1／2／3 測試以合成資料檢查真實 NOT NULL、住宿唯一鍵、無票券唯一鍵及文字帳務欄位。
Phase 1／2／3 的新增欄位、函式及資料關係仍是 **DRAFT／production UNVERIFIED**，
不得由測試通過推論正式環境已有這些欄位。完整檔案清單、舊獨立 SQL draft 的政策 gate、
測試結果與待辦見 [RC8 Phase 1 整合紀錄](../hotfix/PHASE_1_INTEGRATION.md#2026-12-25--rc8-未提交工作移植至-phase-1)。
