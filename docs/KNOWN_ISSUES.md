# 已知問題登記

更新：2026-12-24。保留 Audit §12（歷史本機報告） 的 P0-1…P3-4 ID；severity 與新 roadmap Phase 不同。新增 Phase 0 findings 使用 KI-N*，不將 worker 的 P0-B1 誤當 P0 severity。

「Open」表示尚未解決；「Partial」表示只完成部分措施。以下 production 風險根據 code／歷史文件，正式 DB、grants、RLS 尚未遠端證實；未證實發生外洩。目標期別均為建議，**待使用者與 ChatGPT 確認**。

## Audit 問題

| ID（severity） | 問題 | 狀態 | 證據／Phase 0 更新 | 建議目標 |
|---|---|---|---|---|
| P0-1（P0） | RLS 文件記錄停用；anon key 直連；client 篩選不構成隔離 | Open | STATUS 11/30、lib/supabase/client.ts、features/members/api.ts；mock 跨圈 URL／API 6 expected failures，非正式權限實測 | Phase 1 |
| P0-2（P0） | hard-delete 且 DB／R2 無確認的可還原備份 | Partial | features/*/api.ts；Git bundle 已驗還原；owner DB／R2／Storage 備份與完整性 PASS；R2 sample restore PASS；DB drill 與完整服務還原未驗證，見 KI-N3 | Phase 0→1；soft-delete 排程待定 |
| P1-1（P1） | p2b 放寬名冊／role／binding、漏 wish、刪全部 policies；server 無 session | Open／禁止原樣執行 | legacy-migrations README、lib/supabase/server.ts、Audit §8.5 | Phase 1 |
| P1-2（P1） | 7 handlers 只驗來源；presign 缺授權／大小限制／rate limit | Open | lib/apiGuard.ts、app/api/photos/presign/route.ts | Phase 1 |
| P1-3（P1） | 無多幣別；帳務用暱稱識別 | Open | expense/page.tsx、features/expenses/settle.ts；mock 金額為單位未指定的合成值 | Phase 2／5；Phase 1 決定行前約定 |
| P1-4（P1） | 無 Service Worker／離線 cache／queue | Open | public/manifest.json、lib/query-client.ts | Phase 5；Phase 1 決定備援 |
| P1-5（P1） | next critical、xlsx high 等 audit 公告 | Resolved／本機掃描 | Phase 1.1：Next／config 16.5.3、官方 SheetJS 0.20.3、定向間接相依修補；production 9→0、full 25→0；逐筆路徑與可達性見 Batch 1.1，非未知漏洞保證 | Phase 1.1 |
| P1-6（P1） | 11 月功能缺真實 browser／手機／OAuth 驗收 | Partial | mock E2E 已建；仍缺真機、WebKit、真實服務，見 testing/BASELINE_RESULTS.md | Phase 1 基線→6 驗收 |
| P1-7（P1） | 雲端服務設定、可用性與費用未盤點 | Partial | Vercel commit／入口已確認；Supabase／R2／Google 盤點受阻；plan／usage／Auth／CORS 等未知 | Phase 0→1 |
| P1-8（P1） | R2 public URL 與私有媒體存取 | Mitigated／可用性待修 | owner 2026-12-25：Public Development URL DISABLED、無 custom domain；照片顯示中斷至 hotfix signed URLs 部署 | Phase 1 |
| P2-1（P2） | lint 失敗且掃到 tooling | Resolved／本機驗證 | Phase 1.1：npx eslint . exit 0，0 errors／6 原生圖片 warnings；tooling ignores、無 eslint-disable；舊產品基準 33 errors／8 warnings | Phase 1.1 |
| P2-2（P2） | 多步更新無 transaction、孤兒物件 | Open | usePlanMutations、usePhotoMutations；備份工具不是一致性修復 | Phase 1 評估→3／5 |
| P2-3（P2） | TW 預設、營業時間永久快取／今天語意、無韓國導航 | Open | lib/places.ts、useOpeningHours、useOsrmRoute | Phase 2／5 |
| P2-4（P2） | mobile 照片操作列與 BottomTabs 重疊 | Resolved／mock 驗證 | 共用 BottomTabs 高度 token + safe-area + 間距；Pixel／iPhone 非重疊斷言通過，移除 2 expected failures；真機留待 Phase 6 | Phase 1.1→6 |
| P2-5（P2） | 個人 memo 仍查 trip_members.trip_id，錯誤成空白 | Resolved／mock 驗證 | 移除錯誤 query，memo 重用 useTripMembers 群組解析；三專案 tab 及查詢錯誤重試通過；移除 3 expected failures | Phase 1.1 |
| P2-6（P2） | 共用日記覆寫／切日待存內容可能遺失 | Open | journal/page.tsx、journalApi.upsert | Phase 1 評估→5／6 |
| P2-7（P2） | usePlanData 吞 error | Resolved／unit＋mock | 每個 response error 先 throw；命名 alert／retry 取代空 board；4 unit＋三來源 error→retry E2E；複合 member queries 同步傳遞錯誤 | Phase 1.1 |
| P2-8（P2） | Realtime 覆蓋有限、focus refetch 關閉 | Open | itinerary／expenses／tickets 訂閱與 lib/query-client.ts；不是所有功能同步 | Phase 1 評估→5／6 |
| P2-9（P2） | 缺完整、verified base schema | Partial | 已有 inferred 13-table local baseline，production dump 未取得；不能當作 resolved | Phase 0→1 |
| P2-10（P2） | env 驗證／Node 固定／CI 缺口 | Partial | lib/env + guard 已加但未接 product startup；Node engines／CI 尚缺 | Phase 1 |
| P2-11（P2） | 無分頁、大相簿 DOM、OSRM 並行無上限 | Open | photos/api.ts、StableMasonry、useOsrmRoute | Phase 5；Phase 1 評估風險 |
| P3-1（P3） | 大頁面、CRUD 重複、未接 stores、匯入繞 feature API | Open | plan/page.tsx、itinerary/api.ts、stores、SpreadsheetImport | Phase 1 評估／隨後續功能局部整理 |
| P3-2（P3） | README／STATUS 總覽／DATABASE／註解過時 | Partial | 新文件入口與歷史標示已整理；歷史本文、DATABASE 與 code comments 未全面改寫 | Phase 0→各期維護 |
| P3-3（P3） | Google 清單依賴非官方格式 | Open | lib/googleList.ts；未連線重測 | Phase 3／6 |
| P3-4（P3） | getTransactions 註解與順序貪婪實作不一致 | Open | features/expenses/settle.ts；未排序，不保證最少交易 | Phase 1 評估／5 |

## 新增 Phase 0 findings

| ID（severity） | 問題 | 狀態 | 證據 | 建議目標 |
|---|---|---|---|---|
| KI-N1（P2） | mobile 首頁側欄入口隱藏，BottomTabs 無主題入口 | Resolved／mock 驗證 | 手機首頁顯示原有側欄按鈕，既有 ThemeOptions 可達；兩個 mobile 切換測試通過，移除 P0-B1 expected failures；真機待 Phase 6 | Phase 1.1→6 |
| KI-N2（P1） | local Supabase／Auth／Storage integration 無法驗證 | Partial | owner 已安裝 sudo-only Docker；完整 stack 待 docker group／rootless／sudo-only 決策 | Phase 0→1 |
| KI-N3（P0） | 完整還原能力尚未驗證 | Partial；延伸 P0-2 | owner DB／R2／Storage 備份與完整性 PASS，R2 sample 5 objects PASS；DB synthetic→real drill、完整服務還原與 Auth export decision 待辦 | Phase 0→1 |
| KI-N4（P2） | WSL df 無法反映 D: vhdx host 容量上限 | Guard ready／持續限制 | facts：D: 當時 79.1 GB，vhdx 270.9 GB；低於 50 GB 停止大量寫入，工具採 50 GiB 保留；Phase 0 budget 10 GB | Phase 0 與所有期別 |
| KI-N5（P1） | Mock／PGlite 通過易被誤解為正式隔離或完整手機驗收 | Open／證據範圍已標示 | mock 49 pass／13 expected failures／4 skipped；無實機、WebKit、OAuth、Realtime、CORS 驗證 | Phase 1／6 |
| KI-N6（P1） | Preview 尚無確定的資料與 credentials 分離策略 | Open | production Git integration 已確認；Preview／Protection／plan 未確認 | Phase 1，任何 push／deploy 前決定 |
| KI-N7（P2） | Pixel mock 支出編輯回歸有捲動命中／接近逾時風險 | Open／測試穩定性 | 一次 90 run 在編輯鈕受 BottomTabs／其他卡片攔截時逾時；明確置中後後續通過仍耗 44.5s，接近 45s；未 force、skip 或延長 timeout，未證實真機同樣發生 | Phase 1 後續／6 |

完整測試矩陣見 [Progress](phases/PROGRESS.md)、[Browser baseline](testing/BASELINE_RESULTS.md)；環境見 [ENVIRONMENTS](dev/ENVIRONMENTS.md)。問題結案必須記錄修正與對應實際驗證，expected failure 不是 resolved。新問題依 KI-N 編號遞增，保留舊 ID 與測試標籤對照。

Phase 1.1 修復細節、95 筆 npm via 公告記錄與完整回歸：[Batch 1.1 health](phases/phase-1/BATCH_1_1_HEALTH.md)。Phase 0 基準保留於原報告；P0-1 六個 expected failures 未變更。


## 2026-12-25 addendum — security risk list（owner 回報，worker 未連線）

| ID（severity） | 風險與目前緩解 | 剩餘工作／狀態 |
|---|---|---|
| KI-N8（P0） | Storage legacy PERMISSIVE policies：7 條保留，其中 4 條無條件 TO PUBLIC SELECT／INSERT／UPDATE／DELETE；兩 buckets PRIVATE、storage.objects RLS on，RESTRICTIVE FOR ALL TO anon, authenticated 的 trip_record_emergency_lockdown 以 bucket_id NOT IN ('trip-covers', 'trip-photos') 封鎖 | Mitigated；owner 驗證 anon／authenticated 0 files、admin 4；production write／delete／API 未驗證。取得 storage pg_policies 全欄位清單後在 Phase 1 清理；替代 policies 套用並驗證前保留 lockdown |
| KI-N9（P1） | Data API 已由 owner disabled，應用目前無法正常運作 | 必須保持停用至 hotfix RLS 套用並驗證，由 owner 重新啟用；本機 hotfix 測試不是部署證據 |
| KI-N10（P1） | Realtime DELETE metadata residual：刪除事件 metadata 的殘餘暴露風險 | Open；hotfix 驗證／部署仍需追蹤，不宣稱 RLS 自動消除此風險 |
| KI-N11（P1） | NULL-group／NULL-owner legacy data 需 admin-only | Open／hotfix 隔離測試不等於 production；正式資料與權限遷移待驗證 |
| KI-N12（P1） | 明文 PIN 值仍儲存；已退役為認證因子 | Open；cleanup migration pending，尚未刪除正式資料 |

P1-8 的 R2 公開存取已停用，但照片顯示須等 hotfix signed URLs 部署。DB 2026-12-24 dump、Storage 手動 GPG AES256／SHA-256／原檔比較、R2 2026-12-24/25 全備份與 5-object sample restore 均為 owner-run PASS；詳見 [Backup and recovery](ops/BACKUP_AND_RECOVERY.md)。本次未操作 production、未重跑 owner 的備份或權限檢查。

## 2026-12-25 — batch A 的已知整合缺口

本機 membership／invitation DB 與 typed RPC 層已實作，詳見 [batch A](phases/phase-1/MEMBERSHIP_INVITATIONS.md)。這不等於 A07／A11 全部完成：既有 schema 未分離支出作者、私人票券本人、共用 memo、日記作者與照片上傳者，新旅程對應寫入或讀取暫採拒絕；媒體的 `phase1_media_pending` fence 維持 protected Storage 封鎖，須媒體批次先移除舊全站 admin bypass 並接上文件／同行授權後再 review。摘要封面 null、一般相簿僅索引；Google 顯示名稱／avatar、到期申請狀態持久化、原 UI／cache／Realtime 接線仍待處理。PGlite 的排隊競爭不是獨立 PostgreSQL session 的並行證據。正式 Owner、6 趟 organizer／participants、帳務文字固定 ID 與逐欄 catalog 仍需 Owner 核對，不得直接套用本機 inferred SQL。

## 2026-12-25 — Phase 3 import integration gaps

共用服務與 MOCK UI 本機交付見 [ImportService](ai-import/IMPORT_SERVICE.md)。正式 verified-session authorizer／DB adapter 尚未接通；`NEXT_PUBLIC_FEATURE_AI_IMPORT` 預設 off，開啟仍只用可見標示的 volatile MOCK。DRAFT SQL 僅支援 phase-1 RLS 下的本人 memo 新增；production trips／members 等 DIFF、共享 memo、其餘 kinds／版本／引用、人工清空／鎖定 metadata、receipt API exposure 邊界待處理，SQL fill 明確拒絕。本機 PGlite／MOCK 通過不等於真服務授權／交易／復原驗證。Data API 維持 owner-disabled；本批不授權開啟、套用 SQL 或部署。

## 2026-12-25 — Batch 2 K01 本機驗收邊界

候選／投票／方案已有 additive SQL 與手動 UI，見 [Batch 2 報告](phases/phase-2/BATCH2_K01_PRETRIP.md)。真本機 Supabase／PostgREST／caller JWT 仍 pending Docker socket；不得由 PGlite／mock 推論 K01 integration 完成。固定訂單時間軸引用與衝突、分組重疊、通用 snapshot 復原／候選真匯入撤批次尚未開放；AI import 維持 MOCK。

## Batch 4 本機驗收邊界（2026-12-25）

- **B4-LOCAL／OPEN**：活動／造訪、完成／封存／重開與結清交易已實作隔離合成測試；真本機 PostgREST＋caller JWT＋兩帳號重整／撤權，以及私有 Storage／loopback S3／CORS 尚待 Docker socket 權限。不得透過 sudo 或調整 daemon／socket 繞過。
- **B4-MEDIA／OPEN**：LOCAL ONLY 的 uploader 預約／讀取路徑不改正式 Storage 封鎖；R2 真實簽名、真裝置上傳與跨幣還款仍未驗收。最小實際紀錄的地點鍵不宣稱完成同名分店全球解析。
- 詳細結果、回滾及範圍見 [Batch 4 報告](phases/phase-2/BATCH4_K02_K03_RECORD_ARCHIVE.md)。
