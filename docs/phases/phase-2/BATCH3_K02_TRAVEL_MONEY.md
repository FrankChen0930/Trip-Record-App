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

SQL 與 rollback：`supabase/phase2/20261226000500_travel_money.sql`／同名 `.rollback.sql` 為 additive 草稿，依序置於 travel／pretrip 之後、Phase 3 之前；更新 upgrade manifest digest 與 C 層 policy fingerprint。撤回先停用票夾寫入，再執行本批 fail-closed rollback。保留付款事件、固定引用、FX 目標幣別、`payment_event_id` 唯一關聯與所有 guard，只撤銷兩表寫入權及四個 RPC 的 EXECUTE，保留既有授權範圍內的 SELECT。重新套用本批 forward SQL 才恢復 RPC；不得在保留付款證據時直接接續會刪除其父表的舊 travel rollback，完整退版須另行審查相依性。沒有執行真服務 rollback。

Batch 3 原實作驗證（R14 修正前的歷史證據）：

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


## R14 獨立審查修正（2026-12-25）

依 coordinator 指定的完整 R14 審查，先新增 `tests/db/r14-travel-money.test.mjs`；修正前 **0 passed／14 failed**。八個入口 fence 案例均因未拒絕失敗，FX 案例因缺少目標欄位失敗，生命週期案例因缺少 trigger 拒絕失敗，rollback 案例因付款／引用表消失失敗。再修 SQL，沒有刪除或跳過回歸測試。

| R14 | 修正與規格依據 | 回歸驗證 |
|---|---|---|
| P1 全域停用／維護鎖 | 四個 SECURITY DEFINER RPC 入口皆 `require_operations()`，取得旅程鎖後再次檢查；§2.2 的維護邊界與既有全域 fence | save／members／record／decide 各自測 inactive、maintenance，共 8 例；拒絕後整份訂單、名單、引用、付款、expense 與 trip／booking versions 不變 |
| P1 FX 目標遺失 | 保存 `fx_base_currency`，與 rate／recorded_at 同存；接受（含重試）核對目前結算幣別；base guard 納入所有付款 FX 快照。§4.2、B09：歷史金額不得重解讀 | later／reject 各測 KRW→TWD 付款阻擋 base 變更，再接受沿用原匯率；另以合成 owner fixture 模擬 stale target，拒絕接受且資料不變 |
| P1 rollback 刪證據 | 保留兩表、付款欄位、FK／unique、所有 guard，撤銷四 RPC EXECUTE／表寫入；forward 可重套。§4.2、B09、§5.4：付款事件識別防重、取消不能刪帳 | accept／reject／later 三種事件與 FX、帳務關聯在 rollback→reapply 後完全保留；rollback 期間四 RPC 全拒絕、已入帳 expense 不能刪；重試同事件回同 expense ID、總筆數恰一，later 仍能首次入帳 |
| P2 lifecycle 序列化 | `booking_payment_events`、`travel_timeline_refs` 掛共用 `content_lifecycle_guard`；RPC 先檢查全域 fence，再取得 trip FOR UPDATE，持鎖後再次檢查 fence、生命週期及授權才寫入／回傳；所需子資料列鎖均在 trip 鎖後取得。成員查詢改 VOLATILE 以允許列鎖。§2.3、A10 | completed／archived 各測先付款後關閉保留歷史，再 save／members／record／accept／later／reject 全拒絕且資料不變；測試交易暫授寫權仍由共用 trigger 拒絕付款／引用 UPDATE |

原 Batch 3 rollback 測試由「函式消失」調整為「呼叫權限撤銷」以符合新的保留設計，增加付款內容與唯一關聯完整比對、實際 RPC 拒絕斷言；既有訂單／expense 計數與其他原測試全部保留。針對性 DB 驗證 **20 passed／0 failed／0 skipped**（既有 6＋新增 14）。

本輪異動共 6 檔：本文件、`supabase/phase2/20261226000500_travel_money.sql`、同名 `.rollback.sql`、`supabase/staging/upgrade.json`、`tests/db/batch3-travel-money.test.mjs`、新增 `tests/db/r14-travel-money.test.mjs`。UI／視覺樣式沒有修改。

已重新產生 upgrade manifest 的 forward／rollback SHA-256，保留其原始來源 provenance；離線重建 B／C policy fingerprints，政策內容未變（新增的是 triggers／RPC fence）。

並行驗證限制：已安裝 PGlite 0.6.4 的 README 明列 single user/connection；兩個獨立 PGlite instance 無法對同一交易資料庫提供真正兩 session 交錯。此輪採上述兩種關閉狀態的先後語意測試；未宣稱跨 session 封存競態或並行接受已驗證。Docker socket 尚未授權，因此不啟動 Docker、不用 sudo、不調整群組／socket／daemon，真 PostgreSQL 雙 session 驗收仍待 owner 的隔離環境。

R14 最終檢查依下列順序執行，未與 e2e 並行：

| 指令 | 實際結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx eslint .` | exit 0；0 errors、5 個既有 `no-img-element` warnings |
| `npm test` | exit 0；714 passed、0 failed、0 skipped |
| `npm run test:db` | exit 0；177 passed、0 failed、0 skipped，含 R14 新增 14 例 |
| `npm run test:scripts` | exit 0；150 passed、0 failed、0 skipped |
| 下列指定 e2e（僅單次，retries 0） | exit 0；14 passed、0 failed、0 skipped、0 flaky（travel 桌面 5＋手機 5、currency 手機 1、旗標關閉三裝置 3） |
| `npm run test:e2e:clean` | exit 0；隔離 snapshots 與 Playwright 測試產物已清理；重產的既有截圖已還原 |
| `git diff --check` | exit 0 |

本輪完整 e2e 指令（只啟動會使用的三份隔離伺服器快照；包含 Batch 3 的付款／結算流程與旅行旗標關閉規格）：

```bash
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu TRIP_E2E_PROJECTS=desktop-chromium,mobile-pixel,mobile-iphone,travel-desktop,travel-mobile,currency-mobile npx playwright test tests/e2e/travel.spec.ts tests/e2e/multi-currency.spec.ts tests/e2e/travel-disabled.spec.ts
npm run test:e2e:clean
```

本輪僅使用合成資料與離線 DB／隔離 mock e2e；沒有讀取真實環境檔、憑證、私人備份或既有瀏覽器資料，沒有連線 production Supabase／R2／Google／Vercel。未執行真 Supabase/PostgREST＋caller JWT 驗收、雙 session 競態或正式 rollback；原因如上，不以 mock 綠燈替代真服務證據。所有修改保留未提交，未操作使用者未追蹤工具檔案。
