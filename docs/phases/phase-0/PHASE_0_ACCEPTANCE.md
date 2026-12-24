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
| Repository root | PASS | `/home/frank/projects/travel-record-project/my-trip-app` |
| HEAD、branch、remote、working tree 紀錄 | PASS | HEAD `c3c6686`；remote `origin`（GitHub，**Public**） |
| 本機 main 與遠端 main 差異 | PASS | `git ls-remote`：遠端 main = `c3c6686`，與本機一致（沒有 fetch） |
| 保留既有未提交與未追蹤檔案 | PASS | 都還在；`.gitignore` 的既有變更已併入分支 commit（純保護性規則） |
| 正式版本與最後穩定版本 SHA | PASS | GitHub Deployments：Production `c3c6686`（success，2026-11-29T17:41:55Z） |
| Baseline tag | PASS | `baseline/pre-korea-upgrade-20261224`（annotated、本機、未覆蓋任何既有紀錄） |
| 開發分支 | PASS | `feat/korea-upgrade-phase-0`；main 沒有被修改 |
| Git bundle | PASS | `/home/frank/trip-record-backups/git/trip-record-all-20261224.bundle` |
| 備份完整性與可讀性 | PASS | `git bundle verify` 通過；clone 還原後 `c3c6686` 的 tree 完全一致；有 SHA-256 manifest |
| 不在 Git 中的重要項目紀錄 | PASS | 見完成報告 §3。未追蹤的工具檔已打包成 tarball，掃描後沒有發現秘密 |
| 沒有 push、merge、deploy，沒有把秘密或備份加入 Git | PASS | 只做本機 commit；staged 內容已掃描 |

## Phase 0.2 — 正式環境與雲端服務盤點：**PARTIAL**

| 項目 | 結果 | 說明 |
|---|---|---|
| CLI、SDK、授權盤點 | PASS | 只有 `gh` 已登入；沒有 docker、supabase、vercel、wrangler、gcloud、pg_dump |
| Vercel：正式站運作 | PASS | HTTP 200，Vercel edge `hkg1` |
| Vercel：正式部署 commit | PASS | `c3c6686`（GitHub Deployments API） |
| Vercel：Git integration | PASS | push 到 main 時自動部署 Production（Deployments 紀錄） |
| Vercel：方案、Node 版本、env 名稱、domains、Fluid、用量 | BLOCKED | 沒有 Vercel 登入 → HUMAN_ACTION H7 |
| Supabase：專案是否運作、是否暫停、region、方案 | BLOCKED | 唯讀盤點腳本被安全機制擋下；沒有 Dashboard 權限 → H2、H3 |
| Supabase：實際 schema、constraints、RLS、policies、grants、extensions | BLOCKED | 需要 DB 連線或 Dashboard → H3、H4、H5 |
| Supabase：Auth providers、成員綁定統計 | BLOCKED | → H2、H3 |
| Supabase：Storage bucket、備份與 PITR | BLOCKED | → H3 |
| R2：bucket、物件數、容量、CORS、lifecycle | BLOCKED | → H2、H8 |
| R2：public access、custom domain | BLOCKED | → H8 |
| Google Cloud：API、key 限制、billing、quota、OAuth | BLOCKED | → H9 |
| 沒有修改任何正式雲端設定 | PASS | 只執行唯讀 HTTP（首頁 HEAD、無 Origin 的 API 403 檢查）與 GitHub API |

## Phase 0.3 — 資料備份與復原能力：**PARTIAL**

| 項目 | 工具已完成 | 備份已執行 | 完整性已確認 | 還原已驗證 |
|---|---|---|---|---|
| Git（程式碼與歷史） | PASS | PASS | PASS | PASS |
| 未追蹤的 AI 工具與設定 | PASS | PASS | PASS（checksum） | NOT VERIFIED |
| DB Schema（含 constraints、policies、grants） | PASS（`db-dump.mjs`） | BLOCKED | NOT VERIFIED | NOT VERIFIED |
| DB 資料（所有業務表） | PASS（`db-dump.mjs`） | BLOCKED | NOT VERIFIED | NOT VERIFIED |
| R2 物件清單、keys、大小、etag | PASS（`r2-inventory.mjs`） | BLOCKED | NOT VERIFIED | — |
| R2 物件內容（照片、影片、縮圖） | PASS（`r2-download.mjs`，容量 guard 與 MD5 驗證） | BLOCKED | NOT VERIFIED | NOT VERIFIED |
| Supabase Storage（封面） | PASS（`storage-backup.mjs`） | BLOCKED | NOT VERIFIED | NOT VERIFIED |
| 加密（gpg AES256 與金鑰復原流程） | PASS | NOT VERIFIED（passphrase 尚未建立） | — | — |
| Manifest、checksum、筆數比對 | PASS（`manifest.mjs`、`verify.mjs`，以合成資料測試） | — | — | — |
| 隔離環境還原演練 | PASS（`restore-drill.mjs`） | BLOCKED（沒有 Docker 或本機 Postgres） | — | NOT VERIFIED |

| 容量與安全項目 | 結果 | 說明 |
|---|---|---|
| 本機磁碟（WSL） | PASS | WSL 顯示可用 733 GB，**但實際上限是 Windows D:** |
| Windows host 實際容量 | PASS | vhdx 位於 `D:\WSL\Ubuntu-24.04`；D: 剩餘 79.1 GB；停止門檻 50 GB |
| 預估備份容量 | PARTIAL | 依歷史紀錄估計 1–2 GB；需要 H2 的實際數字 |
| 費用評估 | PASS | R2 egress 免費、Class B 遠低於額度、DB 很小 |
| 安全存放位置 | PASS | `/home/frank/trip-record-backups`（700 權限，不在 Git、不同步雲端） |
| 備份腳本**不讀取** `.env.local` | PASS | 只接受明確指定的 `--env-file`；已用 grep 審查 |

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
