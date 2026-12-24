# PHASE_0_AI_HANDOFF — 給 ChatGPT（產品規劃與架構設計）的交接

> **閱讀說明：** 這份文件可以獨立閱讀。它是 2026-12-24 首次稽核（`TRIP_RECORD_AI_HANDOFF.md`）的續篇，只寫 Phase 0 的結果與新發現。
> 標記用語：**已驗證** = 實際執行過並有證據；**推導** = 依程式碼推論；**未驗證** = 還沒確認。

## 1. Phase 0 一句話總結

**Git 復原基準、隔離的開發與測試基礎、備份工具、測試基準與專案治理文件都已完成。** 但**正式資料（DB、照片）的實際備份，以及雲端後台盤點，被權限與安全規則擋下，需要使用者動手**。因此正式 schema 仍是推導版本。

## 2. 已確認的正式系統狀態

| 項目 | 狀態 | 依據 |
|---|---|---|
| 正式版本 | `c3c6686`（2026-11-30 Google 登入），已驗證 | GitHub Deployments API：Production success |
| 正式站 | 在線（HTTP 200，Vercel，香港 edge），已驗證 | HEAD 請求 |
| 部署方式 | Vercel Git integration，push 到 main 就自動部署 Production，已驗證 | Deployments 紀錄 |
| 程式碼 repo | **GitHub Public**，已驗證；歷史中沒有洩漏的金鑰 | GitHub API；全歷史掃描 |
| API 來源檢查 | 沒有 Origin 的請求回 403，已驗證 | HTTP 檢查 |
| Supabase、R2、Google 後台狀態 | **未驗證**（需要使用者登入或核准） | — |
| RLS 狀態 | 仍以「未啟用」為準，**未驗證**（依 2026-11-30 文件） | — |

## 3. 相較前次 Audit 的新發現

1. **GitHub repo 是 Public。** 表結構、RLS 未啟用的事實與 API 都公開可見。是否改成 Private 需要決定。
2. **WSL 的實際磁碟上限在 Windows D:**（剩餘 79 GB），不是 WSL 顯示的 733 GB。之後所有大量檔案操作都以 D: 剩餘 50 GB 為停止門檻。
3. **找到讓 Next.js 不載入正式 `.env.local` 的方法：** process env 只要預先定義 key（即使是空字串），Next.js 就不會用 `.env.local` 覆寫。依此建立了隔離 wrapper，E2E 也從不含 `.env` 的暫存 snapshot 執行。
4. **新發現的 UI 缺陷 KI-N1：** 手機寬度下首頁的側欄與主題入口被隱藏（嚴重度 P2）。
5. **瀏覽器測試誠實記錄了 4 類既有缺陷**（13 個預期失敗）：
   - 跨朋友圈直接用 URL 或 API 存取沒有限制（P0-1）
   - 手機照片操作列被底部導航遮住（P2-4）
   - 個人 memo 分頁缺失（P2-5）
   - 手機首頁主題入口被隱藏（KI-N1）
6. **依賴：** production 依賴的漏洞數量不變（9 個，含 Next.js critical、`xlsx` high 且無修補）。Phase 0 新增的開發依賴沒有帶入漏洞。
7. 環境中**沒有 Docker 與 PostgreSQL client**，sudo 需要密碼。本機 Supabase 與 `pg_dump` 備份都要使用者安裝。

## 4. 實際資料庫 Schema 與原先推測的差異

- **尚無法比對。** 讀取正式 schema 的唯讀盤點（PostgREST schema、筆數、綁定統計）被安全機制擋下，等待使用者核准。
- 目前的 `supabase/migrations/20261224000000_baseline_inferred.sql` 是**推導**的 schema，涵蓋 13 張表，檔頭列出 11 項假設。主要未知：
  - `trip_members.trip_id` 是否存在（推導版**沒有**加入；舊的 memo 查詢依賴它）
  - `trip_memos.title`、`trip_expenses.is_transfer` 的實際型別與預設值
  - 票券狀態表的 UNIQUE `(itinerary_id, member_name)` 是否真的存在
  - 原始 7 張表的 FK 與 cascade 行為、index、grants、trigger
- 取得 `pg_dump` 之後，要用真實 schema 取代推導版。在那之前，**所有 Phase 1+ 的 migration 設計都必須標注「依推導 schema」**。

## 5. 權限狀態

- 依文件，RLS 未啟用，瀏覽器以 anon key 直接 CRUD 所有表（未重新驗證）。
- Phase 0 **沒有**修改任何權限，也沒有執行舊的 `p2b_enable_rls.sql`。該檔已移到 `supabase/legacy-migrations/`，README 寫明「不得照原樣執行」，原因是登入者可以改角色與群組、漏掉 `wish_places`、會清除所有 policy。
- Mock E2E 中的跨朋友圈隔離測試：**UI 篩選通過，直接存取未受限制**（預期失敗）。這是 Phase 1 的核心工作。

## 6. 備份及復原能力

| 對象 | 工具 | 已執行 | 完整性 | 還原 |
|---|---|---|---|---|
| Git 程式碼與歷史 | ✔ | ✔ | ✔ | ✔（clone 驗證） |
| DB schema 與資料 | ✔ | ✘（缺 DB URL 與 pg_dump） | ✘ | ✘ |
| R2 照片與影片 | ✔ | ✘（需要憑證核准） | ✘ | ✘ |
| Supabase Storage 封面 | ✔ | ✘ | ✘ | ✘ |

- **備份位置：** `/home/frank/trip-record-backups`（權限 700、不在 Git、不同步雲端）。
- **加密：** gpg AES256，passphrase 由使用者存在密碼管理器。
- **容量規則：** 每次下載前檢查，D: 剩餘低於 50 GB 就中止。
- **Supabase 免費方案通常沒有自動備份**（待使用者在 Dashboard 確認）。因此在 Phase 1 任何 DB 變更之前，**必須先完成手動備份**。

## 7. 隔離環境狀態

| 環境 | 現況 |
|---|---|
| Development | `npm run dev:isolated`：Supabase 指向本機 `127.0.0.1:54321`，所有外部憑證清空。需要本機 Supabase（Docker）才有資料 |
| Test（離線） | PGlite（WASM 版 Postgres）載入推導 schema 與合成 seed，8 個 DB 測試，**今天就能用** |
| Test（瀏覽器） | Playwright mock backend，攔截 Supabase REST、提供合成資料，阻擋所有外部請求 |
| Test（本機 Supabase） | 規格已寫好（9 個），沒有 Docker 時自動跳過 |
| Production | Vercel、Supabase Cloud、R2、Google，不受 Phase 0 影響 |

- **Test DB guard：** 只允許 loopback，正式 `*.supabase.co` 一律拒絕；設定缺失時停止，不 fallback。
- **合成測試資料：** 2 個朋友圈、跨群組成員、admin、已綁與未綁身分、台灣過去旅程、韓國 2027-01 旅程、景點、餐廳、住宿、行程、記帳（含自訂分攤與還款）、備選池、收藏、筆記、日記、模擬照片索引。**沒有使用任何正式資料。**
- **刻意沒有提前實作** currency、航班、時區等 Phase 2 欄位，已記錄在 `docs/dev/SEED_DATA.md`。

## 8. 功能測試基準

| 套件 | 結果 |
|---|---|
| Typecheck | 通過 |
| Unit（純函式） | 73/73 |
| DB（PGlite） | 8/8 |
| Scripts（guard、備份 helper） | 17/17 |
| Lint | 失敗（既有 71 errors，產品程式 33；新檔案 0） |
| Build | 隔離 placeholder 下通過（**不代表功能可用**） |
| Browser mock smoke | 66 案例：49 通過、13 預期失敗（既有缺陷）、4 跳過；桌面加 2 種**模擬**手機 |
| 實體手機、WebKit、真實服務 | 未驗證 |

這些測試就是之後每個 Phase 的 **regression 基準**。預期失敗的項目修好之後，應改為一般斷言。

## 9. MCP 技術可行性結論

- **可行：** 在現有 Next.js app 加一個 **stateless** 的 Remote MCP endpoint（`app/api/mcp/route.ts`，使用 `mcp-handler` v2 與 MCP TypeScript SDK v2），部署在現有 Vercel。
  - Node runtime；Hobby 方案開 Fluid 時上限 300 秒。
  - 不需要 Redis、常駐主機或 LLM API 費用（推理由 ChatGPT 負責）。
- **授權是主要難點：**
  - Supabase Auth 已提供 **OAuth 2.1 Server**（含 PKCE、可選 DCR、可撤銷），但**沒有 custom scopes**。
  - MCP 需要的 resource/audience binding 在官方 repo 仍有開放中的 issue 與修補 PR，需要實測。
  - 不行的話，備案是 WorkOS 或 Stytch（有免費額度）。
  - **ChatGPT 不支援貼 static API key**，必須走 OAuth。
- **帳號資格：** 官方文件明確支援自訂 MCP 的是 Business/Enterprise/Edu；**個人 Plus/Pro 尚未確認**，需要使用者實際查看。
- **建議順序：** 先做「APP 與 MCP 共用的 JSON Import Service」。內容包括 zod 驗證、預覽、去重、`import_batches`/`import_items` 暫存待審、Postgres function 交易提交、idempotency key。先讓使用者在 APP 內上傳 JSON 並審核，再接 MCP，而且第一版 MCP 只建立「待審核」批次。
- **前提：** 外部開放 MCP 之前，必須先完成 RLS 或資料庫權限，否則 anon key 仍然可以繞過 MCP 的旅程限制。
- 完整研究與官方連結：`docs/research/MCP_FEASIBILITY_2026-12-24.md`。

## 10. Phase 1 建議處理順序（供討論，需要使用者與 ChatGPT 確認）

0. **前置（使用者）：** 完成正式資料備份（DB、R2、Storage）並驗證；取得真實 schema dump；安裝 Docker 建立本機 Supabase。
1. 用真實 dump 取代推導 baseline，比對差異。
2. 重新設計 RLS 與權限模型：朋友圈與旅程隔離、admin、成員綁定唯一性；`wish_places` 的歸屬；server client 帶 session。在本機 Supabase 開發，並用 E2E 驗證跨圈拒絕。
3. 7 支 API route 加入 session 驗證；presign 檢查旅程權限與檔案大小。
4. 登入閘門與成員綁定流程（確認所有朋友都已綁定 `user_id`）。
5. 安全依賴升級（Next.js patch、`xlsx` 替代方案）與 lint 錯誤修正。
6. 小型高價值修正：P2-4 照片操作列、KI-N1 手機主題入口、P2-5 memo 名單、`usePlanData` 吞錯誤。
7. 誤刪保護與備份排程的設計（soft delete 可放 Phase 2，與資料模型一起處理）。
8. 正式套用 RLS 的 rollout 計畫：備份 → 本機驗證 → 使用者核准 → 套用 → 驗證 → 回滾方案。

## 11. 必須由使用者決定的事項

1. 是否核准 Agent 執行唯讀雲端盤點，或由使用者自己執行。
2. GitHub repo 要不要改成 Private。
3. Docker 安裝方式（Docker Desktop，或 WSL 內的 docker-ce）。
4. 是否建立正式 DB 的唯讀備份角色（會小幅變更正式環境的角色）。
5. Phase 1 是否以「先完成實際備份」為硬性前提（建議是）。
6. RLS 權限模型的業務規則：
   - 沒有群組的旅程誰能看？
   - admin 能不能跨圈？
   - 朋友能不能自己建旅程？
   - 收藏（`wish_places`）屬於個人、朋友圈，還是全站？
7. 照片要維持公開網址，還是改成需要授權。
8. MCP 授權路線：先實測 Supabase OAuth，或直接用 WorkOS/Stytch。
9. ChatGPT 帳號資格查看結果（決定 Phase 4 走 MCP，還是先做 JSON 檔匯入）。
10. AGENTS.md、CLAUDE.md 等 AI 工具檔要不要納入版本控制。
11. 開發分支要不要 push 到 GitHub（目前只在本機，另有 bundle 備份）。

## 12. 參考位置

- **專案：** `/home/frank/projects/travel-record-project/my-trip-app`（分支 `feat/korea-upgrade-phase-0`）
- **文件索引：** `docs/README.md`；Roadmap：`docs/roadmap/ROADMAP.md`；Known Issues：`docs/KNOWN_ISSUES.md`
- **Phase 0 報告：** `docs/phases/phase-0/`
- **首次稽核：** `/home/frank/projects/travel-record-project/audit-2026-12-24/`
