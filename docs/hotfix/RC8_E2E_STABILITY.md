# RC8 / R11 E2E 時序修正（2026-12-25，未提交）

本次只使用隔離副本、合成資料及 loopback；未讀取真實環境檔或憑證，未連線正式服務，未執行 commit / push / merge。原有 RC8 未提交工作保留。

## 根因與分類

| 失敗 | 分類及證據 | 修正 |
| --- | --- | --- |
| `r5-session`：預期一筆日記寫入卻收到兩筆 | 測試時序問題。原測試輸入第二天草稿後使用 `page.goto`，導航與卸載沒有 1500ms 內完成的保證。舊紀錄也顯示同帳號恢復稿在導航完成前已寫入。實際頁面已有卸載 cleanup，實際 handler 單元測試涵蓋取消。 | 只控制 deferred session tasks；等待 Day 2 與空白編輯器後才輸入第二稿；透過真實 Sidebar / BottomTabs 客戶端導航，確認編輯器卸載、待執行計時器由一變零，再推進 debounce。保留一筆寫入斷言。 |
| `r5-session`：使用 `page.clock` 後返回時找不到日記編輯器 | 測試工具影響範圍過大。全頁 pause 同時控制 Next 導航、RAF 與 React Query 的計時器，測試並非只凍結日記 debounce。原先以 `fetch` 暖頁也不能保證 Next 客戶端導航快取已準備。 | 移除全頁 clock 與暖頁 fetch；僅在拋棄式 E2E 副本替換 `scheduleSessionTask` 的 timer host，其餘時鐘持續運作。保留草稿恢復、登出清除、B 與再次登入 A 都不能讀到舊稿的斷言。 |
| `rc8-regressions`：iPhone 第 93 行點擊逾時 | 產品版面問題；該行是住宿「儲存」，並非「重試」。iPhone fixture 為 390×664；地圖預設佔 38vh、備選池固定 224px，再扣標頭與把手，`min-h-0` 表格可能縮至標頭以下不足以操作；外層 `overflow-hidden` 阻止捲動補救，固定 BottomTabs 又未預留空間。 | 手機表格最低 16rem、整組面板可縱向捲動、為 BottomTabs 預留空間；桌機保留原本面板捲動方式。繼續使用正常 Playwright click，沒有 force click、程式觸發點擊或修改測試面板尺寸。 |

規格依據：[官方規格 §2.1(6)](../spec/Trip_Record_Phase_1_2_Spec.md#21-身分驗證與資料隔離) 要求切帳號／登出清除快取及失效權限、錯誤可見並可重試；§8 與 A01 / A07 / A12 支持保留既有行為與安全斷言。debounce、換日 flush、卸載取消、同帳號記憶體草稿恢復等沿用本工作區已決定的 RC8 / R11 行為，本次沒有重新定義產品規格。沒有新增資料庫欄位依賴。

## 測試控制的邊界

`scripts/dev/start-e2e-server.mjs` 僅在 `/tmp` E2E 副本替換兩個 timer 呼叫，且驗證替換點各恰有一處，避免改版後靜默漏接。產品 `sessionBoundary.ts` 與日記頁的 callback、session assertion、abort listener、clearTimeout 清理維持原碼。未安裝測試 timer host 的案例仍使用原生計時器。

`tests/e2e/sessionTaskClock.ts` 在指定案例安裝獨立 timer host。新增正向測試證明：替換草稿會取消舊 timer；1499ms 不寫入、1500ms 寫入最新稿。卸載／切帳號測試會先確認 timer 確實存在，再確認被取消；晚回應與序列化測試也使用此 timer host，保留實際 HTTP 請求 gate 與所有內容斷言。

Plan 錯誤測試另確認新增對話框已卸載、住宿儲存按鈕也被 disabled；重試成功後以一般 click 驗證完整寫入。變更檔案 lint 發現既有 Day 0 effect 同步 setState 問題，改用可取消 RAF 讀取偏好；實際 page 的單元測試 host 補上 RAF、取消與合成空白 storage，保留全部斷言。

## 驗證紀錄

| 指令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npx --no-install eslint 'app/trip/[id]/plan/page.tsx' features/journal/r11.test.ts scripts/dev/start-e2e-server.mjs tests/e2e/r5-session.spec.ts tests/e2e/rc8-regressions.spec.ts tests/e2e/sessionTaskClock.ts` | exit 0；0 errors / 0 warnings。CSS 不在 ESLint 支援範圍。 |
| `npm test` | exit 0；247 passed，0 failed / skipped |
| `npm run test:db` | exit 0；54 passed，0 failed / skipped；隔離 PGlite |
| `npm run test:scripts` | exit 0；18 passed，0 failed / skipped |
| `git diff --check` | exit 0 |
| `pgrep -af "[n]ode_modules/.bin/playwright"` | 啟動前 exit 1，無符合程序；啟動指令內再次檢查後才執行。 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npx playwright test tests/e2e/r5-session.spec.ts tests/e2e/rc8-regressions.spec.ts --repeat-each=3` | exit 0；162 passed（7.4m），0 failed / skipped / retries；桌機、Pixel、iPhone 各三輪。只啟動這一次 Playwright run。 |
| `npm run test:e2e:clean` | exit 0；Playwright artifacts / E2E snapshots 已清除；清理前再次確認無 Playwright 程序。 |

完整指令輸出保存在 `/tmp/rc8-stability-{typecheck,eslint,unit,db,scripts,e2e,clean}.log`；最終清理只移除 Playwright artifacts / E2E snapshots。

## 範圍與未結事項

- 本次修改：`app/globals.css`、`app/trip/[id]/plan/page.tsx`、`features/journal/r11.test.ts`、`scripts/dev/start-e2e-server.mjs`、`tests/e2e/r5-session.spec.ts`、`tests/e2e/rc8-regressions.spec.ts`、`tests/e2e/sessionTaskClock.ts`、本文件。
- 本次驗證不等於正式 OAuth / Supabase / R2 / Vercel 驗收。Data API 維持 Owner 已停用狀態；原有部署 gates 及 schema fingerprint 限制維持不變。
- 所有修改保留未提交，交由 coordinator 整合。


## Phase 1 integration 移植（2026-12-25）

上方驗證數字為來源 hotfix 工作樹的歷史紀錄；以下才是本次 integration 工作樹的結果。本次未執行 build、commit、push、merge 或任何正式服務操作，未讀取真實環境檔。

### 差異整合與規格依據

- 依正式規格 §2.1(6)、§8、A01 / A07 / A12 移植 session task 專用時鐘、1500ms 正向 debounce、卸載取消、換帳號清除、晚回應與序列化測試。`sessionTaskClock.ts` 位於 `tests/e2e/`；產品 `features/auth/sessionBoundary.ts` 不變。
- 啟動器沿用 integration 的 `runIsolated`、分專案 feature flags、每棵 checkout 的隔離鎖與禁止外連 harness；僅加入拋棄式副本 timer 注入及替換點唯一性檢查。未移植來源的全域 `/tmp` 快照清除方式，以保留共享機器隔離邊界。
- 依 §8 補上規劃頁 BottomTabs／safe-area 空間。integration 已有表格最低高度、面板縱向捲動及 sticky 表頭 scroll-padding，全部保留；相簿上傳列既有 CSS token 與 BottomTabs 高度亦保留。
- 保留 integration 的 `QueryError`、旅程讀取錯誤處理、`useSyncExternalStore` Day 0 偏好及住宿編輯保護；未用來源較舊版本覆蓋。初次載入錯誤 E2E 依本樹 `QueryError` 結構驗證原有文字，`role=alert` 以文字過濾。
- `features/journal/r11.test.ts` 僅補入來源的 RAF／取消與合成 storage 測試 host 支援，保留本樹全部既有斷言與額外住宿草稿案例。
- 無新增資料庫欄位依賴；未確認 production schema 的既有限制不變。Data API OFF 與 hotfix SQL 優先的部署邊界維持原狀。

### 本樹驗證

所有下列指令均在 integration checkout 執行。每份輸出保存為 `/tmp/phase1-rc8-*.log`；未執行 build。

| 指令 | 精確結果 |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm_config_offline=true npx eslint .` | exit 0；0 errors、5 warnings（既有 `@next/next/no-img-element`：首頁、支出頁、AuthStatus、TripHero、StableMasonry） |
| `npm test` | exit 0；696 tests、696 passed、0 failed / cancelled / skipped / todo |
| `npm run test:db` | exit 0；108 tests、108 passed、0 failed / cancelled / skipped / todo；隔離 PGlite |
| `npm run test:scripts` | exit 0；141 tests、141 passed、0 failed / cancelled / skipped / todo |
| `npm run verify:isolation` | exit 0；實際 Next dev 的環境檔／parent canary 排除與熱更新 probe 通過 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | exit 0；完整所有 7 專案、239 cases：235 passed、4 skipped、0 failed / flaky；689078.793ms（runner 顯示 11.5m） |
| `npm run test:e2e:clean` | exit 0；清除本 checkout 的 Playwright artifacts／E2E 副本 |
| `git diff --check` | exit 0 |

僅執行一次完整 E2E。啟動前與清理前均以 `pgrep -f 'node_modules/.bin/'playwright` 確認 exit 1（無匹配）；以 shell 相鄰引號組合相同模式，避免檢查命令文字本身產生誤判。沒有 E2E failures，故無需失敗 spec 的 `--repeat-each=3` 或額外 final full run。

四個 skip 均為測試原有適用範圍，未修改或新增：桌面略過手機首頁主題／側欄案例與手機相簿 BottomTabs 幾何案例；Pixel／iPhone 略過只適用桌面的滑鼠拖曳案例。觸控拖曳仍未驗證，手機新增／編輯操作已由其餘案例通過。

本次執行沒有新增失敗的根因／修正項；來源的測試時序及手機版面根因見上表，移植後均已通過完整回歸。尚存 5 個 lint warnings、既有 touch-drag 驗證缺口；build 依使用者指示交由 coordinator，正式服務驗收與部署 gates 不變。

