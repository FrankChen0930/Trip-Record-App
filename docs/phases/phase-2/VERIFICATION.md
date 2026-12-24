# Phase 2 本機驗證紀錄

**DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA**

日期：2026-12-24。分支 `wt/phase1-b4`；原始 HEAD `6b55011e6993598ec79360986da99eadc6485eb4`。變更全部未提交。沒有讀取真實 `.env*`，沒有網路、Supabase／R2／Google／Vercel 連線、commit／push／merge、UI 或既有產品程式變更。此工作目錄與祖先路徑未找到適用的 AGENTS.md。

## 最終命令與結果

| 命令 | exit code | 實際結果 |
|---|---:|---|
| `node --experimental-strip-types --test "lib/**/*.test.ts"` | 0 | 14 個檔案層級子測試，14 pass，0 fail／skip |
| `node --experimental-strip-types --test --test-isolation=none "lib/**/*.test.ts"` | 0 | **75 個具名案例，75 pass，0 fail／skip**；含本批 68、既有 7 |
| `npm_config_offline=true npx tsc --noEmit -p tsconfig.check.json` | 0 | 無診斷輸出 |
| `npm_config_offline=true npx eslint lib/domain/*.ts` | 0 | 無診斷輸出；涵蓋 12 個模組與 12 個測試檔 |

Node v24.19.0。npm_config_offline=true 明確禁止 npm 網路取用；使用現有安裝，無依賴新增。tsconfig.check.json 排除測試；測試由 Node type stripping 實際執行。既有 MODULE_TYPELESS_PACKAGE_JSON warning 未修改；未觸碰 package.json。

預設隔離 runner 在此環境只顯示檔案層級結果，因此額外用 test-isolation=none 取得具名案例證據。不能把第一列的 14 誤寫為斷言案例總數。補充分攤迴圈在一個具名案例內驗證 203 × 5 組金額／權重守恆，不灌入案例數。

## 本批檔案（30）

12 個全新模組及各自同名測試（24 個檔案）：

- lib/domain/money.ts、money.test.ts
- lib/domain/budget.ts、budget.test.ts
- lib/domain/time.ts、time.test.ts
- lib/domain/itinerary.ts、itinerary.test.ts
- lib/domain/voting.ts、voting.test.ts
- lib/domain/candidates.ts、candidates.test.ts
- lib/domain/place.ts、place.test.ts
- lib/domain/visits.ts、visits.test.ts
- lib/domain/sources.ts、sources.test.ts
- lib/domain/import-contract.ts、import-contract.test.ts
- lib/domain/travel.ts、travel.test.ts
- lib/domain/trip.ts、trip.test.ts

其餘 6 個檔案：

- lib/domain/fixtures/import/valid-korea.json
- lib/domain/fixtures/import/invalid-sensitive.json
- lib/domain/fixtures/import/README.md
- docs/phases/phase-2/DOMAIN_FOUNDATIONS.md
- docs/phases/phase-2/IMPORT_CONTRACT_v1.md
- docs/phases/phase-2/VERIFICATION.md

## 重點證據

| 驗收 | 精確期望與實際（單元／契約） |
|---|---|
| B02 | 三清單移除一份保留兩份；同地排兩次，退一次仍 scheduled，最後恢復 intent；其他方案不變 |
| B03 | 五人 3 偏好＋1 中立＋1 未投 → responded=4、eligible=5；撤回／修改重算；未綁定／旁觀不產生票 |
| B04／B05 | 七站取消一站、兩人跳過一站另登臨時站；重按不倍增；本人更正保留；同地兩訪=1 處／2 次 |
| B06／B07 | Day 1／0／負數以日期一致計算；未定時不補 08:00；當次 > 旅程 > 已授權個人預設，原設定不變 |
| B08 | 不同組同時可排；同人半開區間重疊警告；固定／已訂不搬移；未選備案不計費 |
| B09 | KRW 100,000，訂金 30,000：拒絕實支明確 0、已付 30,000；接受兩次一筆、待付 70,000；TWD 另列不相加 |
| B10 | TPE 08:00 Asia/Taipei → ICN 11:30 Asia/Seoul = 150 分鐘 |
| B11／B12／B14 | 兩筆住宿四晚；退房不算；步行＋雙列車＋轉乘摘要正確，未知保持未知；敏感離線預設未選、未下載不冒充可用 |
| C01 | 180／30／14 天門檻；過期與官方等並存；失敗不刷新；私人來源及其 adopted value 不外流 |
| C02／C03 | 敏感／越權拒絕；正式項需預覽確認；確定同平台／官方分店才補空；0／false／cleared／N/A／locked 保護 |
| C04 | 相同內容重送無第二組 operations；同 ID 異內容拒絕；撤權／範圍縮減拒絕回放；預覽版本、內容、操作人或舊值改變皆要求重算；依賴群不產生半套 |
| C06 | 50 筆中 3 排程＋另 2 筆記 → 45 可撤銷／5 保護；重複原計畫、重新試算後重跑均無副作用；付款／他人變更保護 |
| C09 | 六種互斥結果各一筆；合計等於輸入；規劃寫入數與實際寫入數分開 |

完整範圍／建議預設見 [DOMAIN_FOUNDATIONS.md](DOMAIN_FOUNDATIONS.md)，欄位／權限及 Phase 3／4 接入見 [IMPORT_CONTRACT_v1.md](IMPORT_CONTRACT_v1.md)。

## 未執行與後續

純契約／型別通過不代表完整產品驗收。未執行 production schema reconciliation、資料 migration、Auth／RLS／Storage、DB transaction／並行唯一約束、瀏覽器、實機、外部查證、MCP／OAuth 或正式部署。未完成整份方案快照套用、回收桶與實體檔案復原；只交付相關 plan ID、version、undo 介面。

Phase 3 接經核對 schema 與共用批次服務、交易／防重／確認收據／撤銷。Phase 4 以相同驗證及目前 scope 接 OAuth／MCP。Phase 5–6 完成跨幣結清、導航、離線保護、實機與多人驗收。這批沒有需要使用者另行決定的產品問題。
