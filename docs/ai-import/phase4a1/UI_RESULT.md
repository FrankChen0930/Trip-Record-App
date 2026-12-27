# Phase 4A.1 B｜預覽選取與 ChatGPT 相容性

受測程式與測試提交：`e1a9a63`（Reset AI conversation preview selection and verify ChatGPT replies）；後續提交只交付本報告。

基準：`13d9d30`，分支 `wt/p4a1-ui`，工作樹 `my-trip-app-wt-fin`。已完整讀取 owner spec、前輪交接及 a08。`0264935..13d9d30` 僅文件改動。沒有找到適用的 AGENTS.md。

## 行為

- 「從 AI 對話加入」每次新預覽從 0 筆開始，顯示「已選 0／N」「全選可匯入（N）」「全部取消」；N 只計可確認項。0 筆停用確認，重複及拒絕不可勾。
- 改文字、重建預覽（包含同內容、同請求）、收據重新預覽均重設選取。帳號／旅程切換沿用工作區 key 清除。相同帳號 token 更新、展開／收合、篩選與重新渲染不重設。
- 等待預覽時改文字會捨棄過期回覆。確認時收到資料版本過期會清除舊預覽與勾選，保留文字供重預覽。
- 沿用既有固定選取列；mock 於 360、390、430、1440 寬驗證起始與清單中段／末端的選取數仍在畫面內，無橫向溢出。確認視窗 Escape／返回關閉及焦點返回斷言保留。
- 10 筆 SAMPLES 含 1 筆重複；明確勾前三筆的收據為 3 匯入、6 未選、1 重複。整個候選池連結改名「查看候選池」，URL 未變。
- 選檔與進階 JSON 仍預設勾選可確認項，保留原有驗證、預覽、收據、重送、歷史與撤銷測試。

## ChatGPT 補測與來源紀錄

附件逐位元複製為 `tests/fixtures/ai/chatgpt-a08.json`，未重寫。這是 owner 提供的 ChatGPT 回覆相容性測試，不是盲測、MCP 或外部模型呼叫。

裸 JSON 與單一 json 程式碼區塊均經 `adaptCandidateReply → validateImport → ImportService.preview`（單元）及真實貼上入口（mock 瀏覽器）：11 候選，來源全部 unconfirmed／待查；只有漢江公園有明確 KRW 0，景福宮與廣藏市場無費用。東大門設計廣場兩個說法保留，整份只有一個原始 URL `https://example.com/seoul-notes`。單元監聽 fetch，瀏覽器攔截原始來源網址，均未抓取網頁。

| 回覆 | 輸入明示來源 | 系統補上的對話出處 | 轉換後來源紀錄 |
| --- | ---: | ---: | ---: |
| 本輪 ChatGPT 附件 | 2 | 10 | 12 |
| 上輪 a08/reply1.txt（Codex CLI） | 2 | 10 | 12 |

11 候選中，東大門設計廣場有 2 條來源，其餘 10 個沒有 sources；轉接器各補 1 條「AI 對話回覆」作出處。12 是紀錄數，不是 12 個獨立來源或查證。UI 使用「來源紀錄」，預覽與收據均說明系統補紀錄不代表獨立查證。沒有新增來源可信度欄位或改 schema；沿用現有 title／status，沒有把系統出處升級為 verified。

## 驗證

以下均在本工作樹執行；原始 log 保存於 git-ignored `test-results/p4a1/logs/`。單元／腳本含記憶體測試，不代表真 Supabase。

| 命令 | 結果 | log |
| --- | --- | --- |
| `npm run typecheck` | exit 0，0 型別錯誤 | p4a1-typecheck-final.log |
| `npx eslint features/import/ImportPage.tsx features/import/selection.ts features/import/selection.test.ts lib/import/ai-candidates.test.ts tests/e2e/ai-candidates.spec.ts tests/e2e/phase4a-final.ts tests/local/ai-candidates.spec.ts` | exit 0，0 errors／0 warnings | p4a1-eslint.log |
| `npm test` | 796 passed／0 failed／0 skipped | p4a1-unit.log |
| `npm run test:scripts` | 169 passed／0 failed／0 skipped | p4a1-scripts.log |
| `npx playwright test --config=playwright.ai.config.ts --project=desktop-chromium` | 18 passed／0 failed／0 skipped | p4a1-e2e-desktop-final.log |
| `npx playwright test --config=playwright.ai.config.ts --project=mobile-pixel` | 18 passed／0 failed／0 skipped | p4a1-e2e-mobile.log |
| `npx playwright test --config=playwright.phase4a.config.ts --project=phase4a-final` | 12 passed／0 failed／0 skipped | p4a1-e2e-themes.log |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | exit 0，17／17 靜態頁 | p4a1-build.log |
| `git diff --check` | exit 0 | — |
| `cmp tests/fixtures/ai/chatgpt-a08.json /tmp/claude-1000/s/158105110457/scratchpad/p4a1/chatgpt-a08.json` | exit 0，逐位元相同 | — |

另以 Node assert.deepEqual 比對 App 的 aiSample 與前輪 `SAMPLES.json`，1 PASS／0 FAIL（10 筆相同）。ChatGPT fixture SHA-256：`02b00f31190d8e0fe068927687e9ea1f514ed1c2f036b673d5085bc2e696cf3c`。

所有 Playwright 命令均先設定下列 library env，再以 `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=<同 project> ...` 包裝，一次只有一個 project。ai config 只啟動單一合成匯入服務，phase4a config 使用單一全功能合成服務，動態埠且不是 3000。

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
```

桌機最初版本 16／16 通過；新增兩個邊界案後，重跑啟動曾被過期隔離工作區鎖拒絕（0 案執行），確認 PID／子程序均不存在後，在共享鎖內以既有 `removeIdleWorkspace(process.cwd(), "e2e-import")` 清理自己的測試快照，再跑最終 18／18。手機組也先清理同一個已停止快照。沒有刪鎖略過活躍程序，鎖問題未以修改斷言或時限處理。選取斷言依本輪 0 筆預設更新，寫入前改為明確勾選，其他原有斷言保留。

截圖為 mock 合成資料，位於 git-ignored `test-results/p4a1/`：`preview-{390,1440}-{0,3}-{desktop-chromium,mobile-pixel}.png`、`receipt-{390,1440}-{desktop-chromium,mobile-pixel}.png`。

## 協調者真本機補驗

本工作者未啟動／停止 Docker、未連接 B／C、未存取 3000、未讀取環境或密碼檔。未修改 SQL、supabase/、scripts/local/、lib/import/supabase.ts、套件或環境。只變更自己的工作樹，未 push／合併／操作其他分支或工作樹。

請協調者在獨立可丟棄的合成 C 層，使用 makeFixture 建立的 test-only 帳號，依序執行 `LOCAL_SUITE=ai-candidates`（本輪已改為明確勾選及重新預覽 0 選取）與 `LOCAL_SUITE=import`（既有 JSON 回歸）。不要使用 alpha 或原試用旅程。

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=ai-candidates LOCAL_APP_URL="$COORDINATOR_C_APP_URL" LOCAL_MARKER="$COORDINATOR_MARKER" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=import LOCAL_APP_URL="$COORDINATOR_C_APP_URL" LOCAL_MARKER="$COORDINATOR_MARKER" npx playwright test --config=playwright.local.config.ts
```

真 Supabase 持久化、RLS／RPC、效能、實體手機及實際 ChatGPT 服務均未在本工作者驗證。既有多幣別與來源日期契約限制未擴充；本輪沒有需要新增 DB 欄位才能表達的需求。SQL 效能工作與升級日常庫決策由協調者及另一工作樹處理。
