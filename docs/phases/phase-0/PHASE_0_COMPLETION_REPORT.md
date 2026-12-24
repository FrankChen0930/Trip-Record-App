# PHASE_0_COMPLETION_REPORT

- **日期：** 2026-12-24
- **專案：** `<repository-root>`
- **分支：** `feat/korea-upgrade-phase-0`（本機，**沒有** push、merge、deploy）
- **基準：** `baseline/pre-korea-upgrade-20261224` → `c3c6686`（= 正式版）
- **整體狀態：** **PARTIAL**
  - 已授權且可獨立完成的工作都已完成。
  - 正式資料備份、雲端後台盤點、本機 Supabase 因權限、工具、安全規則而 BLOCKED，處理方式見 `HUMAN_ACTION_REQUIRED.md`。

---

## 1. 執行摘要

| 子階段 | 結果 | 一句話 |
|---|---|---|
| 0.1 Git Baseline | **PASS** | tag、開發分支、`--all` bundle 都已建立，並實際還原驗證 tree 一致 |
| 0.2 雲端盤點 | **PARTIAL** | 確認正式版 = `c3c6686`、Vercel 自動部署、repo 為 Public；Supabase、R2、Google、Vercel 後台 BLOCKED |
| 0.3 備份與復原 | **PARTIAL** | Git 已驗還原；owner DB／R2／Storage 備份與完整性 PASS、R2 sample restore PASS；DB drill 未跑（2026-12-25，詳見末節） |
| 0.4 環境隔離 | **PARTIAL** | env 範本、驗證、fail-closed guard、隔離 wrapper、推導 baseline、合成 seed、PGlite 都可用；本機 Supabase 缺 Docker |
| 0.5 測試基準 | **PARTIAL** | unit 73/73、DB 8/8、scripts 17/17、mock E2E 66（49/13 預期失敗/4 跳過）；lint 與 audit 的既有問題記為 FAIL |
| 0.6 治理文件 | **PASS** | 20 份新文件、3 份更新，含 Roadmap、ADR、Known Issues、Handoff、Decision Log |
| MCP 可行性 | **PASS（文件調查）** | 可在現有 Next.js 與 Vercel 上建 stateless MCP；授權與 ChatGPT 帳號資格待確認 |

**Agent 分工：**
- **Claude Code：** 協調、Git baseline、雲端唯讀檢查、審查與驗證、最終報告。
- **Codex CLI worker：** R1（MCP 研究，唯讀加即時網路搜尋）、W1（環境、DB、備份工具）、W2（Playwright）、W3（文件），依序單一寫入。
- **Ruflo：** `trip-record` namespace 的 memory（稽核計畫、稽核結果、Phase 0 狀態）。

## 2. Git Baseline

| 項目 | 值 |
|---|---|
| Repository root | `<repository-root>` |
| Remote | `origin` → GitHub repository（**Public**，default branch `main`） |
| 本機 main / 遠端 main | 都是 `c3c6686f8fe8971703277bc567eaa1376993b18d`（`git ls-remote` 確認，沒有 fetch） |
| 正式版本 | `c3c6686`：GitHub Deployment 8148870286，Production，success，2026-11-29T17:41:55Z（UTC） |
| 最後穩定版本 | `c3c6686` |
| Baseline tag | `baseline/pre-korea-upgrade-20261224`（annotated，tag object `d04e860`，只在本機） |
| 開發分支 | `feat/korea-upgrade-phase-0`；4 個 commit：`4388188`、`63453d5`、`cbbdcb7`、`f5b1a44`，以及最後的報告 commit |
| Git bundle | `~/trip-record-backups/git/`（510 KB，含全部 refs） |
| 驗證 | `git bundle verify` OK；clone 還原後 `c3c6686` 的 tree 與原 repo **完全一致**；SHA-256 manifest 在 `~/trip-record-backups/manifests/` |
| 其他備份 | `uncommitted-gitignore-20261224.patch`；`untracked-tooling-20261224.tar.gz`（AI 工具與設定，掃描後沒有秘密） |
| 歷史秘密掃描 | 全部 commit 沒有 JWT 或 API key；`.env` 檔從未被 commit |

**還原方式：**
- **只要程式碼：** `git clone <bundle> restored && cd restored && git checkout baseline/pre-korea-upgrade-20261224`
- **回到改版前：** `git switch main`（main 沒有被修改）

### 3. 未被 Git 保存、但復原時很重要的項目

| 項目 | 目前保護方式 | 待辦 |
|---|---|---|
| `.env.local`（正式憑證） | 無（Agent 不得讀取） | H1：存到密碼管理器 |
| Supabase DB 資料與 Auth 使用者 | 未知（Free 方案通常沒有自動備份） | H3、H5 |
| R2 照片與影片（約 0.8 GB+，依歷史紀錄） | 只在 R2 | H5 |
| Supabase Storage 封面 | 只在 Supabase | H5 |
| Vercel、Supabase、Cloudflare、Google 後台設定 | 只在各平台 | H3、H7–H9 記錄 |
| Ruflo memory（`.swarm/`、`.claude-flow/data`） | 本機 | 可接受（可重建） |
| 未追蹤的 AI 工具檔 | 已打包成 tarball | H11 決定要不要 commit |

## 4. 正式環境調查結果

| 平台 | 已確認 | BLOCKED / NOT VERIFIED |
|---|---|---|
| GitHub | Public repo；Deployments 由 Vercel 建立；歷史沒有秘密 | — |
| Vercel | 正式站 200（edge hkg1，cache HIT 約 24.8 天）；Production = `c3c6686`；Git integration 啟用；API 沒有 Origin 時回 403 | 方案、Node 版本、env 名稱、domains、Fluid、Deployment Protection、用量（H7） |
| Supabase | — | 是否暫停、region、方案、schema、constraints、RLS、policies、grants、extensions、Auth providers、綁定統計、Storage、備份與 PITR（H2、H3） |
| Cloudflare R2 | — | bucket、物件數與容量、CORS、public access、custom domain、lifecycle、用量（H2、H8） |
| Google Cloud | — | APIs、key 限制、billing、quota、OAuth consent（H9） |

**被擋下的事項：** 我寫了一支唯讀盤點腳本（`scripts/ops/cloud-inventory.mjs`），它會在程式內載入 `.env.local`，只輸出統計。Agent 執行時被 auto mode 安全機制以「讀取正式憑證」為由拒絕，我**沒有用其他方式繞過**。

**環境工具現況：**
- 已登入：`gh`。
- 沒有：docker、supabase CLI 登入、vercel、wrangler、gcloud、psql/pg_dump。
- sudo 需要密碼。

## 5. 備份執行情況

| 對象 | 工具已完成 | 已執行 | 完整性已確認 | 還原已驗證 |
|---|---|---|---|---|
| Git | ✔ | ✔ | ✔ | ✔ |
| 未追蹤工具檔 | ✔ | ✔ | ✔ | — |
| DB schema | ✔ `scripts/backup/db-dump.mjs` | ✘ BLOCKED | ✘ | ✘ |
| DB 資料 | ✔ `db-dump.mjs` | ✘ BLOCKED | ✘ | ✘ |
| R2 清單 | ✔ `r2-inventory.mjs` | ✘ BLOCKED | ✘ | — |
| R2 物件 | ✔ `r2-download.mjs`（容量 guard、MD5、續傳） | ✘ BLOCKED | ✘ | ✘ |
| Storage 封面 | ✔ `storage-backup.mjs` | ✘ BLOCKED | ✘ | ✘ |
| 加密 | ✔ `encrypt.mjs`/`decrypt.mjs`（gpg AES256） | ✘（passphrase 尚未建立） | — | — |
| Manifest / verify | ✔（以合成資料測試，17 個 script 測試中包含） | — | — | — |
| 還原演練 | ✔ `restore-drill.mjs`（只能還原到本機） | ✘（缺 Docker 或本機 PG） | — | ✘ |

**阻擋原因：**
- 沒有 DB 連線字串或 service role key 的專用備份憑證檔。
- 沒有 `pg_dump`。
- Agent 讀取 `.env.local` 被安全機制拒絕。

**容量規劃：**
- **WSL vhdx 位於 Windows D:**（`D:\WSL\Ubuntu-24.04`，270.9 GB），D: 剩餘 **79.1 GB**。WSL 內部顯示的 733 GB **不是**實際上限。
- 預估完整備份 1–2 GB。停止門檻：D: 剩餘 < 50 GB。

**費用：** R2 egress 免費、GET 次數遠低於免費額度；DB 很小。

**存放位置：** `~/trip-record-backups/<category>/`（700 權限，不在 Git，不同步雲端）。

## 6. 隔離環境建置情況

| 項目 | 狀態 | 檔案 |
|---|---|---|
| 環境範本 | ✔ | `.env.example`、`.env.development.example`、`.env.test.example` |
| 環境驗證 | ✔ 4 個測試 | `lib/env/index.ts` |
| Test DB Guard | ✔ fail-closed；正式型 URL 實測被拒 | `scripts/guard/test-database.mjs` |
| 隔離執行 wrapper | ✔ 已確認 Next.js 不會載入 `.env.local` 的值 | `scripts/dev/with-isolated-env.mjs`，`npm run dev:isolated` |
| E2E 伺服器 | ✔ 從不含 `.env` 的暫存 snapshot 執行；server 端外部 fetch 被阻擋；舊 snapshot 自動清理 | `scripts/dev/start-e2e-server.mjs` |
| Supabase 本機 scaffold | ✔（CLI 3.8，`config.jsonc`） | `supabase/` |
| Legacy migrations | ✔ 搬到 `supabase/legacy-migrations/`（byte-identical，README 註明 p2b 不得執行） | — |
| Baseline schema | ✔ **推導，未驗證** | `supabase/migrations/20261224000000_baseline_inferred.sql` |
| 合成 seed | ✔ | `supabase/seed.sql`、`docs/dev/SEED_DATA.md` |
| 離線 DB 測試 | ✔ 8/8 | `tests/db/`（PGlite） |
| Setup 與 reset 腳本 | ✔（沒有 Docker 時明確停止） | `scripts/setup/*`、`scripts/db/*` |
| 本機 Supabase stack | ✘ BLOCKED（沒有 Docker） | H6 |
| Playwright 瀏覽器 | ✔ 函式庫放在使用者目錄，沒有用 sudo | `~/.local/share/trip-record-pwlibs` |

## 7. 測試結果

| 套件 | 改版前（`c3c6686`） | Phase 0 後 | 判定 |
|---|---|---|---|
| Typecheck | PASS | PASS | PASS |
| Unit | 69/69 | **73/73** | PASS |
| DB（PGlite） | — | **8/8** | PASS |
| Scripts | — | **17/17** | PASS |
| Lint | 170（71 errors；產品程式 33） | 170（不變；新檔案 0） | FAIL（既有問題） |
| Build | 無 env 時失敗；placeholder 時 PASS | 隔離 placeholder 時 PASS | PASS（**只證明能編譯**） |
| npm audit（prod） | 9（1 critical） | 9（不變） | FAIL（既有問題） |
| npm audit（全部） | — | 25（2 critical：next、cross-spawn，都來自既有依賴鏈） | 記錄 |
| Browser smoke（**MOCK BACKEND**） | — | 66：**49 通過 / 13 預期失敗 / 4 跳過 / 0 非預期失敗** | PASS（mock） |
| 本機 Supabase 整合 | — | 9 個自動跳過 | BLOCKED |
| 實體手機 | — | — | NOT VERIFIED |

**預期失敗（既有缺陷，誠實保留、沒有降低標準）：**
- P0-1 跨朋友圈直接用 URL 或 API 存取未受限制（×6）
- P2-4 手機照片操作列被 BottomTabs 遮住（×2）
- P2-5 個人 memo 分頁缺失（×3）
- **KI-N1（新發現）** 手機首頁的側欄與主題入口被隱藏（×2）

**原始輸出：** `~/trip-record-backups/phase0-checks/`（lint、audit、build log）。

## 8. 新增及修改的檔案（`baseline..HEAD`：92 個檔案，+4146/−34）

- **修改（5）：** `.gitignore`（含原本未提交的保護規則）、`package.json`、`package-lock.json`、`README.md`、`STATUS.md`（頂端加一行指引）
- **搬移（8）：** `supabase/migrations/p*.sql` → `supabase/legacy-migrations/`
- **新增（79），主要分組：**
  - **環境：** `.env*.example`、`lib/env/`
  - **工具：** `scripts/guard/`、`scripts/dev/`、`scripts/db/`、`scripts/setup/`、`scripts/backup/`（13 支）、`scripts/ops/cloud-inventory.mjs`
  - **Supabase：** `supabase/config.jsonc`、`README.md`、`seed.sql`、`local-storage.sql`、`migrations/20261224000000_baseline_inferred.sql`
  - **測試：** `tests/db/`、`tests/e2e/`、`tests/e2e-local/`、`playwright.config.ts`
  - **文件：** `docs/README.md`、`PROJECT_OVERVIEW.md`、`KNOWN_ISSUES.md`、`architecture/`、`dev/`、`database/`、`ops/`、`testing/`、`roadmap/`、`adr/`（5 份 ADR）、`phases/`、`handoff/`、`decisions/`、`research/`、`phases/phase-0/`（本次 4 份報告）
- **未追蹤的使用者檔案：** `AGENTS.md` 由 W3 在原檔加了一段「Docs map & phase workflow」，所有既有規則都保留，仍是未追蹤狀態。
- **沒有修改任何產品程式**（`app/`、`components/`、`features/`、`lib/`（新增的 `lib/env/` 除外）、`stores/`）。

## 9. 磁碟空間與資源使用

| 項目 | 增加量 |
|---|---|
| `node_modules`（pglite、playwright、supabase CLI） | 約 +150 MB（669 MB → 822 MB） |
| Playwright Chromium headless shell | 約 +132 MB（`~/.cache/ms-playwright`） |
| 瀏覽器函式庫（使用者目錄） | 7 MB |
| 備份目錄 `~/trip-record-backups/<category>/` | 1.4 MB |
| E2E 暫存 snapshot | 0（曾累積 820 MB，已清除並修正為自動清理） |
| Windows D: 剩餘空間 | 79.1 GB → **79.1 GB**（沒有可見變化） |

**結論：** 沒有異常磁碟消耗。所有大量操作（下載、備份）都有容量檢查與停止門檻。

## 10. 安全與正式環境確認

- **沒有修改正式環境：** 沒有改 schema、資料、權限、OAuth、R2、Vercel 或 Google 設定；沒有執行 p2b；沒有 push、merge、deploy；沒有購買任何服務。
- **對正式環境只有這些唯讀請求：** 首頁 HEAD、一次沒有 Origin 的 API POST（回 403，沒有觸及資料）、GitHub API 查詢。
- **沒有洩漏秘密：**
  - 每次 commit 前都掃描 staged diff。
  - 報告與文件做過 email、JWT、API key 樣式掃描。
  - 測試全部使用合成資料（`example.test`）。
- **既有風險：** `STATUS.md` 舊內容含真實成員暱稱，而且早已在公開 repo 的歷史中。這次沒有改寫（見 H11）。

## 11. 尚未解決的問題

1. 正式資料的實際備份（DB、R2、Storage）與還原演練：H2、H4、H5、H6。
2. 正式 schema 尚未取得，baseline 仍是推導版：H2、H4、H5。
3. 本機 Supabase（Docker）：H6。
4. 雲端後台設定盤點：H3、H7–H9。
5. 既有品質問題：lint 33 errors、依賴漏洞（next critical、xlsx）→ Phase 1 backlog（`docs/roadmap/ROADMAP.md`、`docs/KNOWN_ISSUES.md`）。
6. ChatGPT 帳號是否支援自訂 MCP：H10。

## 12. 風險及後續建議

| 風險 | 建議 |
|---|---|
| 在沒有實際備份的情況下進入 Phase 1 的 DB 或權限變更 | **把 H5 設為 Phase 1 的硬性前提** |
| 用推導 schema 設計 RLS，與正式環境不符 | 先取得 `pg_dump`，用 schema diff 校正 |
| Supabase Free 閒置暫停（距離上次部署近一個月） | 盡快完成 H3 確認狀態 |
| Public repo 暴露架構與舊文件中的成員暱稱 | H11 決定是否改成 Private |
| 依賴有 critical 公告 | 列入 Phase 1，先評估影響範圍，再做 patch 升級 |
| 韓國旅程時程（剩約 3 週） | Phase 1 聚焦在安全、備份與少量 P2 修正；大型功能依 Roadmap 排程 |

**是否具備進入 Phase 1 的條件：** **有條件具備。** 完成 H5（備份）與 H3 或 H4（真實 schema）之前，Phase 1 只能做不碰正式環境的工作；詳見 `PHASE_0_ACCEPTANCE.md`。

## 2026-12-25 addendum — Phase 0 work-line A

本節取代上方 2026-12-24 關於 DB 尚未備份、缺 client 與舊工具流程的歷史描述。分支 `wt/phase0-backup`；本輪無 commit、無 `.env.local` 讀取、無正式／雲端連線、無修改既有備份。

| 階段 | 更新狀態 | 證據與範圍 |
|---|---|---|
| 0.2 | PARTIAL | owner 確認 Supabase Healthy、Free、Singapore、PG 17.6；13 tables，RLS 全 disabled，anon/authenticated broad grants；**Data API disabled 且必須保持**；Dashboard No backups；2 bound / 3 unbound members。其餘平台設定仍待 owner |
| 0.3 DB public | 備份 executed + integrity verified；restore NOT VERIFIED | owner 於 **2026-12-24** 成功建立 `public.dump.gpg` + `SHA256SUMS`，驗證 decrypt→pg_restore 串流、13 表與六項筆數。現有成功與兩個 failed/partial 目錄均保留原樣 |
| 0.3 R2 / Storage | 工具 ready（synthetic）；executed / integrity / restore 均未驗證 | 私有 config、inventory / download / capacity / resume / checksums、分塊 tty GPG、dump COPY 對帳；未接正式服務 |
| 0.4 | PARTIAL | 本機 psql / pg_dump / pg_restore **17.12**，GnuPG **2.4.4**；PGDG source `/etc/apt/sources.list.d/pgdg.sources` 已確認。無 Docker、無 PG17 server binaries；原生 unix-socket drill 仍待 owner 安裝與執行 |

六項 owner baseline：trips **6**、trip_members **5**、groups **3**、trip_itinerary **118**、trip_expenses **100**、trip_photos **543**。照片列數不是物件數；R2 原檔、縮圖、影片、外部連結與重複引用分開計數，Storage cover 取自 trips.cover_url。推導 migration 仍是 INFERRED，不把私有 dump 或 schema 資料加入 repo。

主要實作在 `scripts/backup/`：`backup.env.example`、`lib.sh`、`db-public-backup.sh`、`capacity-plan.mjs`、R2 / Storage 工具、`media-archive.sh/.mjs`、`reconcile.sh/.mjs`、`dump-inspect.mjs`、`restore-drill.sh`、`drill-report.mjs` 與合成測試。舊 DB URL / passphrase-file live entrypoints 已停用。所有 production-touching 指令僅供 owner 執行。

已測：GPG random-file roundtrip；合成媒體 tty→tar→GPG→checksum→decrypt-list smoke（容量命令 mock）；合成 download / resume / retry / hash、COPY / key mapping / reconcile、config 權限、capacity、report/error sanitizer，以及真實 PGlite SQL catalog / FK anti-join 執行。**PG17 cluster restore 未端到端測試**；缺 initdb/postgres/pg_ctl，無 sudo。未安裝 `@electric-sql/pglite-socket` 或其他依賴，也未執行 npm install；shared node_modules symlink 保持。

Owner 下一步：依 [MEDIA_BACKUP_RUNBOOK](../../ops/MEDIA_BACKUP_RUNBOOK.md) 完成 R2 / covers，再依 [RESTORE_DRILL_RUNBOOK](../../ops/RESTORE_DRILL_RUNBOOK.md) 安裝 server 並執行 drill，接著決定 Auth/users export 範圍。Checksum 通過只代表完整性，不代表 Auth、Storage、媒體播放或整體服務還原。

本輪 work-line A 最終檢查（2026-12-25，本機合成資料）：

| Check | Result |
|---|---|
| `npm run test:scripts` | **36/36 PASS**，含 PGlite aggregate catalog / FK SQL |
| `npm test` | **426/426 PASS** |
| `npx tsc --noEmit -p tsconfig.check.json` | **PASS，0 diagnostics** |
| `npx eslint scripts` | **PASS，0 errors / warnings** |
| `bash -n`（repo 所有 `.sh`） | **7 files PASS** |
| `shellcheck` | **NOT RUN：未安裝** |
| `db-public-backup.sh gpg-selftest` | **PASS，65,536 random bytes roundtrip** |
| 合成媒體 encrypt + separate verify | **exit 0 / 0**，3 次 tty prompts；capacity mocked，非實際磁碟或雲端驗證 |
| 缺 server 的 drill guard | **exit 2**，PGDG confirmed，列出精確 owner install / stop 指令 |
| `git diff --check` / 私有 endpoint-user 掃描 | **PASS / 0 matches** |

## 2026-12-25 addendum — Docker drill preparation, no runtime acceptance

H6 environment installation is owner-verified: WSL2 Ubuntu 24.04.4 with systemd,
native Docker Engine CE 29.10.2 + Compose 5.8.1, sudo-only Docker, no Docker Desktop.
The owner remains outside docker group; no global Docker configuration or access
change was performed. Hardware: 6 CPU / 11 GiB RAM. D: about 77 GiB free, with a
50 GiB reserve measured only through `df -Pk /mnt/d`.

Prepared Docker restore tooling: official PG17 (exact 17.6 tag first), isolated
Compose project, tmpfs DB data, faithful and compatibility restores, aggregate-only
verification/sanitized JSON+Markdown reporting, and offline tests. Follow
[RESTORE_DRILL_RUNBOOK.md](../../ops/RESTORE_DRILL_RUNBOOK.md).
**Synthetic Docker drill NOT YET RUN; real backup restore NOT YET RUN.**
No worker Docker/sudo execution or real backup decryption occurred. Recovery and
application acceptance remain pending owner evidence; APP_USABILITY = NOT VERIFIED.

Phase 0.4 full local Supabase still needs a later owner Docker-access decision:
normal-user `supabase start` cannot use sudo-only Docker. Options: docker group
(root-equivalent), rootless Docker, or retain sudo-only Docker and this project
Compose drill path only. These options are recorded, not applied.

Offline verification for this addendum: five new drill tests pass (including PGlite
aggregate SQL and sanitizer/static hardening checks); ESLint, bash/JS syntax and
repository TypeScript check pass. Full scripts suite: 44/47 pass, with three existing
backup/dev child-stdout failures, also reproduced with only those two pre-existing
test files (16/19 pass). No existing backup/dev file was changed to bypass them.
Docker/PG17 runtime acceptance remains pending owner execution.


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


本次 worker 本機檢查（2026-12-25）：scripts **61/61、exit 0**（沙箱 subprocess EPERM 後，經自動核准於沙箱外離線重跑）；unit runner **42/42、exit 0**；typecheck **exit 0**；scripts ESLint **exit 0、0 diagnostics**；backup shell syntax 逐檔 **5/5、exit 0**；diff whitespace **exit 0**。舊版純合成 v1 archive fixture 已驗證並完整本機還原；這些結果不升級 owner 尚未執行的 DB drill 或 production API 驗收。沒有 commit、雲端連線或既有備份變動。

## 2026-12-25 addendum — owner-confirmed DB backup / restore PASS

本節取代上方較早的 DB drill pending／NOT VERIFIED 紀錄；證據來自 owner 回報，worker 未讀取真實備份或報告、未連線服務。

- **0.3 DB 備份與還原 PASS（public-schema、隔離演練範圍）**：owner 於 2026-12-24 建立新的加密 public-schema dump（批次 timestamp `20261224T183837Z`），作為 PRIMARY baseline；較早 dump 的密語無法確認，因此建立新副本。舊成功、failed／partial dumps 全部保留，沒有刪除。分類位置僅記 `~/trip-record-backups/database/`。
- Synthetic **PASS（exit 0）**；新 dump real drill **PASS**，image `postgres:17.6`、`server_version_num=170006`，faithful／compatibility 兩模式各 **0 restore errors**。Faithful：`data_restore=pass`、`schema_objects=pass`、`permissions_acl=pass`（ACL restored）；compatibility（`--no-owner --no-acl`）：data／schema pass，permissions `not_verified`。兩模式 `external_dependencies=not_verified`、`app_usability=not_verified`。Teardown **PASS**，無殘留 containers。
- 已還原 13 public tables；13 PK、14 FK 全 validated、0 orphan rows；唯一外部 FK 為 `trip_members.user_id → auth.users`。3 unique、2 check constraints；17 indexes、0 invalid；0 sequences（UUID PK）、0 triggers、0 public functions。Extensions：pgcrypto、plpgsql、uuid-ossp；extension reference inventory 不完整，外部依賴仍未驗證。
- 13 表 RLS 全 disabled；anon、authenticated、service_role 各自對每表持有全部 8 種 table privileges。這是 dump 還原事實，不是安全上線狀態。Data API 維持 disabled、Storage lockdown 保留，待 owner release gates。
- R2 inventory 為 2026-12-24T17:18Z，新 DB dump 為 2026-12-24T18:38Z，約 **80 分鐘 snapshot skew**。Reconcile 必須記錄此時間差，小幅差異須依快照時間解讀，不能直接推定物件遺失。

DB PASS 不涵蓋 Auth users／identities、完整 Supabase services、外部依賴或應用可用性。Phase 0 整體仍 **PARTIAL**：Auth export scope、Storage service restore、完整 local Supabase integration、正式／實機功能驗收、其餘雲端盤點與治理項目依原清單追蹤；完整本機媒體還原屬可選。R2 sample restore 已 PASS。真實欄位 catalog 與 inferred baseline 的校正仍待完成。

### 2026-12-25 worker — catalog enhancement verification

新增選用的 `--schema-catalog`（預設關閉），涵蓋 ordered columns／type／NOT NULL／安全 defaults、sanitized constraint／index definitions、column privilege counts；另有離線 PGlite inferred-baseline comparator，支援 drill JSON 或 CSV／TSV。合成案例包含欄位新增／缺失、型別／nullable 差異、排序，以及 email／URL／UUID／長 literals 遮蔽；未讀真實備份或資料列。

本次檢查：`npm run test:scripts` **69/69、exit 0**（沙箱內四項既有 subprocess 空輸出；取得自動核准後於沙箱外離線重跑通過）；`npm test` **exit 0，runner 45/45 test files**；`npm run test:db` **41/41、exit 0**；`npm run typecheck` **exit 0**；`npx eslint scripts` **exit 0、零診斷**。以上為 worker 合成測試，與 owner 的 real Docker drill 證據分開；未連網、未部署、未 commit。
