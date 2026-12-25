# Hotfix RC8 readiness（未提交候選）

日期：2026-12-25。基點 `hotfix/1.0-security @ 0925902`，本輪變更全部未提交；沒有建立／移動 tag，沒有 commit/push/merge。**NO-GO：本地程式／SQL 回歸通過不能取代尚未完成的 browser／production gates。** 未讀真實 .env 或憑證、未連線 Supabase/R2/Google/Vercel、未安裝套件或使用 registry；所有執行測試均為合成資料與記憶體 DB。

## 已處理與決策依據

| 項目 | RC8 行為與證據 | 規格依據 |
|---|---|---|
| schema／fixtures | 八表 81 現存欄、18 PK/UNIQUE/FK/CHECK、10 indexes；額外唯讀載入私人 metadata，與本機 81 欄 type/nullability/default/relative order 全部 MATCH（ordinal gaps 明確排除）；NOT NULL/default/CASCADE/住宿 UNIQUE 對齊；移除虛構 ticket UNIQUE/category CHECK；五表僅 fingerprint。六個 owner-confirmed anon policies 每次 bootstrap 存在。PGlite PostgreSQL 額外 catalog NOT NULL constraints 不算入 owner 的 18 類別 | §0.1、§7.2、A11 |
| anon／cleanup | 00100 撤 table/column/sequence ACL、RLS＋authenticated guards，另明確 anon restrictive false guards；帶六個舊 policies 的 13 表 CRUD 拒絕及 accidental re-grant 拒絕。00500 鎖六表、完整 fingerprint 檢查後才 drop；未知 policy 保留，缺失／漂移 abort，rollback 驗無 anon table/column ACL、RLS／guards | §2.1(2–3)、A02/A07 |
| rollback | 預設不再 re-grant anon 或關閉 RLS；移除必要 helper/policy、撤應用 ACL，保留 snapshot。獨立 legacy ACL restore 檔必須有確認 setting 才還原舊授權，屬不安全事故分支；不改歷史 rows/bindings | §7.2(7)、A12 |
| Realtime | production-shaped only-itinerary publication 已以 PGlite 測 00400 精確回復；獨立 urgent drop 可在 core 前執行，只移除 itinerary，前後 inventory、private snapshot、scope/OID guard 與 rollback。實際推送交 Owner 驗收 | §2.1(2/6)、A07 |
| 票券 | 不再 ON CONFLICT 不存在 constraint；pair select、依所有匹配 IDs update／零列 insert；00600 transaction＋table lock＋duplicate count，非零 abort，零才 unique index。index 後競爭 23505 重查 winner；**index 前首次並行 INSERT race 殘留**。不刪除／合併 duplicate rows | §0.1、§7.2、A11/A12；本輪 user 明確選擇 update-all |
| journal session | 排程當下捕捉 operation/generation，session abort／unmount 取消，callback assert 原身分；換日 flush 當日草稿。實際 JournalPage handler 記憶體測試以 unsafe scheduler 重現 A 草稿流向 B，修正後 A→B→A／unmount 零寫入，同 user refresh 正常存 | §2.1(6)、A12 |
| draft／Plan／mobile | journal revision/dirty guard、住宿 editing/dirty/revision guard；Plan 任一 query error throw、初始 loading 與錯誤重試，不呈現假空可編輯看板；手機 upload bar 避開 BottomTabs，移除該 expected-fail。browser regressions 已加入但未執行 | §2.1(6)、§8、A12/K02 |
| UUID／bind | extensions UUID contrib；pre/postcheck 列函式實際 schema/USAGE/EXECUTE；public UUID default minimal authenticated grant＋ACL capture/restore。admin bind allowlist admin/member，email lower(btrim)、拒 blank、NULL 仍代表清除預填信箱 | §1.3、§2.1、A04 |
| reconcile docs | R2 report 統一 reconcile-photos.json；Storage covers 使用 reconcile-covers.json。此 checkout 無 scripts/backup/reconcile.mjs，因此沒有本地 pattern 可修改／驗證；不宣稱執行真實 reconcile | §7.2(6)、A11 |

可選 00700 member identity unique hardening 本輪未新增：現有 RPC table lock／normalized ambiguity fail-closed 保留，沒有自動修／搬歷史資料。若未來新增，必須 transaction lock＋duplicate precheck，與正式切換另案審查。

Realtime urgent robustness 補註（規格 §0.1、§2.1(2/6)、A07）：本機合成測試覆蓋仍發布、Dashboard 已移除且無 snapshot、publication absent，以及 urgent → 00100 → 00400 → rollback。Dashboard 不產生腳本 snapshot；urgent 安全跳過時記錄 false，rollback 不加回；publication absent 不建立 publication，scope／OID drift 仍拒絕。00400 snapshot 存在即以 `REALTIME_00400_SNAPSHOT_ACTIVE` 阻擋 urgent rollback（00400 rollback 後仍保留此防護）。preflight／postcheck 明列五種 publication 狀態。正式狀態與 WAL delivery 仍待 owner 驗證，本補註不代表正式套用。

## 前輪 RC8 指令結果（歷史；R11 本輪結果見文末）

| Exact command | Exit／結果 |
|---|---|
| `npm run typecheck` | 0 |
| `npm run lint` | 1；31 errors、6 warnings，全為既有診斷；R8 全庫基準 33/6，改善 2 errors。歷史 28/5 是指定檔案範圍，31 比該數字高 3，但兩者 scope 不同，不能宣稱新增 3 errors |
| `npx --no-install eslint <changed .ts/.tsx/.mjs files>` | 1；2 errors、1 warning，既有 journal/plan Day 0 effects 與 journal dependency；沒有新增診斷。完整參數清單見下方 |
| `npm test` | 0；32 test files PASS，0 fail |
| `node --experimental-strip-types --test --test-isolation=none "features/**/*.test.ts" "lib/**/*.test.ts"` | 0；240 tests PASS、0 fail/skip/todo（展開 npm test 的 file-level reporter） |
| `npm run test:db` | 0；54 PASS、0 fail/skip/todo，PGlite 記憶體 fixture；不是真正雙 connection concurrency／Supabase 整合證據 |
| `npm run test:scripts` | 0；18 PASS、0 fail/skip/todo |
| `pgrep -f playwright` | 命中本次 Codex／shell，process comm 核對無 Playwright/node runner；沒有與其他 e2e 共跑 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | 1，**BLOCKED**；唯一一次呼叫在 playwright.config.ts 選 loopback port 時 `listen EPERM 127.0.0.1`／spawnSync EPERM，0 cases 執行，沒有 browser PASS/FAIL/expected-fail/skip 統計；未重跑 |
| `npm run test:e2e:clean` | 0；已清理 artifacts／server snapshots |
| `git diff --check` | 0 |

未執行 `npm run build`。完整機器輸出暫存 `/tmp/rc8-*.log`（只含本地合成測試），本表保留可交接摘要，不依賴暫存檔長期存在。

## 剩餘 blockers 與責任

| 狀態／責任 | 尚未完成的具體 gate／下一步 |
|---|---|
| BLOCKED — coordinator／local environment owner | 沙箱禁止 loopback listen；安排可綁 127.0.0.1 的授權本地環境，另行執行完整 e2e 與 clean。本輪已用掉唯一一次呼叫，不重跑。新增 session／ticket／dirty／Plan／mobile browser cases 均 NOT VERIFIED；既有 mobile sidebar expected failure、touch drag coverage 仍屬已知限制 |
| BLOCKER — Owner | urgent Realtime drop 尚未正式套用；確認前後只有 itinerary membership 改變，再用真實 subscriber 驗證已不收變更。Data API OFF 本身不是 Realtime gate |
| BLOCKER — Owner | fresh 可還原備份／checksum／離線 photo+cover reconcile、物件差異與 snapshot skew 核對；Storage/R2 privacy、signed URL／reference／CRUD caller gates 仍未在正式驗證 |
| BLOCKER — Owner | 執行 preflight：八表 fresh drift、五表未涵蓋 default/constraints、Auth/Storage SDK、UUID 函式 schema／ACL、views/functions/triggers／role/default ACL。public UUID fallback 已本地測，但正式 ACL 仍 NOT VERIFIED |
| BLOCKER — Owner | 依 runbook 00100→00500→00600→00200／validation，private caller sessions 驗 anon/U/A/B/admin。00600 duplicates 非零立即停止交 Owner 決定，不修資料；實際 PostgreSQL 雙 connection 並行驗證未提供，不能以 PGlite 順序呼叫冒稱 |
| BLOCKER — Owner＋朋友測試者 | 真 Google OAuth、claim／refresh／sign-out／account switch、真 JWT/PostgREST、兩 session 共編／撤權、桌面＋真手機核心旅程／票券／相簿／帳務 smoke。mock 不能代替 |
| BLOCKER — coordinator | 審查本次未提交差異、SQL／rollback 依賴與最終候選 SHA/artifact，之後自行標 rc8；agent 不 commit/tag/push/merge/deploy |
| DEFER — Owner／coordinator | owner 確認目前無 unbound admin、無 NULL-group trips、無 duplicate user/email/ticket pairs；每次 preflight 重新核對。未來新增 unbound admin 要額外確認 privileged binding；hotfix 仍為群組歷史共編，不能宣稱 Phase-1 私人／同行權限已實作 |
| DEFER — agent／coordinator 後續任務 | 31 lint errors／6 warnings 的既有基線、手機首頁主題入口、touch drag 真機、可選 identity unique migration、完整 PostgreSQL concurrency；本輪不以刪測試／放寬規則解決。R2+DB 刪除非原子與已簽連結到期前仍有效的限制保留 |

## 變更檔案

- `app/globals.css`
- `app/trip/[id]/journal/page.tsx`
- `app/trip/[id]/photos/page.tsx`
- `app/trip/[id]/plan/page.tsx`
- `docs/database/SCHEMA.md`
- `docs/hotfix/HOTFIX_1_0_ACCEPTANCE.md`
- `docs/hotfix/HOTFIX_1_0_DEPLOYMENT.md`
- `docs/hotfix/HOTFIX_1_0_DESIGN.md`
- `docs/hotfix/HOTFIX_1_0_RUNBOOK.md`
- `docs/hotfix/HOTFIX_RC8_READINESS.md`
- `features/auth/sessionBoundary.test.ts`
- `features/auth/sessionBoundary.ts`
- `features/auth/useSessionMutation.ts`
- `features/itinerary/api.ts`
- `features/itinerary/ticketStatus.test.ts`
- `features/itinerary/ticketStatus.ts`
- `features/journal/autosave.test.ts`
- `features/plan/hooks/usePlanData.ts`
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
- `tests/db/rc8-security.test.mjs`
- `tests/db/realtime-publication.test.mjs`
- `tests/db/storage-media.test.mjs`
- `tests/e2e/mock.ts`
- `tests/e2e/photos.spec.ts`
- `tests/e2e/r5-session.spec.ts`
- `tests/e2e/rc8-regressions.spec.ts`

完整 changed-file lint command：

```sh
npx --no-install eslint 'app/trip/[id]/journal/page.tsx' 'app/trip/[id]/photos/page.tsx' 'app/trip/[id]/plan/page.tsx' 'features/auth/sessionBoundary.test.ts' 'features/auth/sessionBoundary.ts' 'features/auth/useSessionMutation.ts' 'features/itinerary/api.ts' 'features/itinerary/ticketStatus.test.ts' 'features/itinerary/ticketStatus.ts' 'features/journal/autosave.test.ts' 'features/plan/hooks/usePlanData.ts' 'tests/db/baseline.test.mjs' 'tests/db/bootstrap.mjs' 'tests/db/hotfix-rls.test.mjs' 'tests/db/rc8-security.test.mjs' 'tests/db/realtime-publication.test.mjs' 'tests/db/storage-media.test.mjs' 'tests/e2e/mock.ts' 'tests/e2e/photos.spec.ts' 'tests/e2e/r5-session.spec.ts' 'tests/e2e/rc8-regressions.spec.ts'
```


## R11 三項 Medium 修正 — 2026-12-25

已完整閱讀獨立審查 R11。以下僅記錄本輪增量，保留全部先前 RC8 未提交工作。**維持 NO-GO：本輪 browser 因 loopback EPERM 尚未執行，正式 gates 亦未完成。** 沒有讀取真實 .env／憑證、連線正式服務、使用 registry、commit/tag/push/merge；沒有變更 SQL 或新增 schema 欄位依賴。正式 Data API OFF、hotfix SQL 先套用及 fingerprint-only 限制沿用前文。

| R11 finding | 修正與決策 | 測試與規格依據 |
|---|---|---|
| Medium 1：Plan 背景錯誤卸載住宿編輯器 | 無 cached bundle 才整頁錯誤；有 cached bundle 保留同一看板／住宿編輯器與 local dirty state，inline error＋重試。fieldset 停用看板／modal 控制項，住宿 save、drag/drop、表單、confirmation 後及批次匯入下一筆另檢查最新錯誤狀態。Header 導覽／重試可用，成功重抓才恢復編輯。`usePlanData` 已保留 TanStack cached data 並拋出三查詢錯誤，本輪無須改其 query contract | `features/journal/r11.test.ts` 執行實際 PlanPage／AccommodationCell handlers：dirty→background error→retry 保留輸入，錯誤期間 save／舊 drag callback 零寫入；另驗初始無資料 error。`rc8-regressions.spec.ts` 新增相同 browser 序列與 retry 後 save。§2.1(6)、§8、A12 |
| Medium 2：journal 離頁／換日失敗丟草稿 | 新增 memory-only store，key 為 `(session generation, user id, trip id, day)`；每次輸入立即保留，client navigation 返回／切回原日優先還原，提供「重試儲存」。成功只清除同一 snapshot，新版草稿不被舊 callback 清掉；hook 層在頁面卸載後也清理成功稿。session reset／logout 清空 store，保留原 timer cancel、abort、generation assert。選擇記憶體是本輪允許的持久化方式；**完整 reload／關閉分頁不保留草稿**，不宣稱離線持久儲存 | 實際 JournalPage 測試：同帳號 unmount→return、換日 save error→返回原日→retry→成功清除；logout 後 B／A 均無 A 草稿、stale callback 不可重建；trip/day 隔離、空字串稿、同 user refresh、reset、相同文字的新 snapshot。實際 hook 測卸載後成功清除／失敗保留／舊成功不清新版。browser 新增導覽恢復＋logout 及換日失敗重試。§2.1(6)、A07/A12 |
| Medium 3：journal 逆序完成覆寫新版 | 全域共用同一 session/trip/day queue，跨 hook instance／remount 只有一筆 in-flight；等待中的內容合併至最新版本，等候者隨該版本一起成功／失敗。每個 job 經原 session operation 執行，reset 拒絕 queued jobs，舊 session completion 無法啟動新帳號寫入。不同天／旅程可獨立儲存；失敗仍可重試。這是同一瀏覽器 session 的排序保護，未宣稱跨裝置／多使用者 DB 版本衝突已完成 | 實際 useSaveJournal hook 接對抗式 API：hold v1，v2/v3 若送出會立即先完成；修正後只啟動 v1、待完成才送最新 v3，最終 applied=`[v1,v3]`。另測獨立天數、失敗重試、logout 取消 queue。保留原 in-order browser case，另新增 hold v1 超過 v2 debounce→確認 v2 未送出→release→DB 最終 v2 的案例。§2.1(6)、A12 |

先補回歸再修正：修正前的實際 page/hook source 已重現還原只剩 server 舊稿、cached error 缺住宿編輯器、v1/v2/v3 同時送出（`/tmp/r11-behavior-red.log`）；queue contract 在尚無實作時也失敗。原 `autosave.test.ts` 的跨帳號／A→B→A／unmount／refresh 斷言全部保留；刻意不安全的負向 fixture 額外繞過新 draft-store guard，繼續重現舊 timer-only 缺陷，正向案例使用完整未改寫 source。沒有弱化、刪除或 skip 測試。

### 本輪精確驗證結果

| Exact command | Exit／結果 |
|---|---|
| `npm run typecheck` | 0 |
| 下方完整 changed-file ESLint command（9 files） | 1；**2 個既有 errors／1 個既有 warning**，與本輪開始的 RC8 範圍相同，零新增診斷。兩個 Day 0 effects 為 `react-hooks/set-state-in-effect`，journal effect 缺 `activeDay` 為既有 warning；未停用規則 |
| `npm test` | 0；33 test files PASS，0 fail/skip/cancel/todo |
| `node --experimental-strip-types --test --test-isolation=none "features/**/*.test.ts" "lib/**/*.test.ts"` | 0；**247 PASS，0 fail/skip/cancel/todo**；含新增 R11 7 項，既有 240 項保留 |
| `npm run test:db` | 0；**54 PASS，0 fail/skip/cancel/todo**；PGlite 記憶體 fixtures |
| `npm run test:scripts` | 0；**18 PASS，0 fail/skip/cancel/todo** |
| `npm_config_offline=true LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npx --no-install playwright test tests/e2e/rc8-regressions.spec.ts tests/e2e/r5-session.spec.ts` | 1；本輪唯一一次，設定選 loopback port 時 **`listen EPERM 127.0.0.1`／spawnSync EPERM**；**0 cases 執行**，無 browser PASS/FAIL/skip 統計，未重跑 |
| `npm run test:e2e:clean` | 0；已清理 artifacts／server snapshots |
| `git diff --check` | 0 |

```sh
npm_config_offline=true npx --no-install eslint 'app/trip/[id]/journal/page.tsx' 'app/trip/[id]/plan/page.tsx' features/journal/drafts.ts features/journal/saveQueue.ts features/journal/hooks/useSaveJournal.ts features/journal/r11.test.ts features/journal/autosave.test.ts tests/e2e/rc8-regressions.spec.ts tests/e2e/r5-session.spec.ts
```

本輪輸出暫存 `/tmp/r11-{typecheck,lint,unit,unit-expanded,db,scripts,e2e,e2e-clean}.log`，上表可獨立交接，不以暫存檔作長期證據。

### 本輪變更檔案與尚未完成項目

- `app/trip/[id]/plan/page.tsx`
- `app/trip/[id]/journal/page.tsx`
- `features/journal/hooks/useSaveJournal.ts`
- `features/journal/drafts.ts`（新增）
- `features/journal/saveQueue.ts`（新增）
- `features/journal/r11.test.ts`（新增）
- `features/journal/autosave.test.ts`（保留本輪前既有 untracked RC8 測試）
- `tests/e2e/rc8-regressions.spec.ts`（保留本輪前既有 untracked RC8 測試）
- `tests/e2e/r5-session.spec.ts`
- `docs/hotfix/HOTFIX_RC8_READINESS.md`
- `docs/hotfix/HOTFIX_1_0_ACCEPTANCE.md`

Coordinator 仍需在可綁 loopback 的環境執行上述兩份 browser specs 並 clean；本輪新增的 4 cases × 3 projects（12 cases）及兩檔其餘案例皆 NOT VERIFIED，不能以記憶體 handler 測試代替實際瀏覽器。前文 Owner 的 Realtime、fresh preflight／備份 reconcile、OAuth／JWT／Storage/R2、真手機與雙 session gates 不變；沒有執行 build 或任何正式操作。全部變更維持未提交。
