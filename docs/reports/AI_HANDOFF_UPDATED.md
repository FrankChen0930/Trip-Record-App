# 給 ChatGPT 的獨立交接摘要

> **2026-12-25 更新（Plan B）：** 雲端 Trip Record Staging（原方案 A）已取消。整合驗收改用 WSL Docker + Supabase CLI 本機環境，見 [LOCAL_SUPABASE_RUNBOOK](../ops/LOCAL_SUPABASE_RUNBOOK.md)。本文其餘雲端 staging 內容保留作為歷史參考，不再是待辦。

日期：2026-12-25，下午最終 facts。本文件可單獨交給沒有 repo 存取權的 ChatGPT；數字由 coordinator 已驗證事實轉錄。本次文件整理沒有操作雲端、讀取憑證、提交、推送、合併或部署。

Trip Record 是私人邀請制旅行規劃／紀錄 app，使用 Next.js App Router、React、TypeScript、Supabase Auth/PostgreSQL、R2、Vercel；已有行程看板、分帳、相簿、筆記等。繁中 UI 保持 sky／postcard／aurora 三主題、components/ui／CSS tokens、手機 BottomTabs。首次目標情境是 2027 年 1 月中旬韓國行，真實旅程細節不能猜。

官方規格為 `docs/spec/Trip_Record_Phase_1_2_Spec.md`。平台 Owner、群組管理員、主辦人、同行者與旁觀者是不同資格；Owner 平常也不是私人資料 bypass。新入群者可看群組分享歷史，不能因此取得歷史帳務／票券／編輯權。AI 安全新增與客觀補空可依授權進行，正式安排先預覽確認、非空衝突交人；個人偏好另授權；撤銷不能覆蓋後續工作。這些已定案，不重新設計。

## 正式環境現況

PRODUCTION VERIFIED（Owner 唯讀回報）：main／origin/main／正式基準 `c3c6686` 未動；Data API OFF、Storage emergency lockdown 保留、R2 public delivery OFF。未套任何本輪 hotfix／Phase SQL、未部署。Data API OFF 不代表 Auth／Storage／Realtime 全停：`public.trip_itinerary` 仍在 supabase_realtime 且當時 RLS disabled，urgent drop 尚待 Owner 在 SQL Editor 套用。

P0-1 已完成：八表 81 欄／18 constraints／10 indexes metadata，本機 baseline 已 reconciliation，R11 記憶體比較相等；另五表只有 fingerprint，不證明 defaults／完整 constraints／ACL。P0-2 與六 legacy anon policies inventory 已完成。members 5（2 bound／3 unbound）、active admins 1／unbound admins 0；trips 6／without group 0；duplicate user/email/ticket pairs 0。私人 metadata 不放公開 repo。

Reconcile v2 已完成：543 rows 全有 objects、unsafe／prefix mismatch／shared／duplicate／missing／orphan 類 counts 為 0，影片 8/8。543 筆均 is_storage=true，會走授權後的 `/api/photos/urls` 簽 storage_path（15 分鐘），無舊 public URL fallback。程式路徑涵蓋不代表真顯示：**display NOT VERIFIED／NOT TESTED**，需 signing credentials 與真 staging／正式驗收。

## 今天改變了什麼與 hotfix 狀態

IMPLEMENTED / LOCALLY TESTED：RC8 修復跨帳號 journal timer、草稿與儲存順序、Plan error、手機 BottomTabs 遮擋、票券不存在 UNIQUE 的 upsert 問題；校正 baseline、加六 anon policy 精確 cleanup、安全 rollback、urgent Realtime script、ticket index draft、UUID ACL pre/postcheck。R11 無 Critical/High，三 Medium draft integrity 已修，H14 重複 mock browser 162 passed。

RC8 candidate＝`hotfix/1.0-security @ 0925902`＋未提交 diff（facts 時 48 entries）；rc7 tag `9b5789c` 未變，無 rc8 tag。本輪不 commit，Owner／coordinator 須先決定固定 SHA／tag，再 staging。integration 為 `feat/korea-upgrade-phase-1 @ fb1af82`＋約 152 entries 未提交工作，不是 hotfix 發布來源。`779ad84→fb1af82` 與 `9b5789c→0925902` 是 docs-only。

**BLOCKED／NO-GO**：urgent Realtime、固定候選、真 staging 16 項驗收、切換前 fresh preflight／UUID schema/EXECUTE／Storage release guards、Vercel signing env、storage switchover 與 caller/postcheck、真手機均仍有未完成 gate。rollback 預設 fail-closed，不可回退後重開 anon；hotfix 保留歷史群組共編，不代表 Phase 1 新私密權限。

Build 更正：乾淨隔離 rc7 會在 `tests/e2e/mock.ts:37` TS18048 失敗，先前 rc7 build pass 不可重現；協調者已以 test-only optional chaining 修復，完整 tsconfig tsc／isolated hotfix build exit 0。

## Phase 1／2／3 狀態矩陣

| 階段 | 狀態 | 已交付 | 未接通／未驗收 |
|---|---|---|---|
| Phase 1 | IMPLEMENTED / LOCALLY TESTED；INTEGRATION TESTED／PRODUCTION VERIFIED 未成立 | 成員／邀請／管理 UI、server context／authz／caller-JWT repository、hotfix guard delegation、add-existing-member、R10 Owner-only triage、用量計算 | SQL drafts、真 JWT/RLS/多 session、可信作者/lifecycle；Owner maintenance UI stub、人類再驗證通道；未知容量只警告 |
| Phase 2 | IMPLEMENTED / LOCALLY TESTED（既有交付）；真服務 NOT TESTED | 地點／投票／足跡等 domain、匯入契約、多幣別與 travel bookings 模擬畫面／DB | 不能將 domain 測試當完整產品接線；舊費用 text identity／幣別、同行資格／lifecycle、文件上傳與離線仍需相關驗收 |
| Phase 3 | IMPLEMENTED / LOCALLY TESTED（新交付）；真服務 BLOCKED | ImportService ports、6 類分類、direct/preview/mixed/atomic、hash 確認、idempotency／receipts／安全 undo、flag 下 MOCK UI、受保護 ledger draft | 真 server authorizer／DB adapter 未接、SQL 僅 own memo subset、CSV/Excel 未改接、完整方案／持久化未完成 |

R10 已修：legacy triage Owner-only；ledger 無 client 直接 DML；分次確認改逐項狀態；MOCK caps／TTL／rate limit。維護是 stub，size unknown 不是 0；正式產品只有用量警告，不能加硬 quota。Remote MCP／OAuth／tools 尚未接，不能承諾 ChatGPT 帳號可直接連 app。

最終測試均 LOCAL：integration typecheck exit 0、lint 0 errors／5 warnings、696 unit／108 PGlite DB／141 scripts、verify:isolation exit 0、235 mock e2e passed／4 skipped／0 failed；isolated build exit 0。hotfix 247 unit／54 DB／18 scripts、182 mock e2e passed／4 skipped／0 failed，lint 30 既有 errors／6 warnings；audit prod dependencies 兩樹皆 0 vulnerabilities。沒有真 Supabase／Google／R2／Vercel integration 或真手機，產品不能標 INTEGRATION TESTED／PRODUCTION VERIFIED。

## Staging 與韓國規劃現在怎麼用

Owner 選 option A：先 pause PersonalOS、不 delete，再建 Free `Trip Record Staging`。官方 Supabase pause 文件 2026-12-25 已核實最多 1 年內恢復；手動／自動差別與 active project 額度未在該頁說明，須 Owner Dashboard 確認。細節在 owner 私有位置的 PERSONALOS_PAUSE_RECOVERY_CHECKLIST.md。

Staging tooling 已 IMPLEMENTED / LOCALLY TESTED，尚未建立雲端資源：A 重現 legacy（隔離、API OFF）、B hotfix、C 才加 Phase 1/2/3；SHA256 manifests、target/ref guards、合成 seed、reset/health 已備。hotfix 固定 SHA＋受保護 Vercel Preview，Preview branch env 全指 staging，獨立 Google test client／精確 callback；可選獨立 R2 bucket，但不建就不能過媒體 gate。16 項真驗收仍 NOT TESTED／BLOCKED，B/C 不混用；不複製正式資料／憑證。

今天韓國規劃可先讓 Owner 提供 `docs/ai-import/CHATGPT_IMPORT_GUIDE.md`＋Schema／範例給 ChatGPT，產生契約 1.0 JSON（實際 17 kinds）；未知欄省略，來源／查證日據實，明確 target，不含敏感訂單／角色／confirmed。Owner 本機執行 `node scripts/import/validate-import.mjs /tmp/demo-chatgpt-output.json`，只做離線驗證。pending_review 不是 APP inbox／資料已寫入。MOCK UI 顯示「預覽模式：尚未連接正式資料」，不能拿來安排真訂單；真用前須 authorizer＋DB adapter＋staging 測試。

Owner 決策：urgent Realtime 處理、PersonalOS pause／額度、RC8 commit/tag、staging 與 Preview/OAuth/R2、staging／實機通過後的正式 runbook；另明確 Owner bootstrap、legacy 歸屬與帳務 identity、韓國行啟用 import 範圍。現行優先清單是 `docs/reports/OWNER_NEXT_ACTIONS.md`，取代晨間 OWNER_ACTIONS；不要重問已完成 P0-1／P0-2／policy inventory／reconcile。D: 76 GB free、RAM 約 10 GB available、本輪無 OOM；一次一份 e2e，禁止無上限 logs／backups。
