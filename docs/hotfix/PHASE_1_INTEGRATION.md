# Hotfix → Phase 1 integration review

2026-12-25；目標 `feat/korea-upgrade-phase-1`；合併來源 `hotfix/1.0-security`。
`hotfix-1.0-rc1^{}` 與來源 branch 均為 `0c4ffa98f0fc83004676d8806048a586a1ca5734`。
使用 `git merge --no-ff --no-commit hotfix/1.0-security`；保留 staged/uncommitted，未 commit/push。

## 衝突與逐檔決策

| 檔案 | 決策 |
|---|---|
| `app/members/page.tsx` | 採 hotfix session 成員資格、移除 PIN 與 localStorage 身分切換；保留 Phase 1 lint 清理。 |
| `app/page.tsx` | 採 hotfix 群組必填、延後封面上傳與錯誤提示；保留 Phase 1 首頁入口及 lint 修正。 |
| `app/trip/[id]/expense/page.tsx` | 保留 Phase 1 derived 表單預設、error/retry；整合 hotfix session 與名冊錯誤／loading。 |
| `app/trip/[id]/memo/page.tsx` | 保留 Phase 1 error/retry/loading；使用 hotfix 安全名冊與維護辨識。 |
| `components/QueryError.tsx` | 統一為一個元件，支援既有 named/default imports、選填 error/onRetry；同時保留 maintenance 辨識與重試。 |
| `docs/dev/ENVIRONMENTS.md` | 保留 Phase 1 文件及歷史結果；hotfix 專屬文件完整保留於 docs/hotfix/。 |
| `docs/ops/BACKUP_AND_RECOVERY.md` | 保留 Phase 1 文件及歷史結果；hotfix 專屬文件完整保留於 docs/hotfix/。 |
| `docs/testing/BASELINE_RESULTS.md` | 保留 Phase 1 文件及歷史結果；hotfix 專屬文件完整保留於 docs/hotfix/。 |
| `docs/testing/TESTING_GUIDE.md` | 保留 Phase 1 文件及歷史結果；hotfix 專屬文件完整保留於 docs/hotfix/。 |
| `features/members/hooks/useTripMembers.ts` | 採 hotfix rosterState、session 名冊；保留 Phase 1 refetch，以支援 memo/expense 重試。 |
| `features/members/hooks/useVisibleMembers.ts` | 採 hotfix session 可見名冊與 rosterState 錯誤傳遞。 |
| `features/memo/hooks/useMemoMembers.ts` | 保留 Phase 1 useTripMembers alias；實際使用整合後的安全名冊。 |
| `package.json` | 採 Phase 1 scripts（含 verify:isolation）；兩邊 dependencies/lock 相同，未 npm install。 |
| `scripts/backup/common.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/db-dump.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/decrypt.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/encrypt.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/helpers.test.ts` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/manifest.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/objects.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/preflight.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/r2-client.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/r2-download.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/r2-inventory.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/restore-drill.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/storage-backup.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/verify.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/db/local-command.mjs` | 採 Phase 1 isolated workspace 的本機 DB 執行器。 |
| `scripts/dev/clean-test-artifacts.mjs` | 採 Phase 1 checkout-hash 限定清理與 live-process lock；移除舊版全域 trip-record-e2e-* sweep，避免刪除另一 worktree 的運作中 snapshot。 |
| `scripts/dev/start-e2e-server.mjs` | 保留 Phase 1 runIsolated 與共用 workspace；加入 hotfix devIndicators:false，避免測試工具遮住主題按鈕。 |
| `scripts/dev/with-isolated-env.mjs` | 採 Phase 1 env-free workspace 與 runIsolated。 |
| `scripts/setup/local-setup.sh` | 採 Phase 1 隔離 Docker 檢查。 |
| `tests/e2e/detail.spec.ts` | 採 Phase 1 KI-N1 正常斷言、CSV/XLS/XLSX 與主題測試；搭配 hotfix session fixture。 |
| `tests/e2e/identity.spec.ts` | 採 hotfix signed-out、unbound、PIN retired 與 session 不可被 localStorage 切換測試。 |
| `tests/e2e/isolation.spec.ts` | 採 hotfix 正常 passing 斷言；移除 P0-1 expected-failure，保留 URL 拒絕、匿名 401 與 bearer 跨群組空結果。 |
| `tests/e2e/memo-expenses.spec.ts` | 保留 Phase 1 error/retry、置中捲動與全部 payload 斷言；桌面正常 click，手機整合 hotfix 原生 touch（檢查 hit-test、visualViewport 與畫面範圍）；整合 hotfix shared member 歷史結算與安全名冊測試。group_members 失敗改在更早的權限閘門驗證拒絕、未渲染內容與重試恢復。 |
| `tests/e2e/mock.ts` | 採 hotfix session、bearer、RLS 模型、Storage 與 RPC mocks；只允許同源 Next HMR WebSocket。 |
| `tests/e2e/photos.spec.ts` | 整合 hotfix shared-member 歷史相簿與 Phase 1 P2-4 正常非重疊斷言。 |
| `tests/e2e/plan.spec.ts` | 採 Phase 1 三來源 error/retry 與既有 DnD 測試，使用 hotfix session mock。 |

## 其他整合

- 保留所有 hotfix SQL 與安全回歸測試，未對雲端或正式環境執行。
- Phase 1 共用隔離已通過實際 build，移除 `scripts/dev/isolated-build.mjs`；其既有測試轉接 `prepareWorkspace`／`installOfflineHarness`，保留 dotenv、generated artifacts 排除、offline hooks 與清理檢查，package 保持原本 build script。
- `app/trip/[id]/plan/page.tsx` 的 Phase 1 QueryError 傳入原始 error，使 hotfix 維護辨識可用。
- `docs/README.md`、`docs/phases/PROGRESS.md` 增加 hotfix pointer；測試指南更新 session 模型與 P0-1 正常斷言。

## 驗證

| 指令 | Exit | 結果 |
|---|---:|---|
| `npm run typecheck` | 0 | 無診斷 |
| `npx eslint .` | 0 | 0 errors／6 no-img-element warnings |
| `npm test` | 0 | 449 pass／0 fail／0 skip |
| `npm run test:db` | 0 | 28 pass／0 fail／0 skip；PGlite 合成 fixture |
| `npm run test:scripts` | 0 | 56 pass／0 fail／0 skip；包含轉接後的 build 隔離測試 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | 0 | 126 cases：122 pass／0 fail／0 expected-failure／4 skip；zero retries；6.9m。後接 clean exit 0，產物與本 checkout E2E workspace 已移除 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 0 | Next 16.5.3 webpack compile、TypeScript、prerender 通過；Phase 1 隔離足以取代 hotfix build workaround |
| `npm run verify:isolation` | 0 | real Next dev runtime 排除 env／parent canaries 且 hot reload 通過 |
| `npm audit --omit=dev` | 0 | found 0 vulnerabilities |

前兩次 E2E 在修正後中止並重新完整執行：第一次 exit 130，39 pass／3 fail／1 interrupted／2 skip／81 未跑，問題為 Next dev indicator 遮擋、memo 錯誤先被 route gate 攔下、支出名冊錯誤文字。第二次 exit 130，49 pass／1 fail／1 interrupted／2 skip／73 未跑，找出 hotfix 的 `sidebar-hamburger` class 隱藏手機首頁入口；已保留 Phase 1 的 `home-menu`。沒有新增 expected-failure、放寬 click、停用斷言或增加 retries。

第三輪完整跑完：exit 1，121 pass／1 fail／4 skip；Pixel 支出編輯重現既有 KI-N7（visualViewport 座標偏移），已整合 hotfix 的原生 touch／hit-test／範圍檢查與 Phase 1 置中捲動；本輪稍後 iPhone 同案例已用新操作通過；之後固定版本完整最終 run 為 122 pass／0 fail／4 skip（exit 0），Pixel／iPhone 支出編輯均通過。

中止後一次重啟因 stale child PID lock 拒絕啟動（exit 1、未執行測試）；已從外層確認沒有 Next／test server，再移除本次明確 workspace 的 stale lock。未改動 lock guard。

全部資料均為合成資料；未使用真實 env／production／cloud，未 commit/push。

## 交接邊界與限制

- 39 個衝突已逐一解決；保留本機 merge 的 staged/uncommitted 狀態，由協調者 review／commit。
- 原始未追蹤 user files 不納入 index；未修改它們，未 commit／push／部署。
- 證據限合成 fixture、PGlite 與 Chromium（含 Pixel／iPhone 模擬），沒有實際 OAuth、正式 RLS／Realtime／Storage／R2 或真機驗收。
- 4 skips 為桌面不適用的手機首頁／照片幾何案例各 1，及兩個手機不適用的滑鼠 DnD 案例；未新增 skip。
- 原有六個 no-img-element lint warnings 保留；沒有 lint errors。KI-N7 的觸控操作在本輪通過，不把單輪結果延伸為真機穩定性保證。


## 2026-12-25 — rc4 → rc7 與 runbook 再整合

本節為目前進行中的 merge；上方 rc1 結果保留為歷史紀錄，不能代替本輪驗證。
目標 `feat/korea-upgrade-phase-1`，HEAD `a3d7d3aa160c989cfa7a3547ccc2f6824a83db9e`，
MERGE_HEAD `092590244d09cca3df3b8f1eab5185e9892def11`。僅暫存，不 commit／push。

| 檔案／範圍 | 整合決策與規格依據 |
|---|---|
| `app/trip/[id]/expense/page.tsx`、`features/expenses/hooks/useExpenseMutations.ts` | 保留原幣、固定成員 ID、幣別清帳參數及既有 payload builder；清帳確認套用 `confirmInSession`，所有支出寫入保留 session envelope 與 operation guard。規格 §2.1、§4.2、A04、B09。 |
| `components/SpreadsheetImport.tsx` | 保留 Phase 1 parser、unknown 錯誤處理及以 step 驅動的 UI；解析／讀檔／寫入 await 使用 operation，帳號切換後不顯示錯誤或完成回呼。規格 §2.1.4。 |
| `features/auth/AuthBridge.tsx` | 保留 membership flag；旗標啟用時只查明確資格，停用時使用 hotfix 既有綁定流程。兩條路徑等待後均驗 generation，再送名冊查詢；沿用全域快取／autosave／channel 清理，邀請畫面也依帳號重新掛載。規格 §1.1、§1.3、§2.1、A02／A04。 |
| `tests/e2e/mock.ts` | 保留統一 N-server harness、Phase 1 RPC 與 currency fixture，同時保留 hotfix requests／changeSession。switchActor 改用相同的 session broadcast；合成 session 狀態可跨 reload 維持，避免 user/token 不一致。 |
| `features/management/{Management,TripSettings,Approvals,Invitations}.tsx` | mutations 改用 hotfix `useSessionMutation`；確認視窗開啟時捕捉 session；多階段查詢每次 await 前後檢查，避免切換後繼續讀取或執行管理操作。規格 §1.1–1.3、§2.1、A06。 |
| `features/management/{ExistingTripInvitation,Invitations,InviteLanding}.tsx` | 建立／接受邀請及 Google OAuth 採 operation guard，取消後不更新 UI／顯示一次性 token／送出後續查詢；原始邀請 token 不新增至 mutation cache。規格 §1.3、§2.1。 |
| `features/invitations/errors.ts` | 共用 lazy RPC client 在動態 import 前後檢查 session，RPC builder 接入 abort signal；同時涵蓋 invitations 與 memberships APIs。 |
| `features/expenses/hooks/useCurrencySettings.ts`、`features/expenses/CurrencyPanel.tsx` | 匯率與預算 mutations 採 session envelope、可中止的 operation；取消不吐出舊帳號錯誤 toast。規格 §2.1、§4.2。 |
| `docs/hotfix/HOTFIX_1_0_{ACCEPTANCE,DEPLOYMENT}.md` | 完整採 hotfix side，只追加本整合文件連結。 |
| `features/auth/sessionMutations.test.ts` | 保留既有安全斷言；試算表測試轉接 Phase 1 已抽出的 parser 與 state 順序。新增 lazy RPC、兩種 currency mutation 及多階段管理讀取的帳號切換回歸測試。 |

管理功能仍受 `NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP` 控制；多幣別仍受
`NEXT_PUBLIC_FEATURE_MULTI_CURRENCY` 控制。保留 Google-only、cache isolation、同一使用者
401 單次重試、API security matrix／Places validation、Realtime 預設停用及 visible-tab refetch。
三主題 tokens、既有 UI 元件與 mobile BottomTabs 未改動。

正式 Data API 仍由 Owner 停用；`supabase/hotfix/*` 是優先套用的安全 baseline。
本輪未操作遠端 SQL／服務；Phase 1 membership RPC、角色／同行／可見性與多幣別欄位
（含 `trip_fx_rates`、`trip_category_budgets`）僅由合成本機 schema 驗證，
不能據此宣稱符合正式 schema fingerprints。正式環境未知欄位仍屬未驗證、旗標不得據此開啟。

### 本輪驗證

依指定順序逐項執行；所有測試僅使用合成資料與隔離環境。沒有 npm install 或遠端網路驗收。

| 指令 | Exit | 實際結果 |
|---|---:|---|
| `npm run typecheck` | 0 | 無診斷 |
| `npx eslint <changed>` | 0 | 相對 HEAD 的 71 個變更 TS／TSX／JS／MJS 檔案；0 errors，3 個既有 no-img-element warnings。npx 設 npm_config_offline=true。 |
| `npm test` | 0 | 616 pass／0 fail／0 skip |
| `npm run test:db` | 0 | 72 pass／0 fail／0 skip；PGlite 合成資料 |
| `npm run test:scripts` | 0 | 110 pass／0 fail／0 skip |
| `FONTCONFIG_FILE=/tmp/trip-record-c4-fonts.conf LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | 0 | 完整執行一次，185 cases：181 pass／0 fail／4 既有 skip／0 flaky；零重試，8.0m |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 0 | Next 16.5.3 webpack compile、TypeScript、17 頁靜態產生與 route build 通過；離線 fonts／外部網路 guard |
| `npm run test:e2e:clean` | 0 | 本 checkout E2E snapshots 與 Playwright artifacts 已清理 |

E2E 專案結果：desktop-chromium 54 pass／2 skip；mobile-pixel 55 pass／1 skip；
mobile-iphone 55 pass／1 skip；phase1-management 16 pass；currency-mobile 1 pass。
四個 skips 沿用桌面不適用的手機首頁／照片案例，以及兩個手機不適用的滑鼠 DnD 案例。
未新增 skip、expected failure、retry 或放寬斷言。

指定檢查前的 focused `node --experimental-strip-types --test features/auth/sessionMutations.test.ts`
初跑 exit 1（20 pass／1 fail），原因為 hotfix 測試 loader 尚未接入 Phase 1 抽出的 spreadsheet parser；
接入真實 parser 並依現有四個 useState 調整 fixture 後，重跑 exit 0（21 pass／0 fail）。
原本「切換後不 toast／complete／close」斷言完整保留；後續完整 `npm test` 通過。

`git diff --check` 通過。D: 可用約 76 GiB，高於 50 GiB 停止門檻。
七個衝突均已處理並 stage；merge 保持進行中，沒有 commit／push／部署。
未追蹤使用者工具檔完全保留且未加入 index。

### 尚待處理

- 由協調者 review staged diff 與完成 merge commit；本工作不提交。
- 正式環境仍受 Data API 停用與 hotfix SQL baseline 上線次序限制；未執行任何遠端遷移或啟用旗標。
- 正式 Phase 1 schema／RPC／幣別欄位仍須逐項核對；本次合成驗證不取代正式 fingerprints。
- 實際 OAuth、真機及正式 Storage／R2／Realtime 行為未驗證。


## 2026-12-25 — RC8 未提交工作移植至 Phase 1

本節為本次移植的驗證紀錄，取代上方歷史整合紀錄對目前工作樹的判讀。來源是 hotfix 工作樹相對
`0925902` 的未提交差異及所列 untracked 產品檔；整合樹起點為 `fb1af82` 加既有未提交工作。
原有 ImportService、server layer、R10、backup／staging tooling 保留。沒有 stage、commit、push、
merge、部署、讀取真實環境檔／憑證或操作 production；未使用 npm registry。

### 決策與規格

- 依正式規格 §0.1、§7.2、A11，使用 RC8 的 production-shaped 本機 baseline：
  六個 legacy anon policies、住宿 UNIQUE(trip_id,day)、票券沒有 pair UNIQUE、
  帳務 payer／participants 為文字。NOT NULL/default 不再由測試臆測。
- `supabase/hotfix/` 已逐檔與來源比對，內容及檔案集合一致。包含 00500 精準政策清理、
  00100 預設鎖定 rollback／獨立 legacy ACL restore、00600 唯一索引、
  Realtime standalone drop／rollback 與 read-only preflight/postcheck。只移植檔案，沒有套用正式 SQL。
- 依 §1.6、§8、A07/A12，票券以查詢／insert／按 ID update 相容 0／1／多筆舊資料，
  不送 on_conflict；保留 Phase 1 較完整 session guards。
- 日記 timer 在排程時捕捉 session generation；記憶體草稿按 session／trip／day 隔離，
  reset 清空，成功只清原 snapshot；同日儲存序列化並合併等待稿。
  保留 Phase 1 的 Day 0 preference、keyed trip editor 與不靠 effect 回填文字的狀態管理。
- 保留 `resolvePlanBundle`；初次沒有資料才顯示整頁錯誤，背景重抓失敗保留編輯器並停用寫入。
  住宿保留 Phase 1 開啟編輯時載入資料的方式，增加 revision guard；空住宿草稿也保持編輯中，
  避免其他人新增住宿後的 refetch 隱藏草稿。保留原三主題、CSS tokens 與 mobile BottomTabs。
- 現有 mobile photo upload bar 已依 BottomTabs height token 加 safe-area 偏移，保留原實作。
  E2E 的 role=alert 限定錯誤文字，避開 Next route announcer。

### Schema／SQL draft 相容性核對

| 範圍 | 發現與處理 |
|---|---|
| tests/db bootstrap | 合併呼叫者 extensions 與 uuid_ossp，在 extensions schema 安裝真實 contrib；不以假 UUID 函式代替 |
| Phase 1 membership fixtures | 補行程 day、照片 day/url、支出 item_name/amount/payer/participants；權限、歷史資料與 trigger 斷言保留 |
| 舊 supabase/drafts/phase1/001_permission_model.sql | 會依既有 fail-closed gate 拒絕六個 anon policies；新增對此拒絕的斷言，再核對六個合成 policy 完整 fingerprint 並明確處理後，執行既有授權測試。此為舊獨立設計實驗，不是正式 hotfix 後 Phase 1 遷移鏈；未放寬 SQL gate |
| 舊 SQL draft fixtures | 補 uuid_ossp、行程 day、照片 day、支出名稱與 participants，保留原本隔離／拒絕斷言 |
| supabase/phase1/*.sql | 在 production-shaped baseline＋hotfix core 上重跑全部 membership／operations／rollback 測試；未發現需修改 SQL 的形狀錯誤 |
| supabase/phase2/20261226000200_multi_currency.sql 及 rollback | 在新形狀上重跑金額保存、約束、授權與 rollback；無 SQL 修改 |
| supabase/phase2/20261226000300_travel_bookings.sql 及 rollback | 在新形狀上重跑票券、私人資料、旁觀者與住宿保存；無 SQL 修改 |
| supabase/phase3/20261226000400_import_batches.sql 及 rollback | 在新形狀上重跑原子性、idempotency、撤銷及 ledger 防護；無 SQL 修改 |
| schema comparator／drill fixtures | 安裝 uuid_ossp、建立 baseline 所需 anon role；比較器對 trips.name 的預期改為真實 NOT NULL，保留差異斷言；focused drill 13/13 通過 |

來源 SCHEMA 摘要為既有 RC8 報告的轉錄，本 worker 未讀私人 metadata；正式環境仍只依 owner fingerprint 證據。
所有表超出 fingerprint 的 default／constraints／indexes、UUID 函式正式 schema／ACL、Auth／Storage／Realtime 真服務仍為
UNVERIFIED。Phase 1／2／3 新欄位與 RPC 全為本機 draft，不因本次測試宣稱正式環境已具備。

### 本次變更檔案（不含先前未提交工作）

- `app/trip/[id]/journal/page.tsx`
- `app/trip/[id]/plan/page.tsx`
- `docs/database/SCHEMA.md`
- `docs/hotfix/HOTFIX_1_0_ACCEPTANCE.md`
- `docs/hotfix/HOTFIX_1_0_DEPLOYMENT.md`
- `docs/hotfix/HOTFIX_1_0_DESIGN.md`
- `docs/hotfix/HOTFIX_1_0_RUNBOOK.md`
- `docs/hotfix/HOTFIX_RC8_READINESS.md`
- `docs/hotfix/PHASE_1_INTEGRATION.md`
- `features/auth/sessionBoundary.test.ts`
- `features/auth/sessionBoundary.ts`
- `features/auth/useSessionMutation.ts`
- `features/itinerary/api.ts`
- `features/itinerary/ticketStatus.test.ts`
- `features/itinerary/ticketStatus.ts`
- `features/journal/autosave.test.ts`
- `features/journal/drafts.ts`
- `features/journal/hooks/useSaveJournal.ts`
- `features/journal/r11.test.ts`
- `features/journal/saveQueue.ts`
- `lib/authz/sql-draft.test.ts`
- `scripts/drill/compare-schema.mjs`
- `scripts/drill/drill.test.ts`
- `supabase/hotfix/20261225000100_hotfix_rls.rollback.sql`
- `supabase/hotfix/20261225000100_hotfix_rls.rollback_legacy_acl.sql`
- `supabase/hotfix/20261225000100_hotfix_rls.sql`
- `supabase/hotfix/20261225000400_realtime_publication.sql`
- `supabase/hotfix/20261225000500_legacy_anon_policy_cleanup.rollback.sql`
- `supabase/hotfix/20261225000500_legacy_anon_policy_cleanup.sql`
- `supabase/hotfix/20261225000600_ticket_status_unique.rollback.sql`
- `supabase/hotfix/20261225000600_ticket_status_unique.sql`
- `supabase/hotfix/postcheck_readonly.sql`
- `supabase/hotfix/preflight_readonly.sql`
- `supabase/hotfix/realtime_drop_trip_itinerary_only.rollback.sql`
- `supabase/hotfix/realtime_drop_trip_itinerary_only.sql`
- `supabase/migrations/20261224000000_baseline_inferred.sql`
- `tests/db/baseline.test.mjs`
- `tests/db/bootstrap.mjs`
- `tests/db/hotfix-rls.test.mjs`
- `tests/db/phase1-membership.test.mjs`
- `tests/db/rc8-security.test.mjs`
- `tests/db/realtime-publication.test.mjs`
- `tests/db/storage-media.test.mjs`
- `tests/e2e/mock.ts`
- `tests/e2e/photos.spec.ts`
- `tests/e2e/r5-session.spec.ts`
- `tests/e2e/rc8-regressions.spec.ts`

### RC8 本次驗證結果

所有命令均使用現有依賴；沒有 npm install、registry 存取或真服務測試。上方舊驗證表不是本次結果。

| 精確指令 | Exit | 本次結果 |
|---|---:|---|
| `npm run typecheck` | 0 | 無 TypeScript 診斷 |
| `npx eslint .` | 0 | 0 errors、5 個既有 no-img-element warnings |
| `npm test` | 0 | 66 test files pass、0 fail／skip；Node 預設 file isolation 只回報檔數，不將其當個別案例數 |
| `npm run test:db` | 0 | 107 cases pass、0 fail／skip，合成 PGlite |
| `npm run test:scripts` | 1 | 114 cases：104 pass、10 fail、0 skip；sandbox EPERM／子程序輸出受限，詳下 |
| `node --experimental-strip-types --test --test-isolation=none features/journal/*.test.ts` | 0 | focused 8 cases pass、0 fail／skip；含草稿、序列化、背景失敗及空住宿草稿 |
| `node --experimental-strip-types --test --test-isolation=none scripts/drill/drill.test.ts` | 0 | focused 13 cases pass、0 fail／skip |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | 1 | 唯一一次完整 suite 嘗試；config allocate port 時 listen EPERM 127.0.0.1，0 browser cases 執行 |
| `npm run test:e2e:clean` | 0 | snapshots／Playwright artifacts 清理成功 |
| `git diff --check` | 0 | 無 whitespace 診斷 |
| `diff -rq supabase/hotfix ../my-trip-app-hotfix/supabase/hotfix` | 0 | 內容及檔案集合完全一致 |

E2E 前 `pgrep -f '[n]ode_modules/.bin/playwright'` exit 1、無 PID（與要求的程序名稱比對等價，
避免命令比對自身）；沒有其他 Playwright writer。未指定 projects、未增加 retries、未重跑 E2E。
初次錯誤 selector 保留完整錯誤文字檢查，對 Phase 1 QueryError 的 p 元素做 exact text，
因 alert 容器還含重試按鈕；背景錯誤的 alert 也依錯誤文字過濾，排除 route announcer。

腳本最終 10 個失敗名稱：

- shell wrapper non-TTY reports missing archive before any secret prompt
- private report refuses overwrite, open permissions and escapes; console CLI errors are JSON
- schema inspection recognizes public CREATE without emitting SQL or object identifiers
- Playwright worker config reevaluation preserves both server ports
- actual Playwright config keeps worker project URL equal to controller server URL
- controller and reloaded worker configs preserve every project/server URL and test boundary
- bounded import plus desktop run starts exactly two isolated servers
- snapshot excludes every env file and Next loads none in development/production/test
- wrapper child has only allowlisted parent values and synthetic loopback settings
- CLI exit codes: valid 0, validation failure 1 with pointer and no secret echo, usage/read 2

其中四個 config tests 直接回報 spawnSync／listen EPERM；其餘子程序測試 stdout／stderr 為空。
另用純合成、只輸出 synthetic-stdout／synthetic-stderr 的 spawnSync probe，確認回傳
error.code=EPERM、stdout=''、stderr=''（即使 status=0），因此不能將其解讀為通過。
未跳過、刪除或放寬測試；需協調者在允許子程序／loopback 的環境重跑。

前序失敗已修正：Phase 1 NOT NULL fixture、獨立 SQL draft 的 UUID／policy prerequisite／照片 day、
drill／schema comparator 的 UUID／anon prerequisite；最終 typecheck、unit、DB 與 focused drill 均通過。
先前針對 NOT NULL 的批次補值也被約束／sequence regression 抓出不適用情境，已還原 RC8
baseline／hotfix 測試原稿並重跑 107/107；保留刻意省略欄位與 sequence-default 的斷言。

### 待辦與 rollback

- **本機整合可審查；browser 驗收 BLOCKED，正式仍 NO-GO。** 協調者補跑完整 E2E 及 scripts；
  本 worker 不宣稱新增 browser cases 已通過。
- Data API 維持 OFF；正式 SQL 的套用順序、fresh preflight、備份、OAuth／JWT、Storage／R2、
  Realtime subscriber 與 owner release gates 仍由 owner／協調者處理。
- 不因合成測試通過宣稱正式 Phase 1／2／3 新欄位、UUID schema／ACL 或五表 defaults 已驗證。
- 日記草稿只在同頁籤記憶體保留；完整 reload／關閉分頁不保留；save queue 不處理跨裝置競爭。
- 回復本機移植時僅反向撤回本節列出的 RC8 diff，保留整合樹原有未提交工作；不得 reset／clean 全樹。
  正式 hotfix rollback 保留鎖定，legacy ACL restore 另檔且有明確 confirmation gate；本次未執行。
