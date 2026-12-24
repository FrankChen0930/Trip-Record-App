# PHASE_0_ACCEPTANCE

- **日期：** 2026-12-24
- **分支：** `feat/korea-upgrade-phase-0`（本機）
- **基準：** `baseline/pre-korea-upgrade-20261224` → `c3c6686`

## 標記規則

| 標記 | 意思 |
|---|---|
| PASS | 已實際執行，並有驗證證據 |
| PARTIAL | 部分完成，或只在受限範圍內驗證 |
| FAIL | 執行後未達標準（含誠實記錄的既有缺陷） |
| BLOCKED | 因權限、工具或安全規則而無法執行 |
| NOT VERIFIED | 尚未或無法驗證 |

另外四項原則：
- **工具建立完成，不等於備份已執行。**
- **Mock 測試，不等於正式服務驗證。**
- **編譯成功，不等於功能可用。**
- **手機模擬，不等於實體手機驗收。**

## Phase 0.1 — Git Baseline 與復原基準：**PASS**

| 項目 | 結果 | 證據 |
|---|---|---|
| Repository root | PASS | `<repository-root>` |
| HEAD、branch、remote、working tree 紀錄 | PASS | HEAD `c3c6686`；remote `origin`（GitHub，**Public**） |
| 本機 main 與遠端 main 差異 | PASS | `git ls-remote`：遠端 main = `c3c6686`，與本機一致（沒有 fetch） |
| 保留既有未提交與未追蹤檔案 | PASS | 都還在；`.gitignore` 的既有變更已併入分支 commit（純保護性規則） |
| 正式版本與最後穩定版本 SHA | PASS | GitHub Deployments：Production `c3c6686`（success，2026-11-29T17:41:55Z） |
| Baseline tag | PASS | `baseline/pre-korea-upgrade-20261224`（annotated、本機、未覆蓋任何既有紀錄） |
| 開發分支 | PASS | `feat/korea-upgrade-phase-0`；main 沒有被修改 |
| Git bundle | PASS | `~/trip-record-backups/git/` |
| 備份完整性與可讀性 | PASS | `git bundle verify` 通過；clone 還原後 `c3c6686` 的 tree 完全一致；有 SHA-256 manifest |
| 不在 Git 中的重要項目紀錄 | PASS | 見完成報告 §3。未追蹤的工具檔已打包成 tarball，掃描後沒有發現秘密 |
| 沒有 push、merge、deploy，沒有把秘密或備份加入 Git | PASS | 只做本機 commit；staged 內容已掃描 |

## Phase 0.2 — 正式環境與雲端服務盤點：**PARTIAL**

| 項目 | 結果 | 說明 |
|---|---|---|
| CLI、SDK、授權盤點 | PASS | 2026-12-25：PG client 17.12、GnuPG 2.4.4；沒有 Docker 或 PG server binaries；雲端登入不在本輪使用 |
| Vercel：正式站運作 | PASS | HTTP 200，Vercel edge `hkg1` |
| Vercel：正式部署 commit | PASS | `c3c6686`（GitHub Deployments API） |
| Vercel：Git integration | PASS | push 到 main 時自動部署 Production（Deployments 紀錄） |
| Vercel：方案、Node 版本、env 名稱、domains、Fluid、用量 | BLOCKED | 沒有 Vercel 登入 → HUMAN_ACTION H7 |
| Supabase：專案是否運作、是否暫停、region、方案 | PASS（owner 確認） | Healthy、Free、Singapore、PG 17.6；Data API disabled，必須保持 |
| Supabase：實際 schema、constraints、RLS、policies、grants、extensions | PARTIAL | owner 確認 13 表、全數 RLS disabled、anon/authenticated broad grants；public dump 已備份，尚未校正 inferred baseline 或驗證完整 dependency/restore |
| Supabase：Auth providers、成員綁定統計 | PARTIAL | owner 確認 2 bound / 3 unbound；Auth/users export decision 尚待處理 |
| Supabase：Storage bucket、備份與 PITR | PARTIAL | owner 確認 Dashboard No backups；Storage 兩 buckets 已由 owner 手動備份與完整性驗證，詳見末節 |
| R2：bucket、物件數、容量、CORS、lifecycle | PARTIAL | Standard／APAC；owner inventory 1078 objects、826,024,241 bytes；CORS／lifecycle 未新增驗證 |
| R2：public access、custom domain | PASS（owner） | Public Development URL DISABLED；無 custom domain |
| Google Cloud：API、key 限制、billing、quota、OAuth | BLOCKED | → H9 |
| 沒有修改任何正式雲端設定 | PASS | 只執行唯讀 HTTP（首頁 HEAD、無 Origin 的 API 403 檢查）與 GitHub API |

## Phase 0.3 — 資料備份與復原能力：**PARTIAL**

| 項目 | 工具已完成 | 備份已執行 | 完整性已確認 | 還原已驗證 |
|---|---|---|---|---|
| Git（程式碼與歷史） | PASS | PASS | PASS | PASS |
| 未追蹤的 AI 工具與設定 | PASS | PASS | PASS（checksum） | NOT VERIFIED |
| DB Schema（public only） | PASS（`db-public-backup.sh`；新 live flow 未驗證） | PASS（owner 2026-12-24） | PASS（owner checksum + decrypt + pg_restore 串流） | PASS（new PRIMARY；isolated drill） |
| DB 資料（public only） | PASS（`db-public-backup.sh`） | PASS（owner 2026-12-24） | PASS（13 表、六項筆數） | PASS（new PRIMARY；isolated data_restore） |
| R2 物件清單、keys、大小、etag | PASS | PASS（owner 2026-12-24/25） | PASS（owner） | — |
| R2 物件內容（照片、影片、縮圖） | PASS | PASS（owner：1078 objects） | PASS（checksum + decrypt listing） | PASS（owner sample：5 objects）；full local 尚未跑 |
| Supabase Storage（trip-covers／trip-photos） | PASS（owner manual flow；repo helper available） | PASS（owner：1 + 3 objects） | PASS（AES256 + SHA-256 + 原檔比較） | NOT VERIFIED |
| 加密（gpg AES256 與金鑰復原流程） | PASS（tty→fd 3） | PASS（owner DB；本輪 random GPG selftest） | DB 由 owner 驗證；媒體未驗證 | — |
| Manifest、checksum、筆數比對 | PASS（`manifest.mjs`、`verify.mjs`，以合成資料測試） | — | — | — |
| 隔離環境還原演練 | PASS（Docker owner-run tooling ready） | PASS（owner synthetic／real） | PASS | PASS（DB isolated；app not_verified） |

| 容量與安全項目 | 結果 | 說明 |
|---|---|---|
| 本機磁碟（WSL） | PASS | WSL 顯示可用 733 GB，**但實際上限是 Windows D:** |
| Windows host 實際容量 | PASS | vhdx 位於 `D:\WSL\Ubuntu-24.04`；D: 剩餘 79.1 GB；停止門檻 50 GB |
| 預估備份容量 | PARTIAL | 依歷史紀錄估計 1–2 GB；需要 H2 的實際數字 |
| 費用評估 | PASS | R2 egress 免費、Class B 遠低於額度、DB 很小 |
| 安全存放位置 | PASS | `~/trip-record-backups/<category>/`（700 權限，不在 Git、不同步雲端） |
| 備份腳本**不讀取** `.env.local` | PASS | 只接受明確指定的 `--config`；已用 grep 審查 |

## Phase 0.4 — 開發與測試環境隔離：**PARTIAL**

| 項目 | 結果 | 說明 |
|---|---|---|
| `.env.example`、Development、Test 範本 | PASS | 三個範本，只有變數名稱，沒有值 |
| Production 環境文件 | PASS | `docs/dev/ENVIRONMENTS.md`、`docs/ops/DEPLOYMENT.md` |
| Environment validation | PASS | `lib/env`，4 個 unit tests |
| Test Database Guard（fail-closed） | PASS | 只允許 loopback；`*.supabase.co` 會被拒絕；實測正式型 URL 被拒（exit 1） |
| 缺少測試設定時停止，不 fallback 到正式環境 | PASS | guard 測試涵蓋 |
| Next.js 不載入正式 `.env.local` | PASS | 已讀 `@next/env` 原始碼確認：已定義的 key 不會被覆寫；E2E 從不含 `.env` 的 snapshot 執行 |
| 測試不呼叫可能產生費用的外部 API | PASS | 瀏覽器與 server 端的外部 fetch 都會被阻擋，並有測試驗證 |
| 開發環境不使用正式照片 bucket | PASS | 隔離環境的 R2 憑證被清空、bucket 設為 `trip-photos-local` |
| Local Setup、Test Setup、Reset scripts | PASS | 可執行；沒有 Docker 時會明確停止 |
| Migration 基礎 | PASS | Supabase CLI scaffold；legacy SQL 搬移（byte-identical）；timestamped baseline |
| Synthetic seed（完整代表性情境） | PASS | 2 個朋友圈、跨群組成員、admin、已綁與未綁、台灣過去旅程、韓國 2027-01 旅程等 |
| Seed 符合實際 schema | PARTIAL | 符合**推導**的 schema；**實際正式 schema 尚未驗證** |
| 離線隔離 DB（PGlite） | PASS | `npm run test:db` 8/8 |
| 本機 Supabase stack | BLOCKED | 沒有 Docker → H6 |
| 沒有修改系統全域設定 | PASS | 瀏覽器函式庫解壓到使用者目錄；沒有使用 sudo |

## Phase 0.5 — 現有功能基準測試：**PARTIAL**

| 項目 | 結果 | 數據 |
|---|---|---|
| 改版前原始結果 | PASS | 來自 2026-12-24 稽核（`c3c6686`）：typecheck 通過、69/69、lint 71 errors、build 需要 env |
| Typecheck | PASS | 0 診斷 |
| Unit tests | PASS | 73/73 |
| Lint | FAIL（既有問題） | 170 problems（71 errors，產品程式 33）；Phase 0 新檔案 0 problems → 列入 Phase 1 |
| Build（隔離 placeholder env） | PASS | 只證明能編譯，**不代表功能可用** |
| Dependency audit | FAIL（既有問題） | prod：9（1 critical `next`、`xlsx` high 無修補）；Phase 0 沒有新增有漏洞的套件 |
| Environment validation | PASS | 由 unit 測試與 guard 實測驗證 |
| DB 整合（PGlite） | PASS | 8/8 |
| Browser smoke（**MOCK BACKEND**） | PASS（0 非預期失敗） | 66 個案例：49 通過、13 預期失敗、4 跳過 |
| 涵蓋 16 類操作 | PARTIAL | 1–14、16 有 mock 覆蓋；照片上傳只到隔離 mock；地圖、OAuth 沒有覆蓋 |
| Mobile viewport | PASS（**僅模擬**） | Pixel 7、iPhone 14 都以 Chromium 模擬；沒有 WebKit |
| 實體手機測試 | NOT VERIFIED | 屬於 Phase 6 |
| 本機 Supabase 整合測試 | BLOCKED | 9 個案例自動跳過 → H6 |
| 既有缺陷 | FAIL（如實記錄） | P0-1 跨朋友圈直接存取未受限制；P2-4 手機照片操作列被遮住；P2-5 個人 memo 分頁缺失；KI-N1 手機首頁主題入口被隱藏 |

## Phase 0.6 — 持續開發與專案治理：**PASS**

以 docs 審查結果為準，見完成報告 §8。

| 項目 | 結果 |
|---|---|
| Project Overview、Architecture、Dev Guide、Schema、Backup、Testing、Deployment | PASS |
| Roadmap（Phase 0–6）、Known Issues、ADR、Phase Progress、Phase 模板 | PASS |
| Agent Handoff、Human Decision Log | PASS |
| 整合既有文件（README、STATUS、AGENTS） | PASS |
| Ruflo memory（`trip-record` namespace） | PASS |

## 額外：MCP 技術可行性調查：**PASS（文件調查）**

- 有官方文件依據；ChatGPT 帳號資格與 Supabase OAuth audience 行為列為 **NOT VERIFIED**。

## 完成條件檢查

| 條件 | 結果 |
|---|---|
| 已授權且可獨立完成的任務都已完成 | PASS |
| 剩餘阻礙都有原因與處理方式 | PASS（HUMAN_ACTION_REQUIRED） |
| Git baseline 與還原資訊已記錄 | PASS |
| 成果已整理、必要文件已產出 | PASS |
| 沒有修改正式環境 | PASS |
| 沒有洩漏敏感資訊 | PASS（staged 內容與報告都已掃描） |
| 沒有異常磁碟消耗 | PASS（見完成報告 §9） |

## 是否具備進入 Phase 1 的條件

**有條件具備。** 下列兩項是 Phase 1 中**任何正式 DB 或權限變更之前**的硬性前提：
1. H5：完成 DB、R2、Storage 的實際備份與完整性驗證。
2. H3 或 H4：取得正式 schema。

另外強烈建議先完成 H6（Docker 本機 Supabase），讓 RLS 開發有隔離環境。在這些完成之前，Phase 1 只能做不碰正式環境的工作：程式修正、lint、依賴升級評估、RLS 設計與本機測試。

## 2026-12-25 addendum — 0.2 / 0.3 / 0.4 最新驗收

本節及已更新的 0.2/0.3 表格優先於 2026-12-24 歷史結果。

- **0.2 PARTIAL**：owner 確認 Healthy / Free / Singapore / PG 17.6；13 public tables，RLS 全 disabled，anon/authenticated broad grants；**Data API 已由 owner disabled，必須保持**；Dashboard 顯示 No backups；成員 **2 bound / 3 unbound**。不執行舊 REST 盤點。
- **0.3 PARTIAL**：H5-DB DONE。owner 於 **2026-12-24** 完成 public-only 加密 dump 並驗證 SHA256SUMS、decrypt / pg_restore 串流、13 表與 baseline：trips=6、trip_members=5、groups=3、trip_itinerary=118、trip_expenses=100、trip_photos=543。DB restore 未驗證；R2 / Storage 尚未執行與驗證。成功備份與兩個 failed/partial 目錄保持原樣。
- **0.4 PARTIAL**：本機 PG client **17.12**、GnuPG **2.4.4** 可用；PGDG apt source 已確認；沒有 Docker 或 PG17 server binaries。新增 normal-user / unix-socket-only cluster drill 工具不需要 Docker，但完整 PG17 drill 尚未執行。Auth/users stub 只是 dump 所引用 UUID 的本機 dependency，不是帳號還原。

備份 config 僅允許 repo 外私有 `backup.env`（600）加明確 `--config`；密語只走 tty→GPG fd 3；`/mnt/d` 與 target 各保留 50 GiB。Manifest keys 只寫私有目錄；公開輸出與 drill 報告只有統計／安全 object OIDs。無正式連線，無讀取 `.env.local`，無 commit。

已通過的 synthetic / local 測試不升級 R2 / Storage 或 DB restore 的正式驗收狀態。Phase 1 正式 DB／權限變更前仍需補齊媒體備份及完整性驗證，並先做隔離還原。Owner 指令見 [MEDIA_BACKUP_RUNBOOK](../../ops/MEDIA_BACKUP_RUNBOOK.md) 與 [RESTORE_DRILL_RUNBOOK](../../ops/RESTORE_DRILL_RUNBOOK.md)。

本輪檢查：scripts **36/36**、unit **426/426**、typecheck **0 diagnostics**、scripts ESLint **0 errors / warnings**、repo 所有 shell `bash -n` **7/7**；GPG selftest 與合成媒體 tty archive/verify 通過（capacity mock）。`shellcheck` 未安裝，未執行。真實 PG17 restore 與所有 live cloud 流程仍未驗證。

## 2026-12-25 addendum — sudo-only Docker restore drill

H6 infrastructure update (owner verified): WSL2 Ubuntu 24.04.4 with systemd has
native Docker Engine CE 29.10.2 + Compose 5.8.1 installed; no Docker Desktop.
Docker requires sudo. The owner is not in docker group; no membership/global daemon
change is authorized or made here. Machine budget: 6 CPU, 11 GiB RAM; D: about
77 GiB free, at least 50 GiB must remain (`df -Pk /mnt/d` only).

Phase 0.4: Docker drill tooling is prepared under `scripts/drill/` and
`docker/drill/`; see [RESTORE_DRILL_RUNBOOK.md](../../ops/RESTORE_DRILL_RUNBOOK.md).
Owner Docker synthetic drill: **NOT YET RUN**. Real encrypted backup dual-mode
restore drill: **NOT YET RUN**. This addendum does not upgrade recovery acceptance.
APP_USABILITY remains NOT VERIFIED without Auth/PostgREST/Storage.

Full local Supabase stack remains blocked under the current normal-user invocation:
`supabase start` needs non-root Docker access, unavailable with sudo-only Docker.
Later owner decision: docker group (root-equivalent), rootless Docker, or keep
sudo-only Docker and use only the project Compose drill path. No option is selected
or implemented by this addendum.


## 2026-12-25 addendum — owner 備份完成與剩餘驗收（本節優先）

以下是 owner 實際執行並驗證的回報，不是 worker 的 production 重跑結果。Phase 0 仍為 **PARTIAL**。

| 項目 | 最新狀態 |
|---|---|
| H5-DB | **DONE：備份與完整性**。2026-12-24 public-schema encrypted dump PASS；Docker owner-run drill 工具已備妥，但 synthetic／real restore drill **NOT YET RUN** |
| H5-R2 | **DONE：備份、完整性與 sample restore**。2026-12-24/25 inventory PASS；1078 objects、826,024,241 bytes，1 encrypted chunk；checksum + decrypt listing PASS；5 objects sample restore PASS。sample-restore 已重跑完整 verify，等同 standalone Step 4；完整本機還原尚未執行（可選） |
| H5-Storage | **DONE：手動備份與完整性**。trip-covers：1 object／2.60 MB；trip-photos：3 objects／10.42 MB。GPG AES256 + SHA-256 + compare with originals PASS；完整服務 restore 未驗證 |
| R2 存取與容量 | Standard／APAC，Public Development URL DISABLED，無 custom domain。密文 791 MiB、目錄合計 1.6 GiB；完成後 D: 可用 76 GiB（歷史量測）。Owner 決定保留明文 staging，不自動刪除 |
| Storage 存取 | 兩 buckets PRIVATE；storage.objects RLS on；7 legacy PERMISSIVE policies 保留，其中 4 條無條件 TO PUBLIC SELECT／INSERT／UPDATE／DELETE。新增 RESTRICTIVE FOR ALL TO anon, authenticated：trip_record_emergency_lockdown，bucket_id NOT IN ('trip-covers', 'trip-photos')；anon／authenticated 各 0 files，admin 4 |
| Production 邊界 | Storage write／delete／API 行為未正式驗證；hotfix 隔離測試不算 production 驗證。替代 policies 套用並驗證前必須保留 lockdown。Data API 必須維持 disabled，hotfix RLS 套用並驗證後由 owner 重新開啟；目前應用無法正常運作。R2 公開 URL 停用使照片顯示中斷，待 hotfix signed URLs 部署 |
| H6 | Docker 已由 owner 安裝並確認，sudo-only；完整 local Supabase stack 的權限方案尚待決策，不以工具就緒宣稱還原成功 |

剩餘 Phase 0 事項依優先順序：

1. **DB restore drill：synthetic → real**，依 [Restore drill runbook](../../ops/RESTORE_DRILL_RUNBOOK.md) 由 owner 執行並保留 sanitized summary。
2. **Storage policy listing**：owner 在私有終端取得 storage schema 的 `pg_policies`，欄位 `policyname, permissive, roles, cmd, qual, with_check`，供 Phase 1 清理設計；不移除緊急 lockdown。
3. **Auth users／identities export decision**：決定匯出與還原範圍；public dump 與 dependency UUID stubs 不包含完整 Auth。
4. **可選完整本機 media restore**；抽樣 PASS 不代表所有 objects 都已還原測試。
5. **Local Supabase stack 決策**：docker group（root-equivalent）、rootless 或維持 sudo-only；本次不更改群組或 daemon。

既有成功、failed／partial 備份保持原樣。僅以 `~/trip-record-backups/database/`、`~/trip-record-backups/r2/`、`~/trip-record-backups/storage/` 記錄分類位置；私人檔案名稱、manifest keys、credentials、hostnames 與帳號資訊不公開。詳見 [Backup and recovery](../../ops/BACKUP_AND_RECOVERY.md)。

## 2026-12-25 addendum — owner-confirmed DB backup / restore PASS

本節取代上方較早的 DB drill pending／NOT VERIFIED 紀錄；證據來自 owner 回報，worker 未讀取真實備份或報告、未連線服務。

- **0.3 DB 備份與還原 PASS（public-schema、隔離演練範圍）**：owner 於 2026-12-24 建立新的加密 public-schema dump（批次 timestamp `20261224T183837Z`），作為 PRIMARY baseline；較早 dump 的密語無法確認，因此建立新副本。舊成功、failed／partial dumps 全部保留，沒有刪除。分類位置僅記 `~/trip-record-backups/database/`。
- Synthetic **PASS（exit 0）**；新 dump real drill **PASS**，image `postgres:17.6`、`server_version_num=170006`，faithful／compatibility 兩模式各 **0 restore errors**。Faithful：`data_restore=pass`、`schema_objects=pass`、`permissions_acl=pass`（ACL restored）；compatibility（`--no-owner --no-acl`）：data／schema pass，permissions `not_verified`。兩模式 `external_dependencies=not_verified`、`app_usability=not_verified`。Teardown **PASS**，無殘留 containers。
- 已還原 13 public tables；13 PK、14 FK 全 validated、0 orphan rows；唯一外部 FK 為 `trip_members.user_id → auth.users`。3 unique、2 check constraints；17 indexes、0 invalid；0 sequences（UUID PK）、0 triggers、0 public functions。Extensions：pgcrypto、plpgsql、uuid-ossp；extension reference inventory 不完整，外部依賴仍未驗證。
- 13 表 RLS 全 disabled；anon、authenticated、service_role 各自對每表持有全部 8 種 table privileges。這是 dump 還原事實，不是安全上線狀態。Data API 維持 disabled、Storage lockdown 保留，待 owner release gates。
- R2 inventory 為 2026-12-24T17:18Z，新 DB dump 為 2026-12-24T18:38Z，約 **80 分鐘 snapshot skew**。Reconcile 必須記錄此時間差，小幅差異須依快照時間解讀，不能直接推定物件遺失。

DB PASS 不涵蓋 Auth users／identities、完整 Supabase services、外部依賴或應用可用性。Phase 0 整體仍 **PARTIAL**：Auth export scope、Storage service restore、完整 local Supabase integration、正式／實機功能驗收、其餘雲端盤點與治理項目依原清單追蹤；完整本機媒體還原屬可選。R2 sample restore 已 PASS。真實欄位 catalog 與 inferred baseline 的校正仍待完成。
