# Phase 4A 整合回歸（工作者 R）

最終 SHA：`331ed0934a7926a2d56733c6b9c1077ea785783d`，分支 `wt/phase-4a`。起始 SHA：`241bb1bb038311edfa2a4c91dd35dbfe4d3542a0`。

只在指定工作樹執行；沒有 push、merge、rebase、Docker、DB／SQL／migration／package／env 修改，沒有讀取 dotenv 或本機憑證，沒有操作 3000／3100、B／C 層與 owner 試用 checkout。所有瀏覽器及最終建置都以 `/tmp/trip-e2e.lock` 逐次串行執行，未同時執行不同 project。

## 提交

- `c97e633` — test(phase4a): capture final responsive import and day selection flows
- `331ed09` — fix(home): keep trip day badges on the declared trip clock

兩筆提交均含要求的 Co-Authored-By 尾行。

## 起始指定 SHA 的檢查

在修改前的 241bb1b 實跑：

| 命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0；0 型別錯誤 |
| `git diff --name-only -z 8fcc9e7 HEAD \| xargs -0 npx eslint` | exit 0；0 errors、10 warnings（2 個既有 img 建議，8 個非程式檔案忽略提示） |
| `npm test` | exit 0；784 passed／0 failed／0 skipped |
| `npm run test:scripts` | exit 0；169 passed／0 failed／0 skipped |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | exit 0；17/17 靜態頁 |

最初桌面矩陣 83 passed／2 skipped／0 failed；Pixel 在修正發現後中止，沒有把未完成的組算成通過。最初截圖組 12/12 通過，但人工抽查發現未被舊斷言涵蓋的日期徽章差異。以上結果不加進最終 SHA 的總數。

## 失敗與修正

1. 固定時間 `2026-12-26T16:00:00Z`、裝置 `America/Los_Angeles`、台北旅程：今天卡及旅程頁為 Day 2，首頁旅行中徽章卻是 Day 1。根因為 `HomePage` 把裝置當地日曆日傳給 `getTripStatus`。改傳共享時間點，各旅程使用既有 `fixedItineraryZone` 的宣告時區／安全 fallback；每分鐘更新。原日期字串 API 保留。新增台北午夜、首爾、無效時區 fallback 的單元斷言，以及四寬三主題的首頁 Day 2 徽章斷言。原始截圖在 `pre-fix/`。
2. 日期修正的首次 lint 曾因 render 中直接呼叫 `Date.now()` 出現 1 個 purity error。改用 state initializer 與可清理的 minute interval，重跑 lint 0 errors；沒有 suppress、刪除或放寬斷言。
3. 受影響截圖的第一次重跑在啟動伺服器前失敗（0 案執行）：`Isolated workspace is already in use`。原因為 sandbox PID namespace 使殘留 PID 被誤判。持共享鎖、以主機 `/proc` 核對本工作樹 snapshot 無活躍程序後，只清理 `trip-record-isolated-7a91bcc307c1bade-*.lock`；後續從主機 PID 視圖執行隔離命令。沒有變更隔離器，也沒有清除其他工作樹或協調者程序。
4. 修正後受影響集合：`node --experimental-strip-types --test features/home/tripStats.test.ts` 5/5；截圖 suite 12/12；完整單元 785/785；腳本 169/169。提交後完整矩陣結果另列如下。

## 額外重跑紀錄（不加進最終總數）

下列為修正前／修正中的額外驗證，保留各自歸屬；原始完整命令與結果在 `regression-logs/`。

| 命令／範圍 | 結果／log |
| --- | --- |
| `npx eslint tests/e2e/phase4a-final.ts playwright.phase4a.config.ts` | exit 0；0 errors／0 warnings（新增截圖 suite） |
| `npm run typecheck`（新增截圖 suite） | exit 0；`typecheck-screens.log` |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.phase4a.config.ts --project=phase4a-final`（修正前） | 12 passed／0 failed／0 skipped；`final-screens.log` |
| c97e633：`npm run typecheck`、`git diff --name-only -z 8fcc9e7 HEAD \| xargs -0 npx eslint`、`npm test`、`npm run test:scripts` | exit 0；型別 0、lint 0 errors／10 warnings、784 passed、169 passed；`*-final.log` |
| 中止的舊編排 | Pixel 執行中止；待執行的額外建置編排中止；exit 143 不算產品失敗也不算通過；`runner.log`／`extra-runner.log` |
| `node --experimental-strip-types --test features/home/tripStats.test.ts` | 5 passed／0 failed／0 skipped；`badge-unit.log` |
| `npm run typecheck`（日期修正中） | exit 0；`typecheck-badge.log` |
| `npx eslint app/page.tsx features/home/tripStats.ts features/home/tripStats.test.ts features/home/components/types.ts tests/e2e/phase4a-final.ts` | 首次 1 purity error／2 warnings，改為 state clock 後 exit 0、0 errors／2 warnings；`eslint-badge.log` 保存最後結果 |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.phase4a.config.ts --project=phase4a-final`（日期修正中） | 首次啟動失敗、0 案執行；主機 PID 視圖重跑 12 passed／0 failed／0 skipped；`screens-badge.log`／`screens-badge-retry.log` |
| `npm test`、`npm run test:scripts`（日期修正中） | 785 passed／169 passed，均 0 failed／0 skipped；`unit-badge.log`／`scripts-badge.log` |

最終 phase1-management suite 會改寫 8 張 tracked `docs/screenshots/phase1-mgmt-*.png`；測後已精準還原這些自動產物，未提交文件截圖變動。指定的本輪 PNG 均保留於 `test-results/phase4a/final/`。

## 最終 SHA 的非瀏覽器檢查

| 命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0；0 型別錯誤 |
| `git diff --name-only -z 8fcc9e7 HEAD \| xargs -0 npx eslint` | exit 0；0 errors、10 warnings（2 img、8 忽略提示） |
| `npm test` | exit 0；785 passed／0 failed／0 skipped |
| `npm run test:scripts` | exit 0；169 passed／0 failed／0 skipped |

詳細 log：`regression-logs/*-331ed09.log`。單元與腳本的 Node module-type 提示未藉修改 package 消除。

## 最終建置與完整 mock 矩陣

以下每條命令均先設定：

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
```

每列各自啟動／關閉隔離 snapshot；一次一個 project。`regression-logs/final-run/` 保存每組獨立 log／JSON；`run-final-matrix.py` 保存完整編排。

| 命令 | exit | 通過 | 失敗 | 略過 |
| --- | ---: | ---: | ---: | ---: |
| `flock --close /tmp/trip-e2e.lock node scripts/dev/with-isolated-env.mjs -- npm run build` | 0 | — | — | — |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=desktop-chromium npx playwright test --project=desktop-chromium` | 0 | 83 | 0 | 2 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=mobile-pixel npx playwright test --project=mobile-pixel` | 0 | 84 | 0 | 1 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=mobile-iphone npx playwright test --project=mobile-iphone` | 0 | 84 | 0 | 1 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=demo-smoke npx playwright test --project=demo-smoke` | 0 | 1 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=travel-desktop npx playwright test --project=travel-desktop` | 0 | 5 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=phase1-management npx playwright test --project=phase1-management` | 0 | 24 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=currency-mobile npx playwright test --project=currency-mobile` | 0 | 1 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=travel-mobile npx playwright test --project=travel-mobile` | 0 | 5 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=ai-import-mobile npx playwright test --project=ai-import-mobile` | 0 | 10 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=phase4-features npx playwright test --project=phase4-features` | 0 | 7 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=home-finish npx playwright test --project=home-finish` | 0 | 30 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.home.config.ts --project=desktop-chromium` | 0 | 30 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.home.config.ts --project=mobile-pixel` | 0 | 30 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.home.config.ts --project=mobile-iphone` | 0 | 30 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.finish.config.ts --project=integrated-production` | 0 | 30 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=desktop-chromium` | 0 | 10 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=mobile-pixel` | 0 | 10 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=mobile-iphone` | 0 | 10 | 0 | 0 |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.phase4a.config.ts --project=phase4a-final` | 0 | 12 | 0 | 0 |

已完成 20/20 條命令（1 建置＋19 個瀏覽器組），瀏覽器合計 496 passed／0 failed／4 skipped。全部 exit 0、0 flaky；同一案例在不同 config／裝置重跑分別計數，非不重複案例數。

四個既有略過：desktop 的手機主題入口、desktop 的手機相簿流程；Pixel／iPhone 各一個滑鼠拖曳案例。兩款手機的主題入口以正常成功斷言通過，未使用預期失敗。

## 截圖與範圍

`final/`：360／390／430／1440 × sky／postcard／aurora × App 首頁、旅程首頁 Day 2、AI 對話入口、預覽、收據、候選池，共 72 張 PNG。每組檢查六畫面水平溢出、console error、page error，另檢查同一旅程首頁摘要／Day 2 日期列／標題／行程相符；錯誤紀錄為 `final/errors-*.json`。截圖依照最終完整矩陣的 screens-final 組更新。

Mock 匯入 workspace 與 mock 規劃候選表彼此獨立；收據與連結測試不可當成真 DB 候選持久化／旅伴可見性證據。A08 使用既有代理首次回覆樣本，本輪未呼叫模型、ChatGPT 或遠端 MCP。首頁徽章依宣告旅程時區；目的地覆寫、Day 0、票券時區另由既有 today／日期列 suite 驗證，徽章沒有新增讀取目的地／票券資料。

## 協調者需於同一最終 SHA 跑的真本機命令

本工作者沒有執行真 Supabase、PGlite 或真 PostgreSQL，不能沿用前輪數字。請由協調者使用自己的隔離合成 fixture 與測試 App URL（不要 alpha 或試用旅程），保留同一 library env 與共享鎖，逐組執行：

```bash
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=ai-candidates LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
# 相同命令逐一替換 LOCAL_SUITE：import、korea、feature-c01、feature-b06
flock --close /tmp/trip-e2e.lock node --experimental-strip-types scripts/local/verify-import.mjs --layer c
flock --close /tmp/trip-e2e.lock node --experimental-strip-types scripts/local/verify-api.mjs --layer c
flock --close /tmp/trip-e2e.lock node --experimental-strip-types scripts/local/verify-concurrency.mjs --layer c
```

`ai-candidates` 為 3 案，涵蓋 A01–A07 的真授權／並行／選三筆／旅伴投票／私人資料／人工排入 Day 2／安全撤銷。`korea` 涵蓋 K01–K03；`feature-b06` 補目的地與 Day 0。這是待協調者執行的清單，不是本輪已通過結果。

未驗證：真 Google OAuth、R2、外部模型／遠端 MCP、實體手機／系統鍵盤、正式環境／備份與重新上鎖。正式環境保持 NO-GO，維護模式不變。


---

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


---

## Final SHA ce295c7（工作者 M，2026-12-27）

本節完整重跑的受測 SHA：`ce295c7fd78ee258c7628eb5f91c193b87de80c3`，分支 `wt/phase-4a`。所有命令前後均為此 SHA，開始與結束時工作樹乾淨。沒有產品程式、測試、SQL、套件或環境檔修改。本次提交僅將本回歸文件納入版本控制並追加本節；文件提交的 parent 是上述受測 SHA，產品與測試內容完全相同。上文其他 SHA 的結果不算入本輪數字。

執行位置只有指定工作樹。未操作 3000／3100、Docker、B／C 層、其他工作樹或 owner 試用 checkout；未讀取 dotenv／本機憑證；未 push、merge、rebase 或變動其他分支／標籤。隔離 snapshot 沿用既有 mock 與離線 harness。管理套件產生的 8 張 tracked `docs/screenshots/phase1-mgmt-*.png` 已由本工作樹 HEAD 精準還原，沒有保留圖檔變更。

每條瀏覽器與建置命令都個別持有共享鎖，逐組串行執行，沒有同工作樹 dev／build 並行。全程設定以下 library env（編排器傳給每一條命令）：

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
```

原始日誌、每組 Playwright JSON、命令／SHA／exit／計數清單及編排器位於 git-ignored `test-results/phase4a/worker-m-ce295c7/`，總日誌為 `test-results/phase4a/worker-m-runner.log`。

### 非瀏覽器檢查

| 實際命令 | exit | 通過 | 失敗 | 略過 | 補充 |
| --- | ---: | ---: | ---: | ---: | --- |
| `npm run typecheck` | 0 | — | 0 | — | 0 型別錯誤；typecheck-1.log |
| `git diff --name-only -z 8fcc9e7 HEAD \| xargs -0 npx eslint` | 0 | — | 0 | — | 0 errors／11 warnings：2 個既有 img 建議、9 個非支援檔案忽略提示；eslint-1.log；shell 啟用 pipefail |
| `npm test` | 0 | 787 | 0 | 0 | unit-1.log |
| `npm run test:scripts` | 0 | 169 | 0 | 0 | scripts-1.log |
| `flock --close /tmp/trip-e2e.lock node scripts/dev/with-isolated-env.mjs -- npm run build` | 0 | — | 0 | — | 17/17 靜態頁；build-1.log |

型別、lint 與建置不是測試案例，通過／略過計數標示「—」。單元與腳本的既有 Node module-type 提示未藉修改 package 消除。

### 完整 mock Playwright 矩陣

每列採計該組最後一次完整執行；phase4-features 的首次失敗另列於下一節。全部維持原時限、斷言與 retries=0，未使用 force click。

| 實際命令 | exit | 通過 | 失敗 | 略過 | 日誌 |
| --- | ---: | ---: | ---: | ---: | --- |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=desktop-chromium npx playwright test --project=desktop-chromium` | 0 | 83 | 0 | 2 | default-desktop-chromium-1.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=mobile-pixel npx playwright test --project=mobile-pixel` | 0 | 84 | 0 | 1 | default-mobile-pixel-1.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=mobile-iphone npx playwright test --project=mobile-iphone` | 0 | 84 | 0 | 1 | default-mobile-iphone-1.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=demo-smoke npx playwright test --project=demo-smoke` | 0 | 1 | 0 | 0 | default-demo-smoke-1.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=travel-desktop npx playwright test --project=travel-desktop` | 0 | 5 | 0 | 0 | default-travel-desktop-1.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=phase1-management npx playwright test --project=phase1-management` | 0 | 24 | 0 | 0 | default-phase1-management-1.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=currency-mobile npx playwright test --project=currency-mobile` | 0 | 1 | 0 | 0 | default-currency-mobile-1.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=travel-mobile npx playwright test --project=travel-mobile` | 0 | 5 | 0 | 0 | default-travel-mobile-1.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=ai-import-mobile npx playwright test --project=ai-import-mobile` | 0 | 10 | 0 | 0 | default-ai-import-mobile-1.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=phase4-features npx playwright test --project=phase4-features` | 0 | 7 | 0 | 0 | default-phase4-features-2.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=home-finish npx playwright test --project=home-finish` | 0 | 30 | 0 | 0 | default-home-finish-1.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.home.config.ts --project=desktop-chromium` | 0 | 30 | 0 | 0 | home-desktop-chromium-1.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.home.config.ts --project=mobile-pixel` | 0 | 30 | 0 | 0 | home-mobile-pixel-1.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.home.config.ts --project=mobile-iphone` | 0 | 30 | 0 | 0 | home-mobile-iphone-1.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.finish.config.ts --project=integrated-production` | 0 | 30 | 0 | 0 | finish-integrated-production-1.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=desktop-chromium` | 0 | 10 | 0 | 0 | ai-desktop-chromium-1.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=mobile-pixel` | 0 | 10 | 0 | 0 | ai-mobile-pixel-1.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=mobile-iphone` | 0 | 10 | 0 | 0 | ai-mobile-iphone-1.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.phase4a.config.ts --project=phase4a-final` | 0 | 12 | 0 | 0 | phase4a-phase4a-final-1.log |

已完成清單要求的 1 建置＋19 瀏覽器組（另加 4 條非瀏覽器檢查）。最終矩陣 **496 passed／0 failed／4 skipped**；加單元與腳本為 **1452 passed／0 failed／4 skipped**。同一案例在不同 config／裝置重跑分別計數，不代表不重複案例數。每組最終 JSON 的 flaky=0；仍有以下一個人工整組重跑事件，不能宣稱本輪從未失敗。

四個既有略過：desktop 的手機主題入口與手機相簿各 1 案；Pixel／iPhone 各 1 案滑鼠拖曳。兩款手機的主題入口與相簿皆以正常成功斷言通過。

### 首次失敗與一次重跑

同一命令執行兩次：

```bash
flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=phase4-features npx playwright test --project=phase4-features
```

- 第一次：exit 1；6 passed／1 failed／0 skipped，日誌 `default-phase4-features-1.log`。`feature-c08.spec.ts` 的 C08 回收／正式快照復原流程耗盡既有 45000ms 總時限；最後等待支出頁的「更多」，快照顯示「確認登入狀態中…」。trace 可見路由建置與導覽延遲，不能據此推定持久化錯誤。首次失敗完整 JSON 及 `first-failure/` 內的 trace、PNG、error-context 均保留。
- 依規則完整重跑一次：exit 0；7 passed／0 failed／0 skipped，日誌 `default-phase4-features-2.log`；C08 37.7 秒通過。相同 SHA、全新隔離 snapshot、原 timeout 與全部斷言，沒有修改程式或測試。記為一次偶發總時限失敗，未重現產品失敗。
- 首次那 6 個通過不重複加進最終矩陣。若統計全部瀏覽器執行嘗試，則為 **502 passed／1 failed／4 skipped**（20 組嘗試）；此數字不取代最終 19 組矩陣。
- 共用鎖曾由其他程序持有，按規定等待；只做唯讀主機程序核對，沒有停止其他程序或清除隔離鎖。等待時間包含在 matrix.jsonl 的 wall seconds，Playwright duration 不包含等鎖時間。

### 畫面證據與限制

最終畫面組 12/12 通過，重新產生 360／390／430／1440 × sky／postcard／aurora 的六種畫面，共 72 張 PNG。原 suite 輸出保留於 `test-results/phase4a/final/`，本輪另完整保存於指定的 `test-results/finish/worker-m-ce295c7/`；12 份 `errors-*.json` 全為空陣列。斷言涵蓋水平溢出、console／page error、首頁 Day 2 徽章、旅程日期列／標題／行程一致，以及收據六筆「未勾選，未匯入」與歷史收據文案。

Mock 匯入 workspace 與規劃候選表獨立；通過的導覽／收據不代表真 Supabase 候選持久化或旅伴可見性已驗證。A08 仍使用既有代理首次回覆固定樣本，本輪沒有呼叫模型、ChatGPT 或遠端 MCP。

### 協調者需另跑的真本機項目

本工作者未執行真 Supabase、獨立 `npm run test:db`（PGlite）或 `npm run test:db:real`（真 PostgreSQL）套件。`npm test` 內原有的 SQL draft 單元測試隨命令執行，不是完整 DB 套件。沿用隔離合成 fixture 與測試專用帳號，不用 alpha／試用旅程；由協調者在同版內容、自己的測試 URL 上，套用上方 library env 後逐條執行：

```bash
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=ai-candidates LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=import LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=korea LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=feature-c01 LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=feature-b06 LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock node --experimental-strip-types scripts/local/verify-import.mjs --layer c
flock --close /tmp/trip-e2e.lock node --experimental-strip-types scripts/local/verify-api.mjs --layer c
flock --close /tmp/trip-e2e.lock node --experimental-strip-types scripts/local/verify-concurrency.mjs --layer c
```

上述真本機命令為待跑清單，不是本輪通過數字。真 OAuth／R2、外部模型／MCP、實體手機／系統鍵盤、正式環境與備份均未驗證；正式環境仍 NO-GO。


---

## Final SHA 0264935（工作者 M2，2026-12-27）

本節全部檢查與完整 mock 矩陣均在 `0264935f489cc86de3c9fac9ee8d506321313656`、分支 `wt/phase-4a` 實跑，沒有沿用前輪數字。起始工作樹乾淨；本輪只提交本節回歸紀錄，沒有修改產品或測試程式。文件提交的父提交即為受測 SHA，文件提交本身未再跑矩陣。

讀完 owner Phase 4A 規格、UI_REDESIGN、前輪五份交接與兩份 CSV，並查看 edge／after 圖及相關轉接、收據與測試啟動程式。工作樹及上層未找到 AGENTS.md。沒有操作其他工作樹、3000／3100、Docker、B／C 層、SQL／schema、套件或環境檔，沒有讀取 dotenv／credentials，沒有 push、merge 或 rebase。

### 執行方式與原始證據

每條建置／瀏覽器命令各自持有共用鎖，一次一個 project／config。非瀏覽器檢查也以相同鎖包裝；ESLint pipeline 啟用 pipefail。編排明確設定以下 library env：

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
```

本輪完整日誌、各組原始 JSON、命令／exit／SHA／耗時在 git-ignored `test-results/phase4a/worker-m2-0264935/`；`runner.py`、`runner-host.py` 與 `matrix.jsonl` 保存編排及結果。下表日誌均相對於該目錄。

### 非瀏覽器檢查

| 實際命令 | exit | 通過 | 失敗 | 略過 | 證據 |
| --- | ---: | ---: | ---: | ---: | --- |
| `flock --close /tmp/trip-e2e.lock npm run typecheck` | 0 | — | 0 | — | 0 型別錯誤；typecheck.log |
| `flock --close /tmp/trip-e2e.lock bash -o pipefail -c 'git diff --name-only -z 8fcc9e7 HEAD \| xargs -0 npx eslint'` | 0 | — | 0 | — | 0 errors／15 warnings：2 個既有 img 建議、13 個非支援檔案忽略提示；eslint.log |
| `flock --close /tmp/trip-e2e.lock npm test` | 0 | 791 | 0 | 0 | unit.log |
| `flock --close /tmp/trip-e2e.lock npm run test:scripts` | 0 | 169 | 0 | 0 | scripts.log |
| `flock --close /tmp/trip-e2e.lock node scripts/dev/with-isolated-env.mjs -- npm run build` | 0 | — | 0 | — | 17/17 靜態頁；build-final-host.log |

型別、lint 與建置不是測試案例，通過／略過標示「—」。Node module-type 提示維持原狀。

### 完整 mock Playwright 矩陣

| 實際命令 | exit | 通過 | 失敗 | 略過 | 日誌 |
| --- | ---: | ---: | ---: | ---: | --- |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=desktop-chromium npx playwright test --project=desktop-chromium` | 0 | 83 | 0 | 2 | default-desktop-chromium-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=mobile-pixel npx playwright test --project=mobile-pixel` | 0 | 84 | 0 | 1 | default-mobile-pixel-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=mobile-iphone npx playwright test --project=mobile-iphone` | 0 | 84 | 0 | 1 | default-mobile-iphone-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=demo-smoke npx playwright test --project=demo-smoke` | 0 | 1 | 0 | 0 | default-demo-smoke-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=travel-desktop npx playwright test --project=travel-desktop` | 0 | 5 | 0 | 0 | default-travel-desktop-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=phase1-management npx playwright test --project=phase1-management` | 0 | 24 | 0 | 0 | default-phase1-management-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=currency-mobile npx playwright test --project=currency-mobile` | 0 | 1 | 0 | 0 | default-currency-mobile-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=travel-mobile npx playwright test --project=travel-mobile` | 0 | 5 | 0 | 0 | default-travel-mobile-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=ai-import-mobile npx playwright test --project=ai-import-mobile` | 0 | 10 | 0 | 0 | default-ai-import-mobile-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=phase4-features npx playwright test --project=phase4-features` | 0 | 7 | 0 | 0 | default-phase4-features-host.log |
| `flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=home-finish npx playwright test --project=home-finish` | 0 | 30 | 0 | 0 | default-home-finish-host.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.home.config.ts --project=desktop-chromium` | 0 | 30 | 0 | 0 | home-desktop-chromium-host.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.home.config.ts --project=mobile-pixel` | 0 | 30 | 0 | 0 | home-mobile-pixel-host.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.home.config.ts --project=mobile-iphone` | 0 | 30 | 0 | 0 | home-mobile-iphone-host.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.finish.config.ts --project=integrated-production` | 0 | 30 | 0 | 0 | finish-integrated-production-host.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=desktop-chromium` | 0 | 10 | 0 | 0 | ai-desktop-chromium-host.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=mobile-pixel` | 0 | 10 | 0 | 0 | ai-mobile-pixel-host.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.ai.config.ts --project=mobile-iphone` | 0 | 10 | 0 | 0 | ai-mobile-iphone-host.log |
| `flock --close /tmp/trip-e2e.lock npx playwright test --config=playwright.phase4a.config.ts --project=phase4a-final` | 0 | 12 | 0 | 0 | screens-final-host.log |

已完成要求的 4 條非瀏覽器檢查、1 建置、19 個瀏覽器組；最終瀏覽器合計 **496 passed／0 failed／4 skipped**，19 組皆 exit 0、flaky=0，沒有瀏覽器失敗或人工重跑。加單元與腳本為 **1456 passed／0 failed／4 skipped**。不同裝置／config 的相同案例分別計數，不代表不重複案例數。

四個既有略過：desktop 的手機主題入口與手機相簿各 1 案，Pixel／iPhone 各 1 案滑鼠拖曳。兩款手機主題入口仍以正常成功斷言通過。未修改 timeout、重試設定或斷言，未使用 force click。

### 建置中止與一次重跑

第一次隔離建置啟動並輸出「Creating an optimized production build」後，外層執行 session 收到 SIGTERM、exit 143；編排未取得建置 exit／完成結果，未執行任何瀏覽器案例。不算建置通過，也不算產品測試失敗；原始 `build-final.log`、`runner.log` 保留。

核對 sandbox 內已無該編排／建置程序後，依規則從主機程序視圖以完全相同命令重跑一次，35 秒 exit 0、17/17 靜態頁。隨後 19 組瀏覽器依序在主機程序視圖完成；沒有停止其他程序、清除隔離鎖或修改隔離器。iPhone 組曾等候共用鎖，正常等待後執行。

### 畫面與範圍

最終畫面組 12/12 通過，產生 360／390／430／1440 × sky／postcard／aurora × 六畫面，共 72 張 PNG；12 份 errors JSON 全為空陣列。原輸出為 `test-results/phase4a/final/`，本輪另複製保存於指定的 `test-results/finish/worker-m2-0264935/`。每組保留水平溢出、console／page error、首頁與旅程 Day 2 一致、收據六筆未勾選及歷史收據等斷言。管理 suite 自動改寫的 8 張 tracked `docs/screenshots/phase1-mgmt-*.png` 已精準還原。

Mock 匯入 workspace 與規劃候選表獨立，導覽及收據結果不代表真 Supabase 持久化或旅伴可見性通過。A08 使用既有固定代理回覆樣本，本輪沒有呼叫模型或 MCP。

### 協調者待跑的真本機清單

本輪未執行真 Supabase、獨立 `npm run test:db`（PGlite）或 `npm run test:db:real`（真 PostgreSQL）全套。`npm test` 原有 SQL draft 單元不等於完整 DB 套件。請協調者在同版產品內容、以隔離合成 fixture／測試帳號及自己的測試 App URL 執行，保留上述 library env：

```bash
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=ai-candidates LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=import LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=korea LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=feature-c01 LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=feature-b06 LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock --close /tmp/trip-e2e.lock node --experimental-strip-types scripts/local/verify-import.mjs --layer c
flock --close /tmp/trip-e2e.lock node --experimental-strip-types scripts/local/verify-api.mjs --layer c
flock --close /tmp/trip-e2e.lock node --experimental-strip-types scripts/local/verify-concurrency.mjs --layer c
```

以上是真本機待跑清單，不列入本輪通過數字。不使用 alpha／試用旅程。真 OAuth／R2、外部模型／遠端 MCP、實體手機／系統鍵盤、正式環境與備份均未驗證；正式環境維持 NO-GO。
