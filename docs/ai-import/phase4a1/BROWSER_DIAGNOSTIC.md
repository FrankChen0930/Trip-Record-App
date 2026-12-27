# 瀏覽器效能量測診斷修正

本次從 `f815ab9` 繼續，分支為 `wt/p4a1-sql`；`0264935..13d9d30` 的差異只有文件。此 worktree 已包含對話預覽預設選 0 筆的 UI。未改 SQL、套件、環境或 App，未連線 p／B／C、3000，未啟動 Docker。協調者提供的 original 桌機 CSV 在 5／15 筆大量出現 ASSERTION，原先 Playwright 的「5 passed」不能代表有效量測。

## 辨識 action

`features/import/ImportPage.tsx` 在載入時呼叫 `historyMock(tripId, token)`，預覽則呼叫 `previewMock(tripId, reply, false, token, draft)`。同一段量測時間可以看到兩個 Next-Action POST；不能斷言所有 POST 合計只有一個。

現在只比對 POST、Next-Action header、當前 `/trip/<id>/import` 路徑，以及 request JSON 陣列的公開參數前綴：

- 預覽／確認前預覽：`[tripId, 原樣貼入的 reply, false]`。
- 內建十筆範例：讀取 textarea 的實際文字，再比對相同前綴。
- 確認：`[tripId, [candidate-1, candidate-2, candidate-3]]`。

目前版本 Next 的 `encodeReply` 對這些純字串、陣列、布林及普通物件使用 JSON 陣列。helper 比對解析後的值，排除 history，不記錄 body、token 或 action id。只允許一個符合參數的 request 和 response；找不到、找到多個或未來改成其他編碼，會記 ASSERTION，不能猜最快／最慢的 POST。HTTP 耗時仍是該 request 的 `timing().responseEnd`，等待串流結束；使用者耗時仍是點預覽到清單可勾選。資料斷言與選取操作在計時結束後驗證，不混入成功耗時。

每筆失敗 CSV 都新增 `error_message`，先保留斷言訊息，再附可見錯誤的完整文字（含 hidden 技術資料），沿用 `sanitizedMessage` 清除 JWT、token／password／secret 值及 PostgreSQL URI 密碼，再壓成單行、最多 300 字元。失敗耗時保持空白；沒有符合 response 的失敗也會保留一筆 HTTP 失敗列。原始 request 和認證資料不輸出。

寫入 fixture 先驗預設勾選為 0，明確勾選前三筆，再驗恰好 3 筆；不使用 force。選取／確認視窗斷言也在 `confirm_preview` 的驗證階段記錄錯誤訊息。原有資料不變、新增三筆與重載收據斷言保留。

## 結果判定與縮小輪次

- `PERF_SIZES` 預設 `5,15,50,200`，可指定其不重複子集，例如 `5` 或 `5,15`。
- `PERF_RUNS` 是每尺寸的總輪次，預設 `6`（run=0 首輪，run=1..5 暖機），接受 1–6；`1` 只跑首輪。內建範例也套用這個輪次。
- summary 記錄 sizes、runs、invalid_small_assertions，避免把診斷小樣本當成完整矩陣。
- 協調者的 DB baseline 顯示 5／15 筆讀取成功，因此所有 label（含 original、restored）的這兩個尺寸如有任何 ASSERTION 列，afterAll 都失敗。optimized／reapplied 仍要求所有列成功。original／restored 的大尺寸 SQL timeout 保留失敗列並可繼續收集，不算成功耗時。

## 協調者執行

只用現有獨立 p 層及 test-only fixture；先確認正在服務 3200 的 App 是本次修正版。執行前將前輪 `browser-<label>-<device>.csv`、summary 與截圖另存，因檔名沿用，會覆寫。不要重建 seed。一次只跑一個裝置，其他瀏覽器工作共用同一把鎖。

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
```

快速診斷（兩案：5 筆一輪預覽＋確認、內建範例一輪）：

```bash
flock /tmp/trip-e2e.lock env LOCAL_LAYER=p LOCAL_SUITE=p-perf LOCAL_APP_URL=http://127.0.0.1:3200 PERF_LABEL=original LOCAL_PERF_DEVICE=desktop-chromium PERF_SIZES=5 PERF_RUNS=1 npx playwright test --config=playwright.local.config.ts
```

完整量測（五案，四尺寸各首輪＋五次暖機，另含內建範例）：

```bash
flock /tmp/trip-e2e.lock env LOCAL_LAYER=p LOCAL_SUITE=p-perf LOCAL_APP_URL=http://127.0.0.1:3200 PERF_LABEL=original LOCAL_PERF_DEVICE=desktop-chromium PERF_SIZES=5,15,50,200 PERF_RUNS=6 npx playwright test --config=playwright.local.config.ts
```

精確 suite 是 **LOCAL_SUITE=p-perf**。桌機完成後單獨改 `LOCAL_PERF_DEVICE=mobile-pixel` 執行。後續依實際 SQL 狀態逐版改 `PERF_LABEL=optimized/restored/reapplied`，不可只改 label 冒充其他版本。輸出在 `test-results/p4a1/`。此 worker 未跑真本機瀏覽器，實際 POST 編碼、耗時、SQL timeout 後續收集與資料不變結果仍待協調者驗證；離線 doubles 不代表真 Supabase 通過。

## 本次離線驗證

程式提交：`4f783bb fix(perf): match preview actions and reject invalid small samples`。

- `npm run typecheck`：exit 0，0 型別錯誤（原 `tsconfig.check.json` 的 App 範圍，不含 local 測試）。
- `npx eslint tests/local/p-perf.spec.ts tests/local/perf-measurement.ts scripts/import/browser-perf.test.ts`：exit 0，0 errors／0 warnings。
- `node --experimental-strip-types --test --test-isolation=none scripts/import/browser-perf.test.ts`：exit 0，12 passed／0 failed／0 skipped。包括兩個 POST 的前後順序、正確匹配的 HTTP 耗時、缺失／重複匹配、錯誤訊息與 JWT 清除、診斷設定與小尺寸失敗判定。
- `npm run test:scripts`：受限沙箱首次為 182 passed／18 failed／0 skipped，包含 spawnSync EPERM 等子行程限制；經自動核准放寬沙箱後同命令 exit 0，200 passed／0 failed／0 skipped。沒有修改失敗測試或降低斷言。
- 上方快速診斷命令加 `--list`（共用鎖使用 `flock -w 45`）：exit 0，列出 2 案。完整命令加 `--list`：exit 0，列出 5 案。只有離線列案，沒有啟動瀏覽器或對 3200 發送請求。
- `git diff --check`：exit 0。

本次未跑 build、App 單元全套、mock browser 或真 PostgreSQL suite；只修改測試 harness 與文件，已執行要求的三項檢查。真 p 的快速診斷及完整桌機／手機量測，均由協調者依前述 **LOCAL_SUITE=p-perf** 命令執行。

## 後續修正：click_to_visible 的取樣解析度

協調者回報 click_to_visible 聚集約 920／1930／4950 ms。本次讀取 `p-perf.spec.ts` 與 `perf-measurement.ts` 確認：舊版先記 Node `performance.now()`，執行 click、`expect(...).toBeVisible()`／count／enabled 等重試斷言，全部完成才讀結束時間。因此舊值包括點擊前的 actionability 等待、斷言輪詢及跨程序往返，**不是畫面剛可操作的時間戳**。群聚與此機制相容，但不能由群聚反推真實後端耗時或校正舊 CSV。

本機安裝 Playwright 1.66.1：`node_modules/playwright-core/lib/coreBundle.js` 的 locator expect 使用 `retryWithProgressAndBackoff`，間隔 20／50／100／100／500 ms，之後重用 500 ms（另有 timeout 調整及每次檢查耗時）。`expect.poll` 預設為 100／250／500／1000 ms，之後重用 1000 ms。舊 UI 量測主路徑使用 locator expect，DB 的 expect.poll 若在驗證階段執行則不納入成功耗時。這些都不是固定 1 ms 解析度；穩定階段的 locator 重試本身可增加約 0–500 ms，負載、排程及多個連續斷言可再增加延遲，不能承諾誤差上限。

未來 `LOCAL_SUITE=p-perf` 的預覽、確認前預覽、確認和內建範例都在 action 前安裝頁面計時器：

- document capture listener 收到對應按鈕的真實 click 時，用頁面 `performance.now()` 記起點。
- 每個 requestAnimationFrame 檢查畫面就緒。預覽需標題可見、正確項目數及可勾選 checkbox 有顯示範圍；收據需可見、標題正確及顯示新增 3 筆。
- 在第一個符合條件的 frame 儲存結束時間。後面的 Playwright assertions、waitForFunction（polling: raf）、RPC 回應完成與 DB 驗證仍執行，但不再改寫此時間。沒有取得頁面時間戳就失敗，不用舊輪詢值替代。
- 每次量測結束移除 listener、取消尚未完成的 RAF。原 action request 比對、完整斷言、失敗列與 HTTP 串流結束時間均保留。

新 UI 計時解析度是 **一個 animation frame**，60 Hz 前景頁面通常約 16.7 ms；繁忙或背景分頁會降低解析度。visibility 與 Playwright 類似，檢查 layout／visibility，不表示該卡一定在 viewport 內。這仍是瀏覽器體感量測，不能宣稱精確 CPU 渲染時間。`server_action_http` 仍使用 request.timing().responseEnd，未更動，協調者可沿用它報告 HTTP 精確數字。舊 CSV 仍保留舊定義，不回填、不重算。

本輪**沒有重跑任何效能量測**。新增兩個離線測試驗證頁面時間戳原值寫入、HTTP 計時保留、沒有時間戳時不能偽造成功。真瀏覽器的 RAF 條件仍待未來授權量測驗證；不要求協調者為此重跑目前已完成矩陣。
