# Schema：證據與本機推論

更新：2026-12-24。**2026-12-25 已有 owner-confirmed restored dump aggregates／指紋；逐欄 catalog 尚待核對。** [Baseline](../../supabase/migrations/20261224000000_baseline_inferred.sql) 的 13 張 app tables 是 INFERRED、LOCAL ONLY，不能當成正式備份或直接推送。

## VERIFIED 與 INFERRED

| 標示 | 本文件的意思 | 不代表什麼 |
|---|---|---|
| VERIFIED — repository | 已讀取的 DDL／source 與本機測試可查證；PGlite 8/8 PASS 依 Phase 0 facts | 不等於 production 已套用或真實 PostgreSQL／Supabase 相容驗證 |
| 歷史記錄 | STATUS 的 dated migration 紀錄 | 不等於本次查詢 production catalog |
| INFERRED | 依型別、查詢、舊 SQL／文件重建的本機選擇 | 不等於已驗證的 FK／default／nullable／policy |
| UNKNOWN — production | 尚未取得 dump／後台盤點 | 不應以 TypeScript required 欄位猜成 NOT NULL |

Repository 證據：legacy p2a 的 auth 欄位／email index、p5 座標欄位、p7 wish_places、p8 住宿時間、p9 role、p10 default_transport。groups／group_members／bucket／memos／journals 的部分 DDL 來自舊文件。migration 是否套用僅依歷史紀錄；p2b 明確未套用且不能原樣執行。完整 confidence ledger 見 [Audit §8](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_PROJECT_AUDIT.md) 及 baseline header。

## 表與欄位摘要（本機 INFERRED baseline）

所有表含 `id uuid`；下列為主要欄位，不列資料值。型別與約束的完整本機定義以 baseline 為準。

| 表 | 主要欄位 | 關聯／語意與限制 |
|---|---|---|
| `groups` | name、color、icon、created_at | 全站身分組 |
| `group_members` | group_id、member_id | group／member FK cascade；pair unique，來自文件 DDL |
| `trip_members` | real_name、nickname、pin、email、user_id、role、created_at | 全站名冊；user_id → auth.users；lower(email) partial unique；role admin/member；pin 明碼；不含 trip_id |
| `trips` | name、start_date、end_date、cover_url、group_id、default_transport、created_at | group_id → groups；沒有 country／timezone／currency |
| `trip_itinerary` | trip_id、day、start_time、end_time、location、transport_type、item_type、note、map_url、lat、lng、place_id、opening_hours | day 是整數、time 無時區；trip FK 為本機推論 |
| `trip_accommodations` | trip_id、day、name、map_url、booking_url、check_in、check_out、note、created_at | 每日住宿語意；未假設 trip/day unique；沒有座標／幣別 |
| `trip_photos` | trip_id、day、url、storage_path、is_storage、created_at | R2 object 索引或外部連結；thumb key 由命名推導 |
| `trip_member_ticket_status` | itinerary_id、member_name、ticket_link、is_ready | member_name 為文字；pair unique 依 onConflict 需求推論 |
| `trip_expenses` | trip_id、item_name、amount、payer、participants、split_type、split_details、is_transfer、created_at | amount numeric 無幣別；payer／participants 文字而非 member FK；is_transfer nullable、無 default |
| `trip_bucket_list` | trip_id、category、title、note、link、price、created_at、lat、lng、place_id、address、rating | trip cascade；category accommodation/attraction/note；price 無幣別 |
| `trip_memos` | trip_id、member_id、title、content、is_checked、type、sort_order、created_at | trip cascade；member set null；title 為推論的 nullable text |
| `trip_journals` | trip_id、day、content、created_at、updated_at | trip cascade；trip/day unique；同日共用一篇，沒有作者 |
| `wish_places` | title、place_id、lat、lng、address、rating、found_by、source_type、source_url、note、expires_at、business_status、status_checked_at、created_at | found_by → member set null；無 group_id／trip_id，全站共用 |

關聯主鏈為 `auth.users → trip_members → group_members → groups ← trips`。它描述資料關係，沒有形成可強制執行的隔離。`auth.users` 由 Supabase 管理；PGlite 只有 test-only stub。[seed](../dev/SEED_DATA.md) 全為合成資料；local Storage bucket fixture 不等於正式 policies。

## 已知未知

- 七張原始核心表缺建表 DDL；UUID PK／gen_random_uuid()、部分 timestamptz／now() 是本機方便重建的選擇。
- 行程／住宿／照片／支出 trip FK 與 ticket FK 的 NO ACTION 是推論，沒有假設 cascade。
- 原始 NOT NULL、defaults、types、額外 indexes／triggers／functions／grants／policies、extensions 與 production Postgres major 均未核對。
- `trip_members.trip_id` 只有舊 memo query 使用，信心不足而未重建；因此本機個人分頁可能出錯（P2-5）。不能為了讓測試通過而虛構該欄位。
- 未添加 user_id／nickname／place_id／storage_path 唯一約束，也未猜測 day/time/amount CHECK。memo UUID default 改用 gen_random_uuid()，並非宣稱與歷史 SQL 相同。
- baseline 不含 p9 真實資料 rewrites、p2b、任何新的 RLS／grants／policies。CREATE TABLE 預設 RLS disabled；正式狀態只依歷史文件，未遠端證實。

## 以 verified pg_dump 取代

1. 由使用者另行授權唯讀盤點，人工取得專用 private backup 設定；不讀應用 `.env.local`。安裝與 server major 相容的 pg_dump／psql；先通過磁碟與容量檢查。
2. 依 [Backup and recovery](../ops/BACKUP_AND_RECOVERY.md) 匯出 schema-only、data 與 manifest。保留含 grants／policies 的私人原始 dump；Auth／Storage／provider 設定另行盤點。此步尚未執行。
3. 比較 production catalog 與 inferred baseline，逐項記錄 types、defaults、FK/delete action、unique、index、function、trigger、grants、RLS／policy、extension 差異。
4. 從 public-schema/no-owner dump 產生經人工審查的可版本化 baseline。工具所謂 sanitized **不會清除所有 SQL comments、defaults、ACL role names 或個資**；公開前逐項移除秘密與真實識別值。
5. 在空白、隔離的本機 Supabase 還原並檢查 schema diff、合成 seed、feature API、Auth／Storage 相容性；PGlite 通過不足以結案。
6. 以新 ADR supersede ADR-0003，更新本文件與 phase report。已有 migration history 的環境須先決定 reconciliation，不能把新的 CREATE TABLE baseline 直接套用到既有 DB。

## 往後 migration 慣例

新 SQL 使用 `supabase/migrations/YYYYMMDDHHMMSS_description.sql`，說明目的、來源、風險、測試與 rollback。舊 [legacy-migrations](../../supabase/legacy-migrations/README.md) 唯讀，保留歷史，不自動 replay；不得修改 p9 成員資料來當 seed。**p2b 永遠不能原樣執行**。

先以 guarded local reset／seed 與合成資料驗證，再審查升級現有 schema 的路徑；本機 Postgres 17 不能代表正式版本。未經使用者明確核准，不得 remote link／db push、production migration、啟用 RLS 或部署。

## 2026-12-25 addendum — owner-confirmed DB backup / restore PASS

本節取代上方較早的 DB drill pending／NOT VERIFIED 紀錄；證據來自 owner 回報，worker 未讀取真實備份或報告、未連線服務。

- **0.3 DB 備份與還原 PASS（public-schema、隔離演練範圍）**：owner 於 2026-12-24 建立新的加密 public-schema dump（批次 timestamp `20261224T183837Z`），作為 PRIMARY baseline；較早 dump 的密語無法確認，因此建立新副本。舊成功、failed／partial dumps 全部保留，沒有刪除。分類位置僅記 `~/trip-record-backups/database/`。
- Synthetic **PASS（exit 0）**；新 dump real drill **PASS**，image `postgres:17.6`、`server_version_num=170006`，faithful／compatibility 兩模式各 **0 restore errors**。Faithful：`data_restore=pass`、`schema_objects=pass`、`permissions_acl=pass`（ACL restored）；compatibility（`--no-owner --no-acl`）：data／schema pass，permissions `not_verified`。兩模式 `external_dependencies=not_verified`、`app_usability=not_verified`。Teardown **PASS**，無殘留 containers。
- 已還原 13 public tables；13 PK、14 FK 全 validated、0 orphan rows；唯一外部 FK 為 `trip_members.user_id → auth.users`。3 unique、2 check constraints；17 indexes、0 invalid；0 sequences（UUID PK）、0 triggers、0 public functions。Extensions：pgcrypto、plpgsql、uuid-ossp；extension reference inventory 不完整，外部依賴仍未驗證。
- 13 表 RLS 全 disabled；anon、authenticated、service_role 各自對每表持有全部 8 種 table privileges。這是 dump 還原事實，不是安全上線狀態。Data API 維持 disabled、Storage lockdown 保留，待 owner release gates。
- R2 inventory 為 2026-12-24T17:18Z，新 DB dump 為 2026-12-24T18:38Z，約 **80 分鐘 snapshot skew**。Reconcile 必須記錄此時間差，小幅差異須依快照時間解讀，不能直接推定物件遺失。

DB PASS 不涵蓋 Auth users／identities、完整 Supabase services、外部依賴或應用可用性。Phase 0 整體仍 **PARTIAL**：Auth export scope、Storage service restore、完整 local Supabase integration、正式／實機功能驗收、其餘雲端盤點與治理項目依原清單追蹤；完整本機媒體還原屬可選。R2 sample restore 已 PASS。真實欄位 catalog 與 inferred baseline 的校正仍待完成。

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

### Verified dump fingerprints vs inferred baseline

比對 `supabase/migrations/20261224000000_baseline_inferred.sql`；相同演算法：按 `attnum` 排序的 `md5(attname:format_type:attnotnull)`（欄位串接分隔方式相同）。MATCH 僅證明欄名／型別／NOT NULL／順序指紋相符，不涵蓋 defaults、constraints、ACL 或應用行為。以下欄數為 inferred → restored。

| Public table | Fingerprint | 欄位數／已知差異 |
|---|---|---|
| group_members | MATCH | 相同 |
| groups | MATCH | 相同 |
| trip_journals | MATCH | 相同 |
| trip_memos | MATCH | 相同 |
| wish_places | MATCH | 相同 |
| trip_accommodations | DIFF | 欄數相同；型別／nullable／順序差異待逐欄確認 |
| trip_bucket_list | DIFF | 欄數相同；型別／nullable／順序差異待逐欄確認 |
| trip_expenses | DIFF | 欄數相同；型別／nullable／順序差異待逐欄確認 |
| trip_members | DIFF | 欄數相同；型別／nullable／順序差異待逐欄確認 |
| trip_itinerary | DIFF | 14 → 17 |
| trip_member_ticket_status | DIFF | 5 → 6 |
| trip_photos | DIFF | 7 → 8 |
| trips | DIFF | 8 → 9 |

逐欄差異尚待 owner 的唯讀 information_schema listing；不能根據額外欄位數推測欄名或用途，也不能將 inferred migration 升格為 VERIFIED production baseline。
