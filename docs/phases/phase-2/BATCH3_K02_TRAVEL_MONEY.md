# Batch 3：K02 票夾、住宿與付款

狀態：**LOCALLY TESTED**（本批最小 K02 切片）；**真本機 Supabase 待 Docker socket 權限**。此文件只記合成資料與本機證據。工作留未提交，沒有操作遠端服務、套用正式 SQL 或部署。

範圍與決策：

- B08、B10、§4.3、§5.1：`travel_timeline_refs` 以原航段／住宿 ID 引用固定訂單；正式每日時間軸顯示原資料，切換方案不複製訂單。航班跨時區按實際時間計算；固定項目只警示可能衝突，不搬動人工行程。航班讀取仍依搭乘者，私人座位／訂位碼仍由本人或明確授權控制。
- B11、§5.2：五天四夜使用兩筆多晚住宿；入住日含、退房日不算晚。同一住宿成員的相鄰住宿顯示換宿、交通及行李寄放提醒。新旅程規劃頁改導向多晚住宿；既有旅程保留舊住宿介面與既有政策。
- B10、B11、B13：`app_save_travel_booking` 原子保存主記錄、完整替換成員名單與固定引用。編輯先讀建立者有權編輯的名單，避免因乘客 SELECT 只回本人而誤刪其他乘客。CAS 拒絕過期版本，非法成員／無效欄位／資料限制錯誤整筆回滾；航班及票券僅建立者可透過此介面編輯。
- B13、§5.4：首頁及旅程頁提供 TodayCard；依持有人及各票當地日期選票，按實際時間排序。開啟後才查 owner／explicit-grant 私人資料，含有權讀取的關聯訂單資料。主辦人保留只含狀態的準備投影。取消時提示相關固定行程、付款及既有帳務，從不自動刪帳。
- B09、§4.2：付款事件含訂金／尾款、原幣總價與本次付款、付款人／均分成員 ID，以及選填手動 FX 快照。穩定事件 ID 可重試；接受入帳以 unique `payment_event_id` 防重，事件列鎖序列化重複接受。拒絕／稍後不產生實支，已付金額保留；待付為總價減累計已付。已接受事件不能改為拒絕以抹除帳務，也不能刪除／拆掉唯一付款關聯；更正／退款仍需後續明確流程。
- B09：KRW 與 TWD 分幣顯示；付款「實支」只作關聯說明，不再與 expense 加總。接受時將付款事件的手動匯率及記錄時間複製到帳務快照，既有多幣帳務／結算採其既有換算規則。分攤保存固定 ID，含未綁定同行者。一般支出沿用 Batch 1 的新旅程作者政策；會員旗標啟用時僅顯示本人的編輯／刪除操作。

旗標：沿用 `NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS`、`NEXT_PUBLIC_FEATURE_MULTI_CURRENCY`、`NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP`。預設不開新能力；合成 e2e 的 travel snapshot 同時開票夾及幣別，手機與桌面共用該隔離伺服器。

SQL 與 rollback：`supabase/phase2/20261226000500_travel_money.sql`／同名 `.rollback.sql` 為 additive 草稿，依序置於 travel／pretrip 之後、Phase 3 之前；更新 upgrade manifest digest 與 C 層 policy fingerprint。撤回先停用票夾寫入並匯出合成驗收證據，再執行本批 rollback，之後才可撤 pretrip／travel。rollback 移除本批付款事件及引用表／RPC／唯一關聯欄位，保留原訂單、舊住宿與已入帳 expense；不把 rollback 當付款撤銷。沒有執行真服務 rollback。

本輪最終驗證：

| 指令 | 實際結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx eslint .` | exit 0；0 errors、5 個既有 `no-img-element` warnings |
| `npm test` | exit 0；712 passed，0 failed，0 skipped |
| `npm run test:db` | exit 0；158 passed，0 failed，0 skipped；含本批 6 個 PGlite 案例 |
| `npm run test:scripts` | exit 0；150 passed，0 failed，0 skipped |
| 指定完整 e2e＋cleanup | 全套單次執行 exit 1：248 passed、2 failed、4 個既有裝置條件 skipped，0 flaky；因 `&&` 首輪未自動 cleanup，保存數字後另行清理成功 |
| 最終 travel 規格手機＋桌面 `--repeat-each=2` | exit 0；20 passed、0 failed、0 skipped；包含修復後失敗案例、首頁當地日期邊界與取消後保留支出 |
| `npm run test:e2e:clean` | exit 0；隔離 E2E snapshots 與測試產物已清理 |
| `git diff --check` | exit 0 |

完整 e2e 兩個失敗為同一個第二乘客測試在桌面／手機上的初始化錯誤：尚在空白頁就切換合成帳號，瀏覽器拒絕 `localStorage`。已先開網站再切換帳號，保留所有私人資料不可見的斷言。最後使用最新隔離快照，對整份 travel 規格各重跑兩次；手機 10/10、桌面 10/10。完整全套只執行一次，不能把首輪 2 failed 記為全套全綠；最終針對性重跑也涵蓋首輪快照之後補入的首頁行前票／當地日期、既有樣式取消確認，以及保留帳務斷言。

實際 e2e 指令：

```bash
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu TRIP_E2E_PROJECTS=travel-mobile,travel-desktop npx playwright test tests/e2e/travel.spec.ts --project=travel-mobile --project=travel-desktop --repeat-each=2 && npm run test:e2e:clean
```

初輪單元測試為 711/712，原因為 R11 的實際頁面載入器缺新增旗標依賴；補上 mock 後原斷言全部保留、712/712 通過。初輪 DB 為 157/158，原因為 C 層 fingerprint 尚未包含新表政策；由完整合成 layer＋本機媒體 fence 重新生成後 158/158 通過，沒有移除既有政策或斷言。

限制與風險：PGlite／mock e2e 不等於 PostgREST＋caller JWT＋兩帳號持久性實測。Docker socket 目前未授權，本輪不嘗試 sudo、變更群組／socket／daemon。完整私人檔案上傳、房型／房間進階分攤、詳細多段交通、離線下載、更正／退款、生命週期完成／封存與跨幣還款不在本批最小 K02 切片；不能據此將完整 B11–B13／K02 或產品正式驗收標完成。

本批異動檔案（34 個；不含使用者未追蹤工具檔案）：

- `app/page.tsx`
- `app/trip/[id]/expense/page.tsx`
- `app/trip/[id]/page.tsx`
- `app/trip/[id]/plan/page.tsx`
- `docs/phases/phase-2/BATCH3_K02_TRAVEL_MONEY.md`
- `features/expenses/api.ts`
- `features/journal/r11.test.ts`
- `features/travel/FixedTimeline.tsx`
- `features/travel/Payments.tsx`
- `features/travel/TodayCard.tsx`
- `features/travel/TravelDetails.tsx`
- `features/travel/TravelForm.tsx`
- `features/travel/WalletPage.tsx`
- `features/travel/api.ts`
- `features/travel/hooks.ts`
- `features/travel/payments.test.ts`
- `features/travel/payments.ts`
- `features/travel/pricing.test.ts`
- `features/travel/pricing.ts`
- `features/travel/types.ts`
- `lib/types.ts`
- `playwright.config.ts`
- `scripts/dev/e2e-servers.mjs`
- `scripts/dev/e2e-servers.test.ts`
- `scripts/local/policies-c.json`
- `scripts/staging/generate-layers.mjs`
- `scripts/staging/staging.test.ts`
- `supabase/phase2/20261226000500_travel_money.rollback.sql`
- `supabase/phase2/20261226000500_travel_money.sql`
- `supabase/staging/upgrade.json`
- `tests/db/batch3-travel-money.test.mjs`
- `tests/e2e/mock.ts`
- `tests/e2e/travel-rpc.ts`
- `tests/e2e/travel.spec.ts`
