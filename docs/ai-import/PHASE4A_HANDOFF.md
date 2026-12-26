# Phase 4A 工作者 H 交接

分支 wt/phase-4a-b，基準 8fcc9e7。僅處理既有匯入頁、純轉接器與驗證；沒有修改 G 的日期／首頁檔案。沒有套 SQL、改 package／env／DB 結構、啟動 Docker、讀取憑證、存取 3000、推送或合併。Git 提交更新的共用 .git metadata 僅屬此 worktree 的索引與分支。

體驗：既有「更多 → AI 匯入」保留兩次點擊。從「從 AI 對話加入」讀／複製提示詞，貼回覆或載入十筆合成範例，送進原預覽、選取、確認、收據、歷史與撤銷。只在確認時新增所選候選。「看這批候選」連到原 /trip/[id]/plan，由既有卡片投票及人工排入。操作說明與契約缺口見 PHASE4A_TRY_AI.md。

純轉接器位於 lib/import/ai-candidates.ts，browser-safe 格式／提示詞位於 ai-format.ts。Server action 先建立現有 workspace／驗證使用者，轉換簡版再走原 validateImport／ImportService。完整 JSON 原路徑保留，target 不符拒絕；已提交相同 ID 的不同內容在預覽前先拒絕，底層套用檢查仍保留。沒有修改 lib/import/service.ts、supabase.ts 或任何 RPC。

草稿的 request_id 由 App 管理，client_ref 依版本內順序固定，每個簡版候選獨立、depends_on 為空。重試／雙擊不改 ID，編輯建立新版本並清預覽。換使用者／旅程用 key 卸載所有舊畫面狀態；token refresh 保持同一使用者狀態。重整不自動重送，使用歷史查收據。匯入確認視窗保留 Escape／焦點回復，並在本頁加入瀏覽器返回關閉；沒有修改全域 Modal。

# 驗收對照

| Phase 4A 案例 | 自動覆蓋 | 真 C 層由協調者驗證 |
| --- | --- | --- |
| A01 | 十筆固定樣本；韓文／繁中、0／未知費用、KRW、重複、來源分歧；裸 JSON／單 fence；預覽無 domain writes | ai-candidates 第 1 案：SQL 僅核對隔離 fixture 的候選、投票、行程數 |
| A02 | 只選三筆；原依賴未選拒絕且不補選 | 第 1 案恰好 3 筆；第 3 案依賴拒絕 |
| A03 | 同草稿重試、雙擊、兩頁並行、遺失回覆後歷史、同 ID 改內容拒絕、版本變動 | 第 2 案兩個 browser contexts 確認、歷史、內容衝突、版本與撤權；實際失聯注入只在 mock 執行 |
| A04 | 新入口只能產生候選及來源，沒有 vote／itinerary 操作 | 第 3 案旅伴投票、私人內容隔離；人從 UI 排入 Day 2 13:45 |
| A05 | 原撤銷、重複撤銷；原收據與歷史 | 第 3 案未動一筆刪除、旅伴編輯＋私人備註一筆保留、已排入一筆保留；再撤銷／重載 |
| A06 | 未知／外來欄位、超限、多區塊、跨 target、換帳號／旅程；服務模型驗證 actor／授權 | 第 1 案 anon／非成員、授權旅伴收據隔離、跨 target、錯誤保留；第 2 案預覽後撤權 |
| A07 | 原 ai-import.spec.ts 全部斷言未變；新增選檔、裸 JSON、手機錯誤保留、歷史與收據 | 第 1 案基本回歸；另跑 import、korea（K01–K03）、feature-c01 |
| A08 | 畫面提示詞與程式產物一致；固定樣本與代理首次回覆分開，首次回覆不修正即可預覽 | 沒有呼叫外部模型或 ChatGPT／MCP；不可提升為真服務驗證 |

來源日期與來源原話放在來源 description，App 取得日另存 obtained_on；AI 不得提供取得日或查證日期。新入口一律待查、platform=ai、visibility=trip。多段來源原話保留並在預覽頂部提示核對；現有欄位衝突模型不會裁定自然語言的互斥說法。幣別與候選池、批次篩選、mock 工作區和候選池分離等限制，見 TRY_AI。

# 重跑

型別：`npm run typecheck`。單元：`npm test`。腳本：`npm run test:scripts`。對 git diff 所列 TS／TSX／MJS 執行 `npx eslint <changed files>`。

新案例也登錄到既有 ai-import-mobile 旗標分組；一般旗標關閉的 base projects 會依原矩陣規則排除。Mock 使用 `playwright.ai.config.ts`，只開既有 import 旗標合成伺服器；桌面 1440、兩手機 390，另檢查 360／430 × 三主題。每次只跑一個 project：

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=desktop-chromium npx playwright test --config=playwright.ai.config.ts --project=desktop-chromium
# 分別再用 mobile-pixel、mobile-iphone；不要同時執行。
flock --close /tmp/trip-e2e.lock node scripts/dev/with-isolated-env.mjs -- npm run build
```

本機 sandbox PID 命名空間可能讓隔離器把先前 SIGKILL 留下的 PID 誤認為仍在使用；本輪使用主機程序視圖，且在共享鎖內確認沒有本 worktree 測試伺服器後，才清除自身單一 /tmp 工作區鎖。實際包裝腳本保存在 test-results/phase4a/RUN_MOCK.sh；不修改隔離器或其他 worktree。

真庫套件新增 `LOCAL_SUITE=ai-candidates`，註冊於 playwright.local.config.ts，離線列出 3 案。fixture 僅由 makeFixture 建立，另用 f.actor 建非成員；保留本輪隔離旅程，便於檢視。頁面走原 Supabase repository；部分 API 斷言以 ImportService＋test-only RPC transport 執行同一批既有 RPC，避開 Playwright 的 .mjs 載入限制。**此工作者未執行真庫。**

協調者在自己的受測 C 層 App 設好 URL，逐一執行以下 suite；不要使用 alpha、試用旅程或 reset／seed：

```bash
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=ai-candidates LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
# 同一形式依序：LOCAL_SUITE=import、korea、feature-c01。
node --experimental-strip-types scripts/local/verify-import.mjs --layer c
node --experimental-strip-types scripts/local/verify-api.mjs --layer c
node --experimental-strip-types scripts/local/verify-concurrency.mjs --layer c
```

上列腳本亦請以同一共享鎖依序執行。新套件的 browser contexts 會同時操作同一個 browser，這是 A03 驗收，不是多個 Playwright browser run。沒有改 writer／RPC／持久化語意，未跑 test:db 或真 PG 全 DB 套件；不得沿用前輪 DB 數字。

最終命令結果、受測提交與 A01–A08 狀態在 test-results/phase4a/RESULT.md。該目錄另含 PROMPT.txt、SAMPLE.json、AGENT_FIRST_REPLY.json、MCP_PLAN.md、各 project 結果與 PNG；先複製交接證據再清測試產物。MCP 方案的可追蹤副本在 PHASE4A_MCP_PLAN.md，僅計畫，沒有啟用連線。
