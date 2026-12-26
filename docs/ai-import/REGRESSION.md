# Phase 4A 收據文案回歸（工作者 K）

起始版本：`166dc67`；程式與測試提交：`c0383c3`。

確認三筆後，六筆可選但未勾選的候選顯示「未勾選，未匯入」，分組標題為「未勾選 6 筆（未匯入，可重新預覽再加入）」。收據總結改為「未匯入」，按鈕改為「重新預覽未匯入項目」。預覽仍保留「確認後才會匯入」。衝突、重複略過、拒絕與相依阻擋不歸入未勾選。

mock、真本機及歷史「查看收據」共用 `ImportPage`。分組只讀既有收據內的分類和原因，不依賴尚存的勾選狀態；既有收據也適用。沒有修改服務、資料契約、SQL、套件或環境。

## 本輪驗證

完整執行紀錄保存在 git-ignored `test-results/phase4a/worker-k/`，截圖與既有整合回歸文件在 `test-results/phase4a/`。以下只記錄本輪結果，不移用先前完整矩陣。

| 命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0；0 型別錯誤 |
| `npx eslint features/import/ImportPage.tsx features/import/receipt.ts features/import/receipt.test.ts tests/e2e/ai-candidates.spec.ts tests/e2e/phase4a-final.ts tests/local/ai-candidates.spec.ts` | exit 0；0 errors／0 warnings |
| `npm test` | exit 0；787 passed／0 failed／0 skipped |
| `npm run test:scripts` | exit 0；169 passed／0 failed／0 skipped |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=desktop-chromium` | exit 0；10 passed／0 failed／0 skipped |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=mobile-pixel` | exit 0；10 passed／0 failed／0 skipped |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=mobile-iphone` | exit 0；10 passed／0 failed／0 skipped |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.phase4a.config.ts --project=phase4a-final` | exit 0；12 passed／0 failed／0 skipped |
| `flock --close /tmp/trip-e2e.lock node scripts/dev/with-isolated-env.mjs -- npm run build` | exit 0；17/17 靜態頁 |

瀏覽器命令一律先設：

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
```

Pixel 首次啟動因 `Isolated workspace is already in use` 失敗，0 案執行。持共享鎖於主機 PID 視圖確認本工作樹的鎖記錄均為已結束程序後，以主機視圖執行，既有隔離器自行回收殘留鎖；Pixel／iPhone 各 10/10 通過。

首次截圖 runner 在 7 案通過後收到 SIGTERM（exit 143；原因不明）；整組不計通過。隨後啟動失敗 0 案，因該次中止留下自己的 43399 mock server。持共享鎖核對 PID、命令與 cwd 後，只向該殘留 wrapper 發送 SIGTERM 正常停止，再完整重跑 12/12 通過。未修改隔離器、未清除其他工作樹或協調者程序。

本輪 mock 合計 42 passed／0 failed／0 skipped；上述中止與啟動失敗分開記錄，不重複累加已完成部分。

## 截圖

`test-results/phase4a/final/receipt-{360,390,430,1440}-{sky,postcard,aurora}.png` 共 12 張已重拍。沿用完整 final suite，同時更新其他既有畫面。每組確認六筆未勾選文案、分組標題、歷史「查看收據」、重新預覽按鈕與水平溢出，12 份 `errors-*.json` 均為空。另人工抽看 360 sky、390 sky、430 postcard、1440 aurora。

新增 mock 回歸也實際按下「重新預覽未匯入項目」，斷言六筆仍勾選、三筆已匯入及一筆重複禁選；重新載入歷史收據後仍有六筆正確原因。

## 協調者真本機重驗

本工作者未啟動 Docker、未操作 3000／3100、未執行 B／C 層測試、未讀取 dotenv 或憑證。真本機 `ai-candidates` 第一案已補：套用後六筆文案、重新預覽六筆勾選及三筆已匯入禁選、重載歷史收據和三主題文案。

請協調者於最終版本、以隔離合成 fixture 及自己的測試服務 URL 執行（沿用上述 library env）：

```bash
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=ai-candidates LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=import LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
```

`LOCAL_SUITE=ai-candidates` 包含三案；`import` 保留既有完整 JSON 路徑驗收。未驗證真 Supabase 的執行結果、實體手機及系統鍵盤；mock 不代表真資料持久化證據。
