# R10 修正紀錄

日期：2026-12-25。基底 `feat/korea-upgrade-phase-1 @ fb1af82` 加既有未提交工作；單一 writer，所有變更保持未提交。審查來源為協調者指定的 R10（1 High、3 Medium）。以下僅為本機合成驗證，未讀真實環境檔或憑證、未連正式服務、未套用 SQL、未執行 build／commit／push／merge。

| 發現 | 修正與規格依據 | 回歸證據 |
|---|---|---|
| High：任一組管理員可列出／認領來源未知資料 | §1.1–1.2、§2.1、§7.2：SQL 在回傳前以 active Owner 過濾 NULL-group trips 與 owner-less favorites，指派亦驗 Owner 並 audit。來源未知不得以目的群組推定授權。保留 private、無推測同行、compare-and-set undo；rollback 不重開權限。server adapter 僅 controlled RPC＋最小投影，UI 明示範圍 | 先將錯誤的全站清單預期改為兩組管理員皆空，實測失敗後修復；兩組按已知 ID 指派至本組亦拒絕，Owner 可列出／指派／稽核／安全復原 |
| Medium：ledger 可被 authenticated 竄改 | §2.1、§6.4：撤銷一般客戶端 ledger INSERT／UPDATE／DELETE；專用 NOLOGIN／NOSUPERUSER／NOBYPASSRLS writer，只額外取得 ledger DML，RPC `search_path=''`。actor 由 auth.uid() 與 active mapped member 取得，檢查 target access；target grants／RLS 仍有效，undo 核對 actor／trip／memo member | authenticated 修改 content／receipt／before_row／written_row／undone、偽造 batch／item INSERT 皆拒；後續人工編輯受保護、同 ID 異內容衝突；撤 target INSERT 權限仍拒絕且無 receipt。rollback 移除 writer 與 RPC、保留 target rows |
| Medium：部分／零寫入提交封鎖後續確認 | §6.3–6.4：逐項保存成功 client_ref／target ID；成功 plan 重播只回既有結果；新 hash 確認僅補 pending，累計收據與撤銷快照原子更新。SQL content 不隨 selection 改變，items PK 防重複 | mixed 首次 1 新增、次次補正式項目 1 筆、第三次重播 0 額外寫入；preview 首次 0 寫入亦可完成；併發重試、舊版本失效、異內容衝突、撤權重試、prototype-shaped ref 與累計 undo 保留 |
| Medium：MOCK 內部狀態無界 | §2.1／§6.4：每區及全域 rows／places／receipts／changes／serialized bytes，固定一小時 TTL（存取與每分鐘清理）、60 actions/min、8 previews、20 history、50 workspaces。超額拒絕 staged apply／undo，不丟成功 ledger。這是 MOCK 程序安全限制，非 §2.2 正式產品配額 | 每個資源分別測每區／全域超額不成長；fake clock 驗證固定到期釋放、持續活動不續命、舊 entry 拒寫及 rate reset；preview/history 有界，舊批次仍可依 ID 撤銷 |

現有測試的調整：R10 明確指出 legacy triage 原測試編碼了 bug，因此更正全域清單／群組管理員認領預期，沒有保留該越權行為。SQL 原「只能 SECURITY INVOKER」實作斷言改為驗證專用 writer 不可登入、不具 superuser／BYPASSRLS，並新增 target ACL 實際拒絕測試；既有非同行、撤權、原子性、衝突與後續編輯保護斷言完整保留。未跳過或刪除測試。

## 實際驗證

每項 R10 的第一輪回歸都曾失敗：未知來源清單洩漏、ledger 預期拒絕卻成功、mixed 1≠2／preview 0≠2、容量預期拒絕卻成功。隨後才修改實作。追加邊界測試涵蓋舊歷史撤銷、特殊引用及 undo 的容量／到期 guard。

| 指令 | 最終結果 |
|---|---|
| `npm run typecheck` | exit 0；0 diagnostics |
| `npx eslint .` | exit 0；0 errors、5 既有 `no-img-element` warnings |
| `npm test` | exit 0；63 tests（測試檔層級）、63 pass、0 fail／skip／cancel |
| `npm run test:db` | exit 0；99 tests、99 pass、0 fail／skip／cancel |
| `npm run test:scripts` | exit 1；114 tests，104 pass、10 fail、0 skipped／cancelled；包含 loopback `listen EPERM`、子程序空輸出引發的 JSON／CLI 斷言失敗，未改測試或放寬沙箱限制 |
| `node --experimental-strip-types --test --test-isolation=none lib/import/service.test.ts lib/import/workspace.test.ts lib/server/legacy.test.ts` | exit 0；38 tests、38 pass、0 fail／skip／cancel |
| `node --test --test-isolation=none tests/db/import-batches.test.mjs` | exit 0；10 tests、10 pass、0 fail／skip／cancel；含 ledger rollback |
| `TRIP_E2E_PROJECTS=ai-import-mobile LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e -- --project=ai-import-mobile` | exit 0；1 passed、0 failed／skipped；22.0 秒（案例 8.3 秒），本次僅啟動一次 |
| `npm run test:e2e:clean` | exit 0；已移除 allowlist artifacts 與 E2E server snapshots |
| `git diff --check` | exit 0（最後交接再確認） |

E2E 啟動前，原守門檢查曾因其他瀏覽器測試 exit 75，沒有啟動本次 E2E。等待其結束後，唯一匹配為本次 Codex worker 自身（已核對 PID／PPID 程序祖先）；使用 `pgrep --ignore-ancestors -f '[p]laywright'` 排除自身祖先、確認沒有其他測試，才執行上述唯一一次 E2E。D: preflight 可用 78,681,572 KiB，超過 50 GiB 門檻。

`scripts` 失敗涉及 preflight-errors、reconcile、recovery、currency-isolation、e2e-ports、e2e-servers（2 項）、isolation（2 項）、validate-import CLI；其他合成測試通過。沒有把 scripts 的失敗改成 skip 或宣稱全綠。

## 檔案與交接邊界

本次變更（不包含原有未提交工作的其他檔案）：

- `app/trip/[id]/import/actions.ts`
- `features/management/Operations.tsx`、`features/management/api.ts`
- `lib/import/service.ts`、`lib/import/memory.ts`、`lib/import/service.test.ts`
- `lib/import/workspace.ts`、`lib/import/workspace.test.ts`
- `lib/server/legacy.ts`、`lib/server/legacy.test.ts`
- `supabase/phase1/20261226000600_legacy_triage.sql`、同名 `.rollback.sql`
- `supabase/phase3/20261226000400_import_batches.sql`、同名 `.rollback.sql`
- `tests/db/phase1-operations.test.mjs`、`tests/db/import-batches.test.mjs`
- `docs/ai-import/IMPORT_SERVICE.md`、`docs/phases/phase-1/CONTINUED_IMPLEMENTATION.md`、本文件

正式 Data API 保持 OFF，hotfix SQL 必須先套用。所有新 SQL 仍 DRAFT；production schema 僅 fingerprints，trips／members 為 DIFF，未驗證欄位與角色授權仍需 reconciliation。Owner preflight 回報 NULL-group trips 為 0，本次未連正式環境覆核。沒有可信 source-group 欄位，未知來源流程因此不提供群組管理員權限；不新增推論欄位。

正式 DB repository、session authorizer、settings 等多資料表 SQL、MCP 與多人 PostgreSQL 交易仍未整合。PGlite 不能證明真 Supabase／多 session 行為。MOCK caps 是序列化預算，並非 V8 heap 的精確量測；狀態及複製成本有上限。管理畫面三主題／手機完整瀏覽器驗收仍待協調者，這次只允許 ai-import project。回退可保持旗標 off 並逐檔審查本次改動；SQL 未套用，禁止自動 remote rollback。
