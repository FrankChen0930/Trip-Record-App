# Hotfix 發布準備更新

日期：2026-12-25。依 coordinator 已確認的 FACTS3 與本機交付文件整理；本次僅更新文件，沒有重跑產品測試、讀取真實環境檔／憑證、連線遠端、套 SQL、部署或 commit／push／merge。數字為協調者驗證結果的轉錄。

狀態用語：IMPLEMENTED＝已有實作；LOCALLY TESTED＝本機合成測試；INTEGRATION TESTED＝真服務整合；PRODUCTION VERIFIED＝正式環境已核實；BLOCKED＝有前置阻礙；NOT TESTED＝尚未驗收。Owner 提供的正式唯讀事實標為 PRODUCTION VERIFIED（Owner 回報），不代表本文件工作者親自連線。

**BLOCKED — NO-GO：目前不得恢復正式服務。** 本機回歸已完成，真 staging、正式 caller gates 與實機仍未完成。

候選定義：`hotfix/1.0-security @ 0925902`＋未提交 RC8 diff；本輪 facts 記錄 48 個 changed/untracked entries。`hotfix-1.0-rc7 @ 9b5789c` 未改動，`9b5789c → 0925902` 僅文件差異。沒有 RC8 tag。Owner 必須先決定 commit／tag，讓候選固定為可重現 SHA，再進 staging。Phase 1 integration `fb1af82`＋未提交變更不可充當 hotfix 發布候選。

main／origin/main 維持 `c3c6686`；未部署、未跑正式 SQL。PRODUCTION VERIFIED（Owner 回報）：Data API OFF、Storage emergency lockdown 保留、R2 public delivery OFF。

## rc7 → RC8：finding → fix → test

以下修正均 IMPLEMENTED / LOCALLY TESTED；INTEGRATION TESTED、正式產品行為 PRODUCTION VERIFIED 均尚未成立。

| 審查／finding | RC8 修正 | 本機證據與剩餘限制 |
|---|---|---|
| R8 blocker：journal 延遲 autosave 跨帳號寫入 | 排程時捕捉 generation；session／unmount 取消並再次驗身分 | 實際 handler、A→B→A、refresh／卸載回歸與 mock e2e |
| R8：dirty draft、Plan 錯誤被吞、手機上傳列遮擋 | revision／dirty guards、query error＋retry、BottomTabs 預留空間 | unit／mock browser；真手機 NOT TESTED |
| R8：rollback 重授 anon | core rollback 保留撤權與 RLS；舊 ACL 還原獨立且明確確認 | PGlite rollback／reapply 與 anon 拒絕 |
| R9：inferred schema 與正式結構不同 | 八表 baseline／fixtures 對齊；不再虛構票券 UNIQUE | 81 欄、18 constraints、10 indexes 記憶體比較相等；真 Supabase NOT TESTED |
| R9：票券 `onConflict` 產生 `42P10` | pair select→update/insert；00600 duplicate-abort unique index draft | 0／1／多列、錯誤與 23505 retry；00600 前首次 insert race 仍存在 |
| R9：舊 anon policies／UUID ACL | 00500 精確 fingerprint cleanup；pre/postcheck 擴充 UUID schema／EXECUTE | 六舊 policies 存在時，00100 後 13 表 anon 仍拒絕；正式 UUID ACL 待確認 |
| R11：無 Critical／High；三個 Medium draft integrity | Plan 背景錯誤保留 editor；journal 以 session/trip/day 保留 memory draft；序列化合併 save queue | handler／queue 回歸及 RC8/R11 browser；完整 reload／關頁不保留 memory draft |
| H14：測試時序及 iPhone 儲存被遮擋 | 專用 session-task clock；住宿面板捲動及 BottomTabs 空間 | RC8/R11 specs 三次重複 162 passed；保留正常點擊與原斷言 |

票券問題自 `c3c6686` 即存在，被舊 baseline 虛構的 UNIQUE 隱藏。現行程式對多筆匹配 ID 全部更新，不刪除／合併歷史列；新增唯一索引前並行首次 INSERT 仍可能重複。`20261225000600_ticket_status_unique.sql` 鎖表後查重，非零即停止交 Owner 處理；套用後競爭 `23505` 會重查再更新。

## 測試與 build finding

| 命令／範圍 | rc7 歷史基準 | RC8 candidate 最終結果 |
|---|---|---|
| `npm run typecheck` | 不新增推測 | exit 0，`tsconfig.check.json` |
| `npm test` | 234 pass | 247 pass |
| `npm run test:db` | 46 pass | 54 pass（PGlite） |
| `npm run test:scripts` | 18 pass | 18 pass |
| 完整 `npm run test:e2e` | 133 pass＋4 expected-fail＋4 skip | 182 passed／4 skipped／0 failed，7.7 分鐘 |
| RC8/R11 specs `--repeat-each=3` | 無此結果 | 162 passed（H14） |
| ESLint 全庫最終診斷 | 歷史 28 errors；範圍不可混用 | 30 errors／6 warnings，均既有；同範圍 `c3c6686` 為 33 errors，零新增 |
| `npm audit --omit=dev` | 不新增推測 | 0 vulnerabilities，協調者確認 |
| `npx tsc --noEmit -p tsconfig.json` | clean build 曾無法重現通過 | exit 0（修正後） |
| isolated hotfix `npm run build` | pristine rc7 重現失敗 | exit 0（協調者隔離建置） |

BUILD FINDING：Next build 使用 `tsconfig.json`，會含 `tests/e2e`；`tests/e2e/mock.ts:37` 的 TS18048 會令 pristine rc7 也失敗。先前「rc7 build pass」在排除環境檔、使用 dummy env 的乾淨隔離建置不可重現；rc7 若以該來源部署，會在型別檢查失敗。協調者已以 test-only optional chaining 修正。發布前應同查完整 tsconfig 與隔離 build；本文件任務未執行 build。所有 browser 都是 mock backend，非真 OAuth／R2／Supabase／Vercel，也不是真手機。

## Legacy policies、rollback 與 Realtime

PRODUCTION VERIFIED（Owner 回報）：六個舊 policies 位於 `trip_expenses`、`trip_itinerary`、`trip_member_ticket_status`、`trip_members`、`trip_photos`、`trips`；policy 與 table 同名，PERMISSIVE、TO anon、FOR ALL、USING true／WITH CHECK true，當時 RLS disabled。00100 撤 ACL 並設拒絕邊界；00500 精確 name＋fingerprint 才刪除，漂移即 abort，不清未知 policies。

預設 `20261225000100_hotfix_rls.rollback.sql` 保持 fail-closed；`20261225000100_hotfix_rls.rollback_legacy_acl.sql` 是需顯式 confirmation setting 的事故分支，可能還原不安全舊權限，不是服務恢復捷徑。00500 rollback 亦不得重開 anon；不得只因 rollback 成功便開 Data API（規格 §2.1、§7.2.7）。

**BLOCKED／urgent：** `supabase_realtime` 存在、`puballtables=false`，只有 `public.trip_itinerary` published、replica identity default。Data API OFF 不阻止匿名訂閱變更。Owner 可先於 core hotfix 在 SQL Editor 執行 `supabase/hotfix/realtime_drop_trip_itinerary_only.sql`；保留同名 `.rollback.sql` 作受控事故復原。腳本有前後 inventory、scope/OID guards、私有 snapshot，只移除 itinerary；尚未正式套用。00400 已相容此 publication 形狀；app 本身不訂閱不等於外部 subscriber 已停止。

## 543 筆舊照片

PRODUCTION VERIFIED（Owner 回報）：reconcile v2 exit 0；543 rows 全有 object、`is_storage=true`，543 個 legacy public-origin references；missing／unsafe／prefix mismatch／shared／duplicate／original-thumbnail missing／orphan 均為 0，影片 8 refs／8 objects／0 missing／0 orphan。bucket verification 為 Owner attestation。

IMPLEMENTED / LOCALLY TESTED：全部走 `/api/photos/urls`，server 先驗 trip 再簽 `storage_path`，TTL 15 分鐘，不回退舊 public URL。程式審查＋reconcile 證據涵蓋 543 筆。**display NOT VERIFIED／NOT TESTED**：仍需 Vercel server R2 signing credentials 及真 staging／正式驗收。索引與物件相符不等於畫面可顯示。

## REMAINING BLOCKERS（依處置次序）

1. **Owner／BLOCKED：** urgent Realtime drop＋membership postcheck；獨立於完整 hotfix。
2. **Owner＋coordinator／BLOCKED：** 審查未提交 diff、決定 RC8 commit／tag，固定 hotfix branch SHA 後才 staging。
3. **Owner／BLOCKED：** 建 staging、Preview 專用 env、獨立 Google OAuth client；媒體驗收需獨立 R2 bucket/token。
4. **Owner＋agent／BLOCKED：** 依 staging 16 項矩陣驗真登入／認領、拒絕、跨組、歷史、票券、signed 原圖／縮圖／影片與封面、換帳、Realtime、migration／安全 rollback／reapply、RLS/grants；agent 後續只在已授權 staging 修復問題。
5. **Owner／BLOCKED：** 正式 apply 前 fresh preflight，含 UUID default schema/EXECUTE、原始 Storage release guards、可還原備份時效／skew；既有 P0 檢查已完成，不需重做當作未完成，但切換前須查 drift。
6. **Owner／BLOCKED：** 核對 Vercel production server env／R2 signing credentials；按 runbook 00200 switchover、驗證後 00300 cleanup，replacement 未驗證前保留 emergency lockdown；postcheck＋caller matrix 後才考慮 Data API 恢復。
7. **Owner／NOT TESTED：** 真手機 smoke、desktop／PWA 與相關手動驗收。

可延後：identity unique hardening 00700（可選）、既有 lint、歷史群組共編語意。當前 unbound admin=0；不得把 hotfix 當成 Phase 1 私人／同行細分權限。Phase 1 新功能不屬 hotfix 發布範圍。

**NO-GO 維持：以上 gates 未完成，不標為 INTEGRATION TESTED／正式產品 PRODUCTION VERIFIED。** 詳見 integration tree 的 `docs/reports/OWNER_NEXT_ACTIONS.md`；操作仍以各 runbook／SQL guards 為準。
