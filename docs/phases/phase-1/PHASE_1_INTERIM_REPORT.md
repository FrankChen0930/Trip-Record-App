# Phase 1 Interim Report（含 Hotfix 1.0 驗收與 Phase 0 狀態）

**日期：** 2026-12-25

**分支：**

| 分支 | HEAD | 內容 |
|---|---|---|
| `feat/korea-upgrade-phase-1` | `d76440e` | 已包含 `hotfix-1.0-rc3` |
| `hotfix/1.0-security` | tag `hotfix-1.0-rc3` = `b26a77d` | 自正式版 `c3c6686` 分出 |

全部為本機分支：**沒有 push、merge 到 main 或部署**。正式 DB 沒有任何 migration；Data API 維持關閉。

**證據等級：** 下文的「PASS」除非另外註明，都是**本機隔離層級**（unit、PGlite、mock browser、Chromium 手機模擬），不等於正式環境或實機驗收。

---

## 1. 已完成的實際修改

### 1.1 Phase 1.1 專案健康（`edfad8a`）

- **依賴升級：** Next 16.1.6 → 16.5.3；SheetJS 0.18.5 → 官方 0.20.3（CDN tarball，鎖 integrity，見 ADR-0006）；只用針對性 overrides 修補間接依賴，沒有 `audit fix --force`。
- **lint：** 產品程式碼 71 errors → 0，沒有用任何 `eslint-disable`。
- **已修缺陷：**
  - P2-4：手機照片操作列被 BottomTabs 遮住。
  - P2-5：個人 memo 分頁缺失。
  - KI-N1：手機首頁的主題入口被隱藏。
  - usePlanData、useMemoMembers 吞掉錯誤：改為顯示錯誤並可重試（`QueryError`）。
- 已修好的 expected failure 都改成正式斷言。

### 1.2 開發環境隔離強化（`96fd28a`）

- dev、build、e2e 都在**不含任何 `.env*` 檔的暫存工作目錄**執行。子程序的環境變數採白名單，從父 shell 繼承的未知變數會被移除。
- 驗證方式是用假憑證的 canary 檔案（`.env.local` 等）：Next 不會載入未列名的變數，父 shell 匯出的變數也不會滲入（`npm run verify:isolation`）。

### 1.3 Phase 1 權限模型（`f1bdec0`，`9424fab`）

- **`lib/authz/`：** domain model、權限矩陣、存取判斷函式、邀請狀態機、旅程生命週期、帳號綁定規則、甲到庚情境的合成 fixtures。
- **SQL 草稿：** `supabase/drafts/phase1/`，標示 DRAFT，未與正式 schema 核對。
- **設計文件：** `PERMISSION_MODEL.md`、`MIGRATION_DESIGN.md`、`API_AUTHZ_DESIGN.md`。
- **獨立審查 R2：** 3 High、4 Medium，全部修正並附回歸測試（`REVIEW_R2_AUTHZ.md`）。

### 1.4 Phase 2 純邏輯（`dcb0767`）

- **`lib/domain/`：** 精確金額與分攤、預算/已付款/實支、IANA 時區時間軸、五級投票、備選池狀態、地點與足跡、來源時效、匯入契約 v1（含驗證器、冪等、預覽與套用、安全撤銷）。
- **尚未接通：** UI、資料庫與正式整合都還沒做。

### 1.5 Hotfix 1.0（`hotfix-1.0-rc3`，已合入 Phase 1）

- **身分與登入：**
  - 必須登入 Supabase；已登入但沒有對應成員的帳號，看到「尚未獲得授權」畫面。
  - 成員綁定只認 **Google identity 回報的 `email_verified`**，管理員綁定作為後備。
  - PIN 與本機身分切換已退役（PIN 值暫時保留在資料庫）。
- **RLS：**
  - 13 張表全部啟用 RLS；撤銷 anon、PUBLIC 和多餘的 authenticated 權限，包含欄位層級與 sequence 權限。
  - 依群組隔離資料；`group_id` 為 NULL 的舊旅程只有管理員看得到。
  - 防止自行提升權限（改 role、user_id、email、pin、群組）。
- **伺服器 API：** 7 支既有 API 加上 bearer token 驗證；照片刪除會先檢查全域共用引用，避免誤刪別處仍在用的物件。
- **媒體隱私：**
  - R2 改由伺服器簽發 15 分鐘的 GET 網址；Supabase Storage 改用簽名網址。
  - 新的 RESTRICTIVE storage policy，含 lockdown 切換流程與重新封鎖用的 SQL。
  - 媒體引用完整性 trigger；歷史照片相容。
- **使用體驗：** Data API 關閉時顯示「服務維護中」；錯誤不再顯示成空清單；被拒的寫入不再顯示成功。
- **文件：** 部署、rollback、Auth 設定 checklist（`docs/hotfix/`）。

### 1.6 Phase 0 備份與還原工具

- **R2：** 唯讀盤點、可續傳下載、加密打包、驗證、抽樣與全量還原。
- **DB：** public schema 備份與驗證。
- **Supabase Storage：** 封面備份。
- **比對：** 資料庫與物件的 reconcile。
- **Docker 還原演練：** 隔離加固、兩種還原模式、去識別化驗證。
- **錯誤處理：** 錯誤分 9 類；所有前置檢查都在要求密語之前完成；工作目錄權限 700。

## 2. 測試結果與 Phase 0 的差異

| 檢查 | Phase 0 基準 | Phase 1 分支（`d76440e`） | Hotfix rc3 |
|---|---|---|---|
| typecheck | PASS | PASS | PASS |
| lint | 71 errors（產品 33） | **0 errors**／5 warnings | 33 errors（皆為正式版既有；Phase 1 已修） |
| unit（`npm test`） | 73 | **462** | 109 |
| DB（PGlite） | 8 | **38** | 38 |
| scripts | 17 | **66** | 18 |
| e2e（mock backend；desktop＋兩種 Chromium 手機模擬） | 49 通過／13 預期失敗／4 跳過 | **134 通過／0 預期失敗／4 跳過** | 110 通過／4 跳過 |
| 隔離 build | PASS | PASS | PASS |
| npm audit（prod／all） | 9／25 | **0／0** | 0／0 |
| 隔離 canary 驗證 | — | PASS | — |

P0-1（跨朋友圈越權）的 6 個 expected failure，已在合入 Hotfix 後改成正式通過的斷言。

**限制：** mock browser 只模擬 RLS 拒絕；真正的保證來自 PGlite RLS 測試，而 PGlite 跑的是**推導 schema**。

## 3. 已修復的既有問題

| 問題 | 狀態 | 證據 |
|---|---|---|
| P0-1 RLS 未啟用，anon 可完整 CRUD | 本機已修（Hotfix SQL） | `tests/db/hotfix-rls.test.mjs` |
| PIN 明碼作為授權依據 | 已退役（值仍在，待受控清理） | e2e identity、unit |
| 7 支 API 只檢查 Origin | 加上 bearer token 與 RLS 授權 | `lib/serverAuth.test.ts` |
| 媒體公開網址 | 改簽名網址（R2 公開網址已由你停用） | `lib/photoUrls.test.ts`、`tests/db/storage-media.test.mjs` |
| 依賴漏洞（next critical、xlsx high 等） | 0 | `npm audit` |
| lint 71 errors | 0（Phase 1 分支） | `npx eslint .` |
| P2-4／P2-5／KI-N1／錯誤被吞 | 已修 | e2e |
| 照片刪除可能誤刪共用物件 | 已修 | R3-6 |
| 媒體引用竄改可取得他組物件 | 已修 | R5-1 |

## 4. 尚未處理的安全問題（殘餘風險）

1. **Hotfix 尚未套用到正式環境：** 正式 DB 仍是 RLS 關閉加上 anon 全權限，目前靠「Data API 已關閉」暫時阻擋。
2. **Storage 原本 7 條寬鬆 policy 仍在：** 目前靠 emergency lockdown 封鎖；Phase 1 需要你提供 `pg_policies` 清單後，依名稱清理。
3. **Realtime DELETE 事件：** 任何已登入的訂閱者都可能收到被刪資料的主鍵和時間（RLS 不過濾 DELETE），已列為已接受的殘餘風險。
4. **簽名網址：** 撤銷權限後，已簽出的網址最多還有 15 分鐘有效；已下載的副本無法收回。
5. **PIN 值仍以明碼存在 `trip_members.pin`：** 已撤銷讀取權限，清理 migration 尚未做。
6. **`email` 欄位：** 只有本人和管理員看得到，但值仍在表中。
7. **Auth 設定：** 是否開放 email/password 註冊、是否需要 email 確認，尚待你在 Supabase 後台檢查（Hotfix release gate）。
8. **NULL-group 舊旅程、沒有擁有者的舊收藏：** 改為只有管理員可見，需要你確認這對歷史資料的影響。
9. **Phase 1 正式權限模型尚未接通：** 包括 trip_participants、邀請制、Owner 維護模式、旅程生命週期等。Hotfix 是「依群組」的最小安全版本。

## 5. 被正式環境或 Docker 阻擋的工作

| 工作 | 阻擋原因 |
|---|---|
| 用真實 schema 核對所有 SQL | 需要 `pg_dump --schema-only`，或還原演練的 schema 指紋 |
| DB 隔離還原演練（real） | synthetic 需先通過（readiness 已修，待你重跑） |
| 本機 Supabase stack（Auth、PostgREST、Storage 的整合測試） | Docker 目前只能用 sudo；`supabase start` 需要非 root 的 Docker 存取 |
| Hotfix 正式套用與 smoke | 未授權（由你執行） |
| 實機手機測試、真實 OAuth、真實 R2 簽名與 CORS | 需要正式或預覽環境 |

## 6. 需要你提供的資訊或操作

1. **重跑 synthetic 還原演練**（`bash scripts/drill/drill.sh synthetic`）。通過後再跑 real，並貼回摘要。
2. **Storage policy 清單（唯讀）：** 在 SQL editor 執行以下查詢，回傳 policy 名稱與條件（不含個資）：
   ```sql
   select policyname, permissive, roles, cmd, qual, with_check
   from pg_policies where schemaname = 'storage';
   ```
3. **Auth 設定：** 目前啟用的 providers（Google、Email、Magic Link）、是否允許註冊、是否需要 email 確認。只要回報設定狀態。
4. **三位未綁定成員：** 確認他們各自使用哪個 Google 帳號。email 由你在 SQL 或管理介面設定，**不要貼到對話**。
5. **歷史資料可見性：** 確認 NULL-group 旅程與沒有擁有者的收藏改成只有管理員可見，是否可以接受。
6. **reconcile 統計：** 用現有的 DB 備份和 R2 inventory 跑 `scripts/backup/reconcile.sh`，取得「不符合 key 規則的照片列／缺少物件／孤兒物件」的數量，用來確認歷史照片相容性。
7. **Docker 權限的長期做法：** 加入 docker 群組、改用 rootless Docker，或維持只用 sudo。這決定本機 Supabase 整合測試能不能做。

## 7. 正式環境恢復服務的必要條件（依序）

1. **備份：** DB 加密備份 ✔、R2 ✔、Storage ✔。DB 還原演練：synthetic → real **尚未完成，必須先通過**。
2. 用真實 schema 核對 Hotfix SQL 的假設（從還原演練取得 schema 指紋）。
3. 完成 Auth 設定 checklist，並準備三位未綁定成員的 email。
4. 部署 Hotfix app（Data API 仍關閉，畫面顯示「服務維護中」）：先在 Vercel Preview 測試，再上 Production。
5. 執行 `preflight_readonly.sql`，再以單一交易套用 `20261225000100_hotfix_rls.sql`。
6. 執行 postcheck，並用 caller-role SQL 驗證（anon、未綁定帳號、成員、他組成員、管理員）。
7. Storage 切換交易：套用 media policies → 驗證 → 同一交易內移除 lockdown（`docs/hotfix/STORAGE_MEDIA_SWITCHOVER.md`）。
8. 由你**重新開啟 Data API**，逐人實際 smoke：登入、旅程、行程、記帳、相簿、封面、他組資料被拒。
9. **Rollback 條件：** 先關 Data API，再執行 rollback SQL。

## 8. 後續建議開發順序

1. **本週（韓國行規劃前）：** 完成上面第 7 節的 1–8 步，恢復安全的共同規劃。
2. **Phase 1（正式權限）：**
   - 接上 `lib/authz` 的伺服器端資料層：從 SSR session 解析身分，把權限判斷搬到伺服器。
   - `trip_participants` 與邀請制（審核模式），合併 Hotfix 的群組規則。
   - Storage 寬鬆 policy 清理；PIN、email 敏感欄位的受控清理 migration。
3. **韓國行需要、而且 Phase 2 純邏輯已就緒的項目：** 多幣別記帳 UI（KRW 原幣、TWD 結算、手動匯率）、住宿與航班的資料表和畫面、JSON 匯入（Phase 3）。
4. **Phase 4–5：** MCP（沿用匯入契約與 authz）、離線唯讀、NAVER／Kakao 地圖連結。

## 9. 獨立審查紀錄

| 審查 | 範圍 | 結果 |
|---|---|---|
| R2 | `lib/authz`、SQL 草稿、匯入契約、金額 | 3H／4M → 全部修正 |
| R3 | Hotfix `104a202` | 3H／6M／1L → 全部修正 |
| R4 | Hotfix R3 修正覆核 | 5 個新發現 → 全部修正 |
| R5 | 媒體批次 | worker 自行發現的上線阻擋問題 → 已修 |
| R6 | 歷史照片相容性 | 協調者審查發現 → 已修 |

R4 審查者的最終報告被外部內容過濾器中斷；`REVIEW_R4_HOTFIX.md` 是依它實際執行的重現紀錄整理的。

## 2026-12-25 addendum — owner-confirmed DB backup / restore PASS

本節取代上方較早的 DB drill pending／NOT VERIFIED 紀錄；證據來自 owner 回報，worker 未讀取真實備份或報告、未連線服務。

- **0.3 DB 備份與還原 PASS（public-schema、隔離演練範圍）**：owner 於 2026-12-24 建立新的加密 public-schema dump（批次 timestamp `20261224T183837Z`），作為 PRIMARY baseline；較早 dump 的密語無法確認，因此建立新副本。舊成功、failed／partial dumps 全部保留，沒有刪除。分類位置僅記 `~/trip-record-backups/database/`。
- Synthetic **PASS（exit 0）**；新 dump real drill **PASS**，image `postgres:17.6`、`server_version_num=170006`，faithful／compatibility 兩模式各 **0 restore errors**。Faithful：`data_restore=pass`、`schema_objects=pass`、`permissions_acl=pass`（ACL restored）；compatibility（`--no-owner --no-acl`）：data／schema pass，permissions `not_verified`。兩模式 `external_dependencies=not_verified`、`app_usability=not_verified`。Teardown **PASS**，無殘留 containers。
- 已還原 13 public tables；13 PK、14 FK 全 validated、0 orphan rows；唯一外部 FK 為 `trip_members.user_id → auth.users`。3 unique、2 check constraints；17 indexes、0 invalid；0 sequences（UUID PK）、0 triggers、0 public functions。Extensions：pgcrypto、plpgsql、uuid-ossp；extension reference inventory 不完整，外部依賴仍未驗證。
- 13 表 RLS 全 disabled；anon、authenticated、service_role 各自對每表持有全部 8 種 table privileges。這是 dump 還原事實，不是安全上線狀態。Data API 維持 disabled、Storage lockdown 保留，待 owner release gates。
- R2 inventory 為 2026-12-24T17:18Z，新 DB dump 為 2026-12-24T18:38Z，約 **80 分鐘 snapshot skew**。Reconcile 必須記錄此時間差，小幅差異須依快照時間解讀，不能直接推定物件遺失。

DB PASS 不涵蓋 Auth users／identities、完整 Supabase services、外部依賴或應用可用性。Phase 0 整體仍 **PARTIAL**：Auth export scope、Storage service restore、完整 local Supabase integration、正式／實機功能驗收、其餘雲端盤點與治理項目依原清單追蹤；完整本機媒體還原屬可選。R2 sample restore 已 PASS。真實欄位 catalog 與 inferred baseline 的校正仍待完成。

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

最新狀態取代 §5 real drill blocked、§6.1 重跑要求與 §7.1 尚未完成：DB backup／isolated restore gate 已 PASS，無須因舊 pending 紀錄重跑。§5 schema 核對及 §7.2 仍 OPEN；八個 DIFF 表與 hotfix dependency matrix 見 [Hotfix acceptance](../../hotfix/HOTFIX_1_0_ACCEPTANCE.md)。Phase 1 後續整合、部署及真實 smoke 尚未完成。

## 2026-12-25 continued implementation（wt/phase1-c）

狀態：**IMPLEMENTED / LOCALLY TESTED**。新增共用 server context／Repository／嚴格 authorization service、hotfix 相容委派、既有成員普通入群 RPC、歷史待整理指派／復原、用量統計與 Owner maintenance 草稿／UI stub。所有 production 未核對欄位、缺 lifecycle／作者資料、MCP grant／人類再驗證與 UI 瀏覽器驗收仍明示待辦；不宣稱 Phase 1 完成或上線安全。新增草稿未套 production，Data API 關閉與 hotfix-first 基線不變。

本批交接與檢查見 [CONTINUED_IMPLEMENTATION](CONTINUED_IMPLEMENTATION.md)，API 契約與限制見 [SERVER_DATA_LAYER](SERVER_DATA_LAYER.md)。先前測試數字僅屬歷史紀錄，不涵蓋本批變更。未提交／推送／合併，未執行 build/e2e。
