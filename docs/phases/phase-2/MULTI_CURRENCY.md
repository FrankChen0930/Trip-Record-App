# Phase 2 D1 多幣別費用與結算

本機實作；所有變更未提交。未讀取真實環境設定或憑證、未連正式服務、未安裝套件、未套用 SQL。

## 狀態與規格依據

- **DESIGN**：`supabase/phase2/20261226000200_multi_currency.sql` 與 rollback。僅在本機 inferred baseline + hotfix 上驗證；production 只有 `docs/database/SCHEMA.md` 的指紋，逐欄型別、FK、defaults 尚待 owner 核實。
- **IMPLEMENTED**：旗標關閉的舊 schema 相容 API；開啟時的原幣記帳、手動匯率、分幣統計、結算、分類預算／個人額度與比較、類型篩選。沿用繁中、CSS tokens、三主題與 BottomTabs。
- **LOCALLY TESTED**：結果見下方命令紀錄；不代表 production readiness 或真實 Supabase Auth/PostgREST 已驗證。
- 規格 §4.1–4.2：旅程結算幣別、原幣精確金額、匯率方向／日期／來源／取整、缺匯率分幣顯示、分類預算與差異、固定成員 ID 與均分／自訂／零額份額。
- 規格 §7.1–7.2：增量遷移、歷史 TWD 不重解讀、既有 ID 與文字關聯保留、可重跑及受保護 rollback。§4.3–4.4 行程／訂單整合未在此工作重建。

## 模型與相容性

`NEXT_PUBLIC_FEATURE_MULTI_CURRENCY=1` 才啟用（`lib/featureFlags.ts`）；預設關閉。這是 Next build-time 公開能力旗標，切換需重新建置／啟動。關閉不查新欄位或新表，仍使用舊 TWD 流程。啟用錯誤時顯示查詢失敗，不偷偷降級或漏掉費用。

TWD exponent 2、KRW/JPY 0、USD/EUR 2，沿用 `lib/domain/money.ts`。`amount_minor` 以整數字串穿過 API；PostgREST SELECT 明確 cast bigint/numeric 為 text，避免 JSON number 精度遺失。輸入限 JavaScript safe minor integer 範圍；原幣 decimal 與舊 number 欄位必須能精確往返，無法往返時拒絕儲存。`amount` 保留原幣 major amount 供相容性用途。匯率最多八位小數，正數；來源僅 manual。換算使用 half-away-from-zero，均分及自訂比例以固定 ID 決定最大餘數尾差。

新增欄位：`trips.base_currency`；`trip_expenses.currency/amount_minor/fx_rate_to_base/fx_source/fx_recorded_at/kind`。新增 `trip_fx_rates`（每趟旅程每幣別一筆手動率，記錄設定成員與時間）。**初始草案擴充**：為履行 §4.2 最小分類預算，費用新增 `category/custom_label`，新增 `trip_category_budgets`，保存全旅程／個人額度、分類、自訂名稱、幣別與整數額度。個人 member_id 為固定 UUID 字串；全旅程用空字串作唯一鍵，RLS 驗證個人為旅程群組成員。這些新表與 FK 亦屬 DESIGN，需 coordinator/owner 一併審查。

回填僅對 TWD 且 amount_minor 為 NULL 的列執行 `round(amount*100)::bigint`。例如合成 1.235 TWD → 124 minor；`amount`、ID、payer、participants、split_details、is_transfer 均不改。NULL amount 留待人工核對。舊客戶端更新 amount 時，trigger 同步 canonical minor，避免殘留舊值。旗標開啟的新列用固定 ID 存入現有 payer/participants/split_details 文字欄；歷史暱稱只在唯一可辨識時映射，歧義／移除的成員關聯明確阻擋結算。

每筆實支保存當次使用的匯率與記錄時間。日後修改旅程匯率不改付款快照；修改同幣別費用保留快照，複製支出用當前率。未填匯率可儲存原幣，之後補上的旅程率會標示「尚無付款快照」。該筆尚未有付款時快照，應由編輯／儲存費用確認後固定。存在匯率或快照後禁止直接改 base_currency，避免重解讀方向。

任一實支／還款缺匯率或關聯不明：仍列原幣與原因，整體 base total／結算餘額與建議暫停。所有分幣總額均排除還款、預估與已付未記帳；還款沿用舊餘額抵消語意。旗標開啟後每一分都可結算（舊浮點演算法有 1 元門檻），可整除的歷史 TWD／自訂／還款案例與舊結果一致。

`kind=planned/prepaid/actual` 分別為預估、已付款未記帳、實支。預估與已付未記帳不列入結算。費用編輯可明確調整 kind；沿用同一列 ID，避免另插入重複實支。分類預算與比較呼叫 `lib/domain/budget.ts`，原幣分列，個人分攤使用固定 ID 及相同尾差規則。

## 權限與 UX

RLS 與 hotfix 的 trip_expenses 相同：`app_can_access_trip` 的 active admin／群組成員可讀寫；匿名、未綁定及其他群組不可見。這是現有 hotfix 的 editor 定義，不是尚未套用的 Phase 1 新角色模型。匯率寫入 recorded_by 必須為當前 member；restrictive policy 防止既有寬鬆 policy 擴權。

費用表單有幣別、類型、分類、即時換算提示，KRW step=1。幣別選項為結算幣、KRW、TWD、旅程設定的其他受支援匯率幣別；上次成功使用幣別僅按 trip ID 存本機偏好。匯率區塊可設定 KRW/TWD/JPY/USD/EUR；不支援的幣別明確阻擋計算。結算列出使用的匯率與快照來源。分類預算可設定全旅程／個人額度與自訂分類。保留三主題 token 與手機底部導覽。

## Owner 套用順序（本工作未執行）

1. 維持 Data API 停用；取得逐欄 catalog 比對與可還原備份，核實 amount numeric、既有 FK／trigger／policy 和 UUID member/trip IDs。不可把 inferred baseline 當正式遷移鏈。
2. 先依現有 owner 流程套用並驗證 `supabase/hotfix/*` security baseline；此草案依賴它的 helper 與 expense 權限。
3. 在隔離 PostgreSQL/Supabase 複本執行本草案，核對前後 ID、amount 與關聯，檢查 NULL／超出 bigint／異常精度、暱稱歧義清單及權限。PGlite 不取代這一步。
4. Owner 審查 category budget 擴充後，才在正式維護流程套用 SQL；維持 flag off，核對歷史 TWD 回填，再統一切換客戶端啟用旗標。啟用後不要讓舊版客戶端處理多幣別／ID 欄位的新列。
5. Data API 是否重啟由 owner 另行決定，本工作無任何啟用／部署操作。
6. 需要回退時，先禁止新寫入並備份／核對 Phase 2 資料。rollback 有資料遺失保護：存在非 TWD、非 actual、分類、快照、匯率或預算資料時拒絕執行；不可直接刪資料繞過保護。已有多幣別資料時僅關旗標也會使舊客戶端誤讀，應保持維護狀態直到 owner 完成調和。乾淨歷史 fixture rollback 會保留所有原欄位與 ID，可再正向套用。

## 本機命令紀錄

### D1 驗收修正（2026-12-25）

依 coordinator 授權重跑指定的 currency-mobile project，實際在儲存匯率後失敗：預期 `結算幣別總額：TWD 1,185`，畫面仍為缺少匯率。Trace 證實 POST 已成功回傳 201，但 `useCurrencySettings` 僅 SELECT `currency`，共用 `requireMutationRows` 卻要求 `id`，因此成功寫入被誤判為失敗，未執行 onSuccess 的查詢刷新。分類預算存在相同問題。這是 app bug，未降低原有斷言。

匯率與預算表在本機 SQL 草案中均使用複合主鍵，沒有單獨 `id`。兩種 upsert 改為 SELECT `trip_id`，共用檢查明確指定該識別欄位；其他既有呼叫仍預設要求 `id`。空回傳、缺少／空值／非字串識別欄位、API error 仍拒絕。依規格 §4.1–4.2，使手動匯率及分類預算儲存後即時刷新；付款快照與清帳計算規則不變。

新增 `lib/mutationResult.test.ts` 先執行確認 1 failed，再修正後 1 passed。E2E 額外檢查預算畫面 `TWD 400` 及 mock 的 TWD `40000` minor 資料列；原有 KRW／缺匯率／總額／快照／最終 `12119` minor 清帳斷言全數保留。

指定單項命令 `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e -- --project=currency-mobile`：首次重現 exit 1（1 failed，17.0 秒）；修正後曾因殘留 workspace lock 在 server 啟動前 exit 1，使用 `npm run test:e2e:clean`（exit 0）清理後，重跑 exit 0（1 passed，案例 25.2 秒，整次 1.5 分鐘）。

由該 spec 直接保存 `docs/screenshots/phase2-currency-expenses.png` 與 `docs/screenshots/phase2-currency-settlement.png`，使用 390×844 viewport 與 `scale: 'css'`，已檢查兩張 PNG 實際尺寸均為 390×844；均為合成資料。隔離主機缺少 CJK 字型，截圖中的中文字顯示為方框；保留原 UI 文案與樣式，未下載外部字型或後製截圖。視覺文字驗收仍需在有中文字型的環境確認。

### OS 中斷後續跑（2026-12-25）

檢查並保留前次已完成的 `trip_id` 寫入驗證修正與 regression test。本次以指定單項命令重跑：首次 exit 1，原因為中斷後殘留 workspace lock（尚未開始案例）；`npm run test:e2e:clean` exit 0 後，以相同命令重跑 exit 0，1 passed（26.3 秒；案例 8.3 秒）。前次 app bug 的原始失敗與修正依據見上方紀錄；本次沒有還原正確修正或降低斷言。

檢視新截圖發現成功通知覆蓋內容，故 spec 在截圖前等待 `.toast-bubble` 自行消失，並將結算區捲到頂端；沒有隱藏 UI、改動應用樣式或略過原有斷言。最終截圖由下方完整 E2E 重新產生。

### 本次完整驗證（OS 中斷後重新執行）

- `npm run typecheck`：exit 0。
- `npm_config_offline=true npx eslint <下方完整檔案清單>`：exit 0，0 errors、1 個既存費用頁 `@next/next/no-img-element` warning。
- `npm test`：exit 0，475 passed、0 failed、0 skipped。
- `npm run test:db`：exit 0，42 passed、0 failed、0 skipped。
- `npm run test:scripts`：exit 0，71 passed、0 failed、0 skipped。
- `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e`：exit 0；139 cases，135 passed、4 skipped、0 failed，5.9 分鐘。中斷後本次僅啟動一次完整 all-projects invocation；currency-mobile 案例 10.4 秒。4 skipped 均為下方列出的既有裝置條件，未新增 skip。
- `npm run test:e2e:clean`：exit 0，完整 E2E 後已清除本 worktree 的兩個 snapshot、鎖及 Playwright artifacts；兩張 docs/screenshots PNG 保留。
- 最終 PNG header 尺寸驗證：`phase2-currency-expenses.png` 與 `phase2-currency-settlement.png` 均為 390×844；已人工檢視通知消失、合成帳務與兩種匯率來源。CJK 字型缺失限制仍待處理。
- `git diff --check`：exit 0。所有變更保留未提交。

以下原始紀錄保留為前次工作歷史，不代表本次最終狀態。

### 前次工作紀錄

執行日：2026-12-25；合成資料；無 npm install；不讀真實 `.env*`。E2E 的兩個獨立 snapshot server 分別固定 flag off/on，保留原有三組 regression projects，新增 currency-mobile 390×844。只執行一次完整 E2E invocation，workers=1。

- `npm run typecheck`：exit 0，PASS。
- `npx eslint <所有變更的 TS/TSX/MJS 檔>`（`npm_config_offline=true`）：exit 0，0 errors，1 個既存 `@next/next/no-img-element` warning（費用頁封面）。完整檔案參數見下方。
- `npm test`：exit 0，474/474 PASS，0 skipped，含 decimal 往返邊界測試。
- `npm run test:db`：exit 0，42/42 PASS，0 skipped，含匯率方向鎖定／快照約束。
- `npm run test:scripts`：exit 0，71/71 PASS，0 skipped，含兩個 E2E workspace／旗標隔離與 worker 埠號重載回歸測試。
- `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e`：exit 1；139 cases，134 passed、4 skipped、1 failed，6.9 分鐘；僅此一次。
- `npm run test:e2e:clean`：exit 0，已清理本 worktree 的兩個 E2E snapshot、鎖與 Playwright artifacts。由於 E2E exit 1，`&&` 未執行清理，故另外執行同一清理命令。
- **截圖未產生**：預定的 `docs/screenshots/phase2-currency-mobile.png`、`docs/screenshots/phase2-currency-settlement.png` 在失敗點之後，仍待 coordinator 下一次驗收產生；沒有用其他方式偽造截圖。

E2E 的 4 個跳過均為既有條件：desktop 的 mobile home、desktop 的 mobile upload overlap，以及兩個 mobile 的 desktop drag-and-drop 案例；本工作沒有新增 skip、刪除或弱化 assertions。舊版三個 project 的記帳／編輯／歷史清帳均通過。

新增 currency-mobile 在第一次 `page.goto` 即 `net::ERR_CONNECTION_REFUSED`，未執行任何多幣別 UI assertion。原因已定位：新增動態 currency port 在 Playwright worker 重載 config 時重新選號，與 server 埠號不同。已仿照舊埠號以 `TRIP_E2E_CURRENCY_PORT` 傳遞並加入範圍驗證；新增非瀏覽器 regression 在兩次獨立載入 config 時驗證兩個 URL 穩定且互異，`npm run test:scripts` 71/71 PASS；修改檔案 ESLint exit 0。**按最多一次 E2E 限制，修正後未重跑，不能宣稱多幣別 E2E 已通過。**

## 尚待完成／限制

**本次單項多幣別 E2E 已通過並產生兩張 390×844 截圖；完整 suite 結果見本次紀錄。** Production schema 核實、真正隔離 Supabase/PostgREST 的 cast／upsert 相容性、owner migration、API 重新開啟、部署與實機多人驗收均未執行。訂單付款事件入帳／退款／更正審計關聯、完整 Phase 5 跨幣還款與最少交易數最佳化不屬 D1；此處沿用貪婪結清建議。分類與 kind 是最小費用帳務入口，不宣稱已完成 §4.4 訂單模型。歷史模糊暱稱需人工確認，不猜測／改寫歷史資料。修改已存在的匯率以最後成功寫入為準；沒有多編輯者版本衝突 UI。

## 變更檔案

| 範圍 | 檔案 |
|---|---|
| UI | `app/trip/[id]/expense/page.tsx`、`features/expenses/CurrencyPanel.tsx` |
| API／計算 | `features/expenses/api.ts`、`features/expenses/payload.ts`、`features/expenses/currency.ts` |
| Hooks | `features/expenses/hooks/useExpenseMutations.ts`、`features/expenses/hooks/useCurrencySettings.ts` |
| 型別／旗標／寫入驗證 | `lib/types.ts`、`lib/featureFlags.ts`、`lib/mutationResult.ts`、`lib/mutationResult.test.ts` |
| SQL 草案 | `supabase/phase2/20261226000200_multi_currency.sql`、`supabase/phase2/20261226000200_multi_currency.rollback.sql` |
| 單元／DB 測試 | `features/expenses/currency.test.ts`、`features/expenses/payload.test.ts`、`tests/db/multi-currency.test.mjs` |
| Playwright | `playwright.config.ts`、`tests/e2e/mock.ts`、`tests/e2e/multi-currency.spec.ts` |
| 隔離／清理 | `scripts/dev/isolated-workspace.mjs`、`scripts/dev/with-isolated-env.mjs`、`scripts/dev/start-e2e-server.mjs`、`scripts/dev/clean-test-artifacts.mjs`、`scripts/dev/currency-isolation.test.ts` |
| 文件／截圖 | 本文件；截圖路徑與結果見上方 |

ESLint 命令（離線，未安裝套件）：

```sh
npm_config_offline=true npx eslint 'app/trip/[id]/expense/page.tsx' features/expenses/api.ts features/expenses/currency.ts features/expenses/currency.test.ts features/expenses/payload.ts features/expenses/payload.test.ts features/expenses/CurrencyPanel.tsx features/expenses/hooks/useCurrencySettings.ts features/expenses/hooks/useExpenseMutations.ts lib/types.ts lib/featureFlags.ts lib/mutationResult.ts lib/mutationResult.test.ts tests/db/multi-currency.test.mjs tests/e2e/mock.ts tests/e2e/multi-currency.spec.ts playwright.config.ts scripts/dev/start-e2e-server.mjs scripts/dev/with-isolated-env.mjs scripts/dev/isolated-workspace.mjs scripts/dev/clean-test-artifacts.mjs scripts/dev/currency-isolation.test.ts
```

補上 decimal 往返驗證後，另執行 `npm_config_offline=true npx eslint 'app/trip/[id]/expense/page.tsx' features/expenses/payload.ts features/expenses/payload.test.ts`，exit 0，仍為同一個既存封面 warning；並重跑完整 typecheck 與單元測試。唯一一次 E2E snapshot 啟動早於此邊界檢查補強；未再次啟動 Playwright。

埠號修正後補跑：`npm_config_offline=true npx eslint playwright.config.ts scripts/dev/currency-isolation.test.ts`，exit 0，0 errors/warnings；`npm run test:scripts`，exit 0，71/71 PASS。
