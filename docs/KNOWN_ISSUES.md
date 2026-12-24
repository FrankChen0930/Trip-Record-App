# 已知問題登記

更新：2026-12-24。保留 [Audit §12](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_PROJECT_AUDIT.md) 的 P0-1…P3-4 ID；severity 與新 roadmap Phase 不同。新增 Phase 0 findings 使用 KI-N*，不將 worker 的 P0-B1 誤當 P0 severity。

「Open」表示尚未解決；「Partial」表示只完成部分措施。以下 production 風險根據 code／歷史文件，正式 DB、grants、RLS 尚未遠端證實；未證實發生外洩。目標期別均為建議，**待使用者與 ChatGPT 確認**。

## Audit 問題

| ID（severity） | 問題 | 狀態 | 證據／Phase 0 更新 | 建議目標 |
|---|---|---|---|---|
| P0-1（P0） | RLS 文件記錄停用；anon key 直連；client 篩選不構成隔離 | Open | STATUS 11/30、lib/supabase/client.ts、features/members/api.ts；mock 跨圈 URL／API 6 expected failures，非正式權限實測 | Phase 1 |
| P0-2（P0） | hard-delete 且 DB／R2 無確認的可還原備份 | Partial | features/*/api.ts；Git bundle 已驗還原；DB／R2／Storage 僅工具就緒，未備份／還原，見 KI-N3 | Phase 0→1；soft-delete 排程待定 |
| P1-1（P1） | p2b 放寬名冊／role／binding、漏 wish、刪全部 policies；server 無 session | Open／禁止原樣執行 | legacy-migrations README、lib/supabase/server.ts、Audit §8.5 | Phase 1 |
| P1-2（P1） | 7 handlers 只驗來源；presign 缺授權／大小限制／rate limit | Open | lib/apiGuard.ts、app/api/photos/presign/route.ts | Phase 1 |
| P1-3（P1） | 無多幣別；帳務用暱稱識別 | Open | expense/page.tsx、features/expenses/settle.ts；mock 金額為單位未指定的合成值 | Phase 2／5；Phase 1 決定行前約定 |
| P1-4（P1） | 無 Service Worker／離線 cache／queue | Open | public/manifest.json、lib/query-client.ts | Phase 5；Phase 1 決定備援 |
| P1-5（P1） | next critical、xlsx high 等 audit 公告 | Open | facts：production audit 9（2 moderate／6 high／1 critical）；full audit 25、2 critical，含既有 cross-spawn chain；未逐條評估可利用性 | Phase 1 |
| P1-6（P1） | 11 月功能缺真實 browser／手機／OAuth 驗收 | Partial | mock E2E 已建；仍缺真機、WebKit、真實服務，見 testing/BASELINE_RESULTS.md | Phase 1 基線→6 驗收 |
| P1-7（P1） | 雲端服務設定、可用性與費用未盤點 | Partial | Vercel commit／入口已確認；Supabase／R2／Google 盤點受阻；plan／usage／Auth／CORS 等未知 | Phase 0→1 |
| P1-8（P1） | 公開 R2 URL 不受 DB 權限保護 | Open／歷史暫留決策 | features/photos/api.ts；2026-11-29 決定暫用 r2.dev，不代表已接受全部未來隱私風險 | Phase 1 決策；執行期別待定 |
| P2-1（P2） | lint 失敗且掃到 tooling | Open | facts：170 problems，71 errors／99 warnings；產品 33 errors／8 warnings；新 Phase 0 files 0 problems | Phase 1 |
| P2-2（P2） | 多步更新無 transaction、孤兒物件 | Open | usePlanMutations、usePhotoMutations；備份工具不是一致性修復 | Phase 1 評估→3／5 |
| P2-3（P2） | TW 預設、營業時間永久快取／今天語意、無韓國導航 | Open | lib/places.ts、useOpeningHours、useOsrmRoute | Phase 2／5 |
| P2-4（P2） | mobile 照片操作列與 BottomTabs 重疊 | Open／mock 重現 | mock 2 expected failures；非真機幾何驗收 | Phase 1 局部 UI 修正→6 |
| P2-5（P2） | 個人 memo 仍查 trip_members.trip_id，錯誤成空白 | Open／mock 重現 | features/memo/api.ts；baseline 不虛構此欄；3 expected failures | Phase 1 |
| P2-6（P2） | 共用日記覆寫／切日待存內容可能遺失 | Open | journal/page.tsx、journalApi.upsert | Phase 1 評估→5／6 |
| P2-7（P2） | usePlanData 吞 error | Open | features/plan/hooks/usePlanData.ts | Phase 1 |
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
| KI-N1（P2） | mobile 首頁側欄入口隱藏，BottomTabs 無主題入口 | Open／mock 重現 | Browser baseline 2 expected failures；舊測試標籤 P0-B1；成員頁主題切換可用 | Phase 1 小修→6 |
| KI-N2（P1） | 缺 Docker，local Supabase／Auth／Storage integration 無法驗證 | Blocked | facts、ENVIRONMENTS；9 integration cases skipped | Phase 0→1 |
| KI-N3（P0） | 真實資料備份與還原未執行，不能以工具測試代替 | Blocked；延伸 P0-2 | 缺 pg_dump／專用 DB 與 Storage credentials；passphrase 未建立；Git restore 不能復原 DB／媒體 | Phase 0→1 |
| KI-N4（P2） | WSL df 無法反映 D: vhdx host 容量上限 | Guard ready／持續限制 | facts：D: 當時 79.1 GB，vhdx 270.9 GB；低於 50 GB 停止大量寫入，工具採 50 GiB 保留；Phase 0 budget 10 GB | Phase 0 與所有期別 |
| KI-N5（P1） | Mock／PGlite 通過易被誤解為正式隔離或完整手機驗收 | Open／證據範圍已標示 | mock 49 pass／13 expected failures／4 skipped；無實機、WebKit、OAuth、Realtime、CORS 驗證 | Phase 1／6 |
| KI-N6（P1） | Preview 尚無確定的資料與 credentials 分離策略 | Open | production Git integration 已確認；Preview／Protection／plan 未確認 | Phase 1，任何 push／deploy 前決定 |

完整測試矩陣見 [Progress](phases/PROGRESS.md)、[Browser baseline](testing/BASELINE_RESULTS.md)；環境見 [ENVIRONMENTS](dev/ENVIRONMENTS.md)。問題結案必須記錄修正與對應實際驗證，expected failure 不是 resolved。新問題依 KI-N 編號遞增，保留舊 ID 與測試標籤對照。
