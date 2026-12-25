# Batch 4：K02 → K03 實際紀錄與封存

狀態：**LOCALLY TESTED**（本批最小切片）；僅隔離合成資料。**真本機 Supabase 待 owner 授予 Docker socket 權限**，不使用 sudo、不調整群組／socket／daemon。工作留未提交；未讀真實環境檔、憑證、私人備份或私人瀏覽器資料，未連線正式 Supabase／R2／Google／Vercel。

## 範圍與規格決策

本批依使用者指定的 P38 §2 步驟 19–24／§3 Batch 4，交付最小 K02→K03 切片；產品規格 [Trip Record Phase 1/2](../../spec/Trip_Record_Phase_1_2_Spec.md) 為準。

- **B04、§3.3、§4.3**：活動預設全員參與。`activity_participation` 只保存本人「我不去」與分組覆寫；不同成員可各走不同活動。同一人的明確起訖時間重疊才警告；缺時間不補造時長。分組以活動上的文字標籤呈現，不新增全站身分組。各成員分別確認本人當日紀錄，主辦人沒有替他人造訪或評分的權限。
- **B04／B05、§4.3**：`actual_visits` 保存本人實際日期、地點快照、來源穩定鍵與私人評價，與原行程／方案分開。日確認只取正式方案／既有無方案項目，不將未採用 A/B 方案算成足跡；本人明確略過後重按會移除未更正的自動紀錄，保留已更正的個人紀錄。日確認 RPC 以旅程＋本人＋行程 ID 唯一約束防重；個人更正不被重試覆寫。臨時站以 client UUID 重試，無 GPS 也可手動補登及更正日期。每處地點／造訪次數分開統計。私人評價與造訪只供本人讀取；首頁足跡改讀實際造訪，旗標關閉時不以排程冒充足跡。
- **A10、§2.3**：補上 `wrap_up`（整理中），起點／終點 IANA 時區由主辦人以 CAS RPC 設定。規劃中→旅行中→整理中由日期計算，讀取時以 `refresh` 交易持久化；手動狀態優先，不被日期切換重設。主辦人透過單一 RPC 完成→封存→重開至整理中，必填原因並檢查 expected version；狀態事件、一般 audit 與版本在同一交易。完成後禁止行程／共同帳務寫入，允許新增照片／日記；封存共用內容唯讀，既有隱私縮減及撤權能力保留。
- **K03、§4.2**：結清以 `app_settle_transfer` 原子寫入 expense 與 audit，固定成員 ID、整數 minor units、穩定 settlement key；錯誤整筆回滾。本人能記錄自己的還款，各幣別獨立顯示餘額與結清路徑；新 membership 路徑不開跨幣還款。completed／archived 禁止新增結清款，須明確重開。
- **A10／K03、本機照片**：`scripts/local/media.sql` 為 **LOCAL ONLY**，不進 upgrade 正式草稿 manifest。保留原 Storage 全域封鎖及 `trip-photos-local` 私有 fence。伺服器僅在既有 guard 確認 loopback S3 override／私有 bucket 後，呼叫 caller-scoped 預約 RPC，物件鍵含 trip/day/uploader/UUID；photo INSERT trigger 再核對預約擁有者／旅程／日。讀取由既有 RLS 可見 photo ID＋trip qualification 簽發私人網址。僅本機合成圖片；**R2 真實簽名 NOT VERIFIED**。
- **旗標與外觀**：新實際紀錄／狀態 UI 受既有 membership 旗標控制，沿用 `components/ui`、CSS tokens 與 BottomTabs；既有 travel／currency 旗標及預設值保留，不開 Realtime 或其他尚未接通能力。

## 驗證結果

所有測試依序執行；e2e 沒有與 DB／ESLint／typecheck 並行。PGlite、route unit 及 mock e2e 均不代表 PostgREST＋caller JWT＋兩帳號持久化或真實裝置驗收。

| 指令 | 實際結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx eslint .` | exit 0；0 errors／5 個既有 `no-img-element` warnings |
| `npx eslint features/expenses/hooks/useExpenseMutations.ts` | exit 0；重試鍵 reset 修正無診斷 |
| `npx eslint features/records/DailyRecord.tsx scripts/staging/staging.test.ts` | exit 0；最後的 checkbox／manifest 斷言修改無診斷 |
| `npm test` | exit 0；719 passed／0 failed／0 skipped |
| `npm run test:db` | exit 0；184 passed／0 failed／0 skipped；本批 7 個 PGlite 案例 |
| `npm run test:scripts` | exit 0；150 passed／0 failed／0 skipped |
| 指定完整 e2e（僅一次） | exit 1；255 passed／1 failed／4 個既有裝置條件 skipped；0 flaky |
| `npm run test:e2e:clean` | exit 0；首輪因 `&&` 未自動執行，記錄結果後另行清理成功 |
| 失敗 records 規格 `--repeat-each=2` | exit 0；2 passed／0 failed／0 skipped；每次含桌面 1280×900 與手機 390×844 |
| 重跑後 `npm run test:e2e:clean` | exit 0；隔離快照與測試產物已清理 |
| `git diff --check` | exit 0 |

初輪 unit 為 707/716（9 failed）：新增 local-stack signer 判斷尚未納入實際路由的測試載入器；補齊載入器並增加兩個 LOCAL ONLY 簽發案例後 718/718。初輪 DB 為 181/183（2 failed）：修正舊旅程明確共編資格與草稿重套，增加時區／全域停用與正式方案篩選案例後 184/184。腳本初輪 149/150：manifest 固定數量／索引仍是前一批；同步新增第 13 個檔案、明確路徑及三份 rollback 的順序斷言後 150/150。原有測試未刪除、未新增 skip，manifest 斷言覆蓋範圍擴大。

完整 e2e 唯一失敗在新 records 案例：「我不去」為受控 checkbox，等待遠端回應才更新，加上延後讀取 event target，導致點擊後被 React 還原。修正為同步擷取值與本地樂觀顯示，成功後刷新，失敗後重新載入還原；保留原本 `check()` 與略過站不產生造訪的斷言。照片案例改用既有合成 PNG 的 mock presign＋PUT 路徑，驗證實際 photo metadata 新增，沒有外部圖片請求。另將紀錄錯誤對應成繁中訊息，避免將資料庫原始診斷顯示在 UI。

完整 e2e 實際命令（輸出暫存於受控 `/tmp`，不納入 Git）：

```bash
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e > /tmp/batch4-e2e.log 2>&1 && npm run test:e2e:clean > /tmp/batch4-e2e-clean.log 2>&1
```


首輪因 `&&` 在失敗後停止，另行執行 `npm run test:e2e:clean`（exit 0）。失敗規格使用新的隔離快照，實際重跑命令如下：

```bash
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu TRIP_E2E_PROJECTS=phase1-management npx playwright test tests/e2e/records.spec.ts --project=phase1-management --repeat-each=2 > /tmp/batch4-e2e-repeat.log 2>&1 && npm run test:e2e:clean > /tmp/batch4-e2e-repeat-clean.log 2>&1
```

完整全套僅執行一次，不能記為全套全綠。最終修正後 records 重跑兩次皆通過；新增錯誤訊息案例後 unit 為 719/719，typecheck 與上述 ESLint 檢查亦通過。沒有新增 expected failure／skip，四個 skip 均是既有裝置條件。測試自動更新的三張既有截圖已還原為執行前的 Git 版本；沒有保留額外二進位產物。

## R15 獨立審查修正（本輪；未提交）

依完整 R15 報告逐項先補回歸再修正。初始 focused RED：DB 20 passed／4 failed（座標遺失、預約缺第二次權限檢查、封存新增同行者、活動 FK 衝突），settlement unit 4 passed／1 failed（傳回暱稱而非 UUID）。測試 fixture 的邀請模式輸入先校正為既有合法的指定信箱模式；此 fixture 建立失敗不計作產品回歸證據。修正後 focused DB 25/25、settlement unit 5/5 通過。

| R15 | 修正及規格依據 | 回歸驗證 |
|---|---|---|
| 1 座標遭清除 | §3.3、§4.3、B04/B05：`app_save_visit` 省略座標時保留既有值；明確清除使用 `p_clear_coordinates=true`。client 未提供 coordinates 不傳座標欄位，傳入 `{lat:null,lng:null}` 才明確清除。舊七參數簽章移除，使用帶預設第八參數的新簽章，避免 PostgREST 多載歧義。 | 真 RPC 更正日期／評價後仍為 `(37,127)`，足跡座標查詢仍含該筆；日確認重試只保留一筆；明確清除則為 NULL。瀏覽器案例同步驗證更正時沒有遺失座標。 |
| 2 參與 FK 擋刪除 | §4.3、B02/B04：參與覆寫 FK 改為 `ON DELETE CASCADE`，跟活動刪除／unplace 同交易；`actual_visits` 仍 `ON DELETE SET NULL`，保存獨立快照。 | 分組→確認→我不去後分別執行 unplace 與直接 DELETE，覆寫清空；候選、投票、私人備註、清單資料逐列相同；造訪只解除 itinerary 引用，其餘逐欄相同。 |
| 3 membership=1／multi-currency=0 結清 | §4.2、K03：固定 ID 正規化改由 membership 或 multi-currency 任一開啟決定；舊台幣 balances 在 membership 下把暱稱／UUID 都解析成固定 ID，結清路徑直接給 RPC UUID。表單、複製與個人帳本也使用同一身分鍵；畫面繼續顯示暱稱，本人只能操作自己的還款。名冊未完成不提早計算，身分不明時只在結算卡顯示繁中錯誤並停止結算，仍可讀帳與新增／編輯支出。 | unit 比對 UUID 結清路徑及新舊混合帳務餘額；DB 以真 RPC 寫入、相同 key 重試、重讀餘額零且僅一筆還款。新增 browser 案例驗證此旗標組合的 UUID payload 與 reload 後平清。 |
| 4 本機照片等待鎖 | A10、§2.3：`app_local_reserve_photo` 取得旅程 share lock 後再次 `require_operations()`，仍僅 LOCAL ONLY。 | 確定性插入全域停用切換：第一次檢查通過後關閉 operations，第二次應拒絕，沒有預約資料；另斷言第二次檢查位於 lock 後。既有 `lib/serverRoutes.test.ts` 的 LOCAL ONLY denied reservation 案例也通過，403 且 signer/serviceCalls=0。PGlite 不代表真 PostgreSQL 多連線等待／簽名驗收。 |
| 5 既有同行資格缺口 | §2.2–2.3、A03/A10：`trip_participants` 的 INSERT／資格對象改動以 trigger 在 trip lock 內重驗 operations 與 lifecycle；completed／archived 拒絕，須有原因重開。不依賴尚未加入者的讀取權來判定狀態；移除資格／縮減分享仍可執行。 | 封存時 direct RPC、指定信箱接受、快速 trip／group_trip 接受及 review 批准皆拒絕；used_count、receipts、申請狀態與群組資格不發生部分提交。移除與取消分享可成功，重開後 direct add 與接受邀請成功。 |
| 6 測試偏弱 | §6.5、A10、K03：保留原 helper matrix 並加真資料及實際操作，未刪除／skip／放寬既有斷言。 | 封存矩陣對 13 表執行 INSERT／UPDATE／DELETE，驗證拒絕或 RLS 零列且逐列不變；另呼叫 confirm／participation／save／settle／pretrip／photo RPC。plan apply 測試先建立實際造訪，再比對失敗回滾與四次方案切換後完整造訪列。 |

重新產生 staging layer／provenance manifests 及 local policy fingerprints；後者因 policies 未變，輸出無差異。僅離線 PGlite；不套用正式 SQL。新增 participant guard 在本批 rollback 後保留封存限制；既有 fail-closed helper 與資料保留策略不變。

本輪指定檢查依序執行，e2e 未與 typecheck／ESLint／DB 並行。前節為前一輪 Batch 4 的歷史結果，不能當成本輪結果。

| 本輪命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0；完整 e2e 後 UI 修正重跑亦 exit 0 |
| `npx eslint .` | exit 0；0 errors／5 個既有 no-img-element warnings；UI 修正後重跑亦 exit 0 |
| `npx eslint tests/e2e/records.spec.ts tests/e2e/records-rpc.ts` | exit 0；完整 e2e 前最後的 fixture 變更無診斷 |
| `npm test` | exit 0；720 passed／0 failed／0 skipped；UI 修正後重跑亦 720/720、exit 0 |
| `npm run test:db` | exit 0；188 passed／0 failed／0 skipped |
| `npm run test:scripts` | exit 0；150 passed／0 failed／0 skipped |
| 指定完整 e2e（本輪僅一次） | exit 1；254 passed／3 failed／4 個既有裝置條件 skipped；0 flaky |
| `npm run test:e2e:clean` | exit 0；首輪失敗使原命令的 `&&` 未執行清理，記錄後另行執行成功 |
| 兩個失敗規格 `--repeat-each=2` | exit 0；44 passed／0 failed／0 skipped（兩檔全部案例各兩次） |
| 重跑後 `npm run test:e2e:clean` | exit 0；隔離快照與測試產物已清理 |
| `node --test --test-isolation=none tests/db/batch4-records-archive.test.mjs` | exit 0；最後將隱私撤權 fixture 改為已分享→未分享後，10 passed／0 failed／0 skipped |
| `npx eslint tests/db/batch4-records-archive.test.mjs` | exit 0；0 errors／0 warnings |
| `git diff --check` | exit 0 |

完整 e2e 的兩個 Batch 1 cross_group／one_off 同行者案例發現本輪新加的身分不明錯誤被放在整頁 early return，擋住原本可用的支出新增 FAB。已將錯誤移到結算卡內：身分不明時拒絕不可靠的結算，但帳本、編輯及未綁定分帳名單仍可使用；保留兩個既有測試的全部斷言，沒有修改其 fixture。

第三個失敗為本輪 records 座標回歸檢查：mock 的日確認資料缺少真 SQL 已有的 `itinerary_id`，導致找不到來源活動；補上 mock 欄位以符合 SQL。座標案例會顯示地圖，僅對 exact OSM tile URL 回應合成 PNG，不發出外部連線；其餘 network guard 與 `blocked=[]` 斷言保留。新的 membership=1／multi-currency=0 瀏覽器清帳案例首輪即通過。

實際完整與重跑命令（log 為受控 `/tmp`，不進 Git）：

```bash
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e > /tmp/r15-e2e.log 2>&1 && npm run test:e2e:clean > /tmp/r15-e2e-clean.log 2>&1
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu TRIP_E2E_PROJECTS=phase1-management npx playwright test tests/e2e/phase1-management.spec.ts tests/e2e/records.spec.ts --project=phase1-management --repeat-each=2 > /tmp/r15-e2e-repeat.log 2>&1 && npm run test:e2e:clean > /tmp/r15-e2e-repeat-clean.log 2>&1
```

完整全套不能記為全綠；失敗修正後的限定重跑 44/44 通過，涵蓋兩輪既有同行者、桌面／手機紀錄更正與結清重讀。沒有新增 skip、expected failure 或放寬等待上限。最後隱私撤權回歸明確先設為已分享，再於 archived 真正取消分享並斷言 false，10/10 通過。測試自動覆寫的三張既有截圖已還原為執行前 HEAD 的內容；沒有保留二進位產物。清理後 D: available 為 80,270,544,896 bytes，高於 50 GB 停止線。

本輪異動 15 檔（下方 39 檔清單屬前一輪）：

- Client：`app/trip/[id]/expense/page.tsx`、`features/expenses/settle.ts`、`features/records/api.ts`。
- SQL：`supabase/phase2/20261226000600_records_archive.sql`、`scripts/local/media.sql`。
- 回歸：`features/expenses/settle.test.ts`、`tests/db/batch4-records-archive.test.mjs`、`tests/db/pretrip.test.mjs`、`tests/e2e/records-rpc.ts`、`tests/e2e/records.spec.ts`。
- Manifests：`supabase/staging/legacy_baseline.json`、`supabase/staging/hotfix_baseline.json`、`supabase/staging/upgrade.json`、`supabase/staging/provenance.json`。
- 文件：本報告 `docs/phases/phase-2/BATCH4_K02_K03_RECORD_ARCHIVE.md`。


## 回滾與重套

`20261226000600_records_archive.rollback.sql` 保留實際造訪、私人更正、分組、狀態原因／audit、結清款與唯一鍵；撤銷新寫入 RPC，將共用內容／帳務寫入 helper 固定拒絕，不恢復任何 legacy ACL。upgrade manifest 將本批 rollback 排在 Batch 3／2 之前。前向草稿可重套，保留既有資料；所有正式 SQL 仍需 coordinator／owner 獨立審查與授權。

`media.rollback.sql` 僅撤銷本機預約 RPC，保留私有 bucket fence、photo metadata 及預約資料。程式回復由 coordinator 選擇本批檔案的 diff；沒有自動 Git 操作或正式 rollback。

## 邊界與待驗收

- Docker socket 未授權，未啟動真本機 Supabase／Auth／Storage／S3，未以兩個真本機 caller JWT 驗證重整持久化、撤權及 CORS；由 owner 授權 socket 後依 guarded local scripts 驗收。
- 手機測試為 Chromium viewport／既有模擬裝置；不等於實機、WebKit、跨日長時間使用或真服務並行競爭。GPS 拒絕採合成 browser double。
- 最小地點鍵使用本次地點名稱正規化；同名分店的全球地點解析、完整歷史快照治理、跨幣還款、完整私人文件／影片能力仍不在這條切片。不得據此宣告整體 B01–B13、K01–K03 或正式產品完成。
- 本輪所有例子只含合成成員、demo ID 與 `example.test`。D: 可用空間在執行前為 80,236,994,560 bytes，高於 50 GiB 保留線。

## 異動檔案

共 39 個檔案；不含未觸碰的使用者工具檔案。

- `app/api/photos/presign/route.ts`
- `app/trip/[id]/expense/page.tsx`
- `app/trip/[id]/page.tsx`
- `app/trip/[id]/photos/page.tsx`
- `docs/KNOWN_ISSUES.md`
- `docs/decisions/HUMAN_DECISION_LOG.md`
- `docs/phases/PROGRESS.md`
- `docs/phases/phase-2/BATCH4_K02_K03_RECORD_ARCHIVE.md`
- `features/expenses/CurrencyPanel.tsx`
- `features/expenses/api.ts`
- `features/expenses/hooks/useExpenseMutations.ts`
- `features/itinerary/components/DayTimeline.tsx`
- `features/itinerary/components/TicketProgress.tsx`
- `features/itinerary/components/TimelineStop.tsx`
- `features/management/TripSettings.tsx`
- `features/photos/components/StableMasonry.tsx`
- `features/records/DailyRecord.tsx`
- `features/records/LifecycleControls.tsx`
- `features/records/api.ts`
- `features/records/hooks.ts`
- `features/records/model.test.ts`
- `features/records/model.ts`
- `features/trips/api.ts`
- `lib/r2.ts`
- `lib/server/repository.ts`
- `lib/serverRoutes.test.ts`
- `scripts/dev/e2e-servers.mjs`
- `scripts/local/media.rollback.sql`
- `scripts/local/media.sql`
- `scripts/local/policies-c.json`
- `scripts/staging/generate-layers.mjs`
- `scripts/staging/staging.test.ts`
- `supabase/phase2/20261226000600_records_archive.rollback.sql`
- `supabase/phase2/20261226000600_records_archive.sql`
- `supabase/staging/upgrade.json`
- `tests/db/batch4-records-archive.test.mjs`
- `tests/e2e/mock.ts`
- `tests/e2e/records-rpc.ts`
- `tests/e2e/records.spec.ts`
