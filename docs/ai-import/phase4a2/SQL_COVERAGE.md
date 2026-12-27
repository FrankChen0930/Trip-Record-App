# Reviewed SQL 實際覆蓋分類

本輪 worker 已跑 `DB_TEST_REVIEWED_SQL=1 npm run test:db`：**PGlite 254 pass／0 fail／0 skipped，exit 0**。此總數只表示完整回歸通過，不表示 254 項都呼叫新版 read。真 PostgreSQL 17／真 p 尚未執行；協調者必須在此表另填結果，不以 PGlite 取代。原模式及最終離線檢查見 SQL_CHECKS.md。

啟用位置：import-adapter／feature-c08 在完整 manifest 後呼叫 applyReviewed；feature-c01 經 usage-sources-fixture；新增 oracle／concurrency 各自套 manifest。每案開始 proveReviewed，檢查 prosrc md5=`e47f7a2468fab08224dcfaf302bad3af`、app_import_adapter／NOLOGIN／NOSUPERUSER／NOBYPASSRLS／NOINHERIT、SECURITY DEFINER、空 search_path、authenticated EXECUTE、anon／PUBLIC 拒絕；套用前後另外比全部 helper／ACL。usage-sources-fixture 也被 feature-a09 共用，該組雖在新版已安裝狀態執行，仍不算 read 覆蓋。

| 測試檔（未特別列出時指全部案例） | 分類 | PGlite 本輪 | 真 PG17 本輪 | 理由 |
| --- | --- | --- | --- | --- |
| `baseline.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `batch1-companion-access.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `batch3-travel-money.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `batch4-records-archive.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `feature-a09.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 共用 fixture 會安裝 reviewed；只驗 Storage usage，沒有 read 呼叫，故不計新版覆蓋 |
| `feature-b06.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `feature-b07.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `feature-b11.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `feature-b12.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `feature-c01.test.mjs` | reviewed／不適用 | 5/5 PASS | 待協調者 | 第 1、3 案 prepare 呼叫 read；其餘只驗 sources／undo／recycle |
| `feature-c08.test.mjs` | reviewed／不適用 | 6/6 PASS | 待協調者 | 第 1 案驗 deleted places 不可見；其餘不呼叫 read |
| `hotfix-rls.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `import-adapter.test.mjs` | reviewed（末案為 rollback） | 18/18 PASS | 待協調者 | 見下方逐案；每案開始證指紋／ACL |
| `import-batches.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 早期 public import ledger／app_apply_import，不是 app_import_read adapter；保留其安裝及 rollback |
| `import-read-perf.test.mjs` | 原版設計＋reviewed 切換 | 1/1 PASS | 待協調者 | 保留原版 baseline；apply／rollback 各兩次，每次 apply 後強制證 reviewed metadata |
| `local-supabase.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 只驗 in-memory B／C manifest／seed／policy 指紋，不呼叫 read；不是連線日常 B／C |
| `local-upgrade.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 升級交易工具及 migration prefix；PGlite 路徑原測試，真 PG runner 原設計排除 |
| `multi-currency.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `oracle-read.test.mjs` | reviewed | 1/1 PASS | 待協調者 | 200 筆兩角色、欄位／版本／幣別／零元、限制列／刪除／私人 records；每輪先證指紋 |
| `phase1-membership.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `phase1-operations.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `pretrip.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `r14-travel-money.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `rc8-security.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `realtime-publication.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `reviewed-concurrency.test.mjs` | reviewed | 1/1 PASS | 待協調者 | 三筆確認／重送；PGlite 序列，真 PG 使用兩條 backend，先各證指紋 |
| `shared-memos.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `staging-layers.test.mjs` | 原版設計 | 1/1 PASS | 待協調者 | A→B→rollback→B→C、reset／重建及安裝預設關閉；不能預先置換原 manifest |
| `storage-media.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |
| `travel-bookings.test.mjs` | 不適用 | PASS（含於 254） | 待協調者 | 未呼叫 app_import_read；沿原 schema／manifest 驗對應功能 |

以下把直接／間接呼叫 read 的群組逐案列出。`reviewed` 表示本案先證新版生效且有實際 read 路徑；只在安裝新版時驗其他功能的案例仍列不適用。

| 檔案／案例 | 分類 | PGlite | 原因／邊界 |
| --- | --- | --- | --- |
| `import-adapter.test.mjs` #1：installation defaults disabled; every RPC denies; anon cannot execute | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #2：snapshot, transactional apply, persistent receipt and replay/content conflict | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #3：candidate source RLS, direct delete guard, edited rows protected, repeated undo no-op | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #4：real ImportService unknown legacy blanks require confirmation, known NULL fills; clears/zero/false/N/A conflict | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #5：NULL identity fill undo restores mapped place ID and metadata; money unit survives legacy price mapping | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #6：partial commits persist per ref and later confirmation adds only pending; fresh repository reads receipts | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #7：itinerary is only a non-active draft; plan limit and foreign/active plan IDs fail atomically | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #8：undo protects voted/listed/privately noted/placed candidates and edited draft children | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #9：undo removes a candidate whose only placement is in the recycle bin; that activity stays restorable | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #10：undo keeps a candidate its importer annotated later; a cleared note no longer blocks | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #11：filling a price adopts its currency; undo restores it; snapshots report the candidate currency | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #12：bundled preview reuses complete actor history and returns the unchanged real snapshot without writes | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #13：kill switch/global disable/maintenance/legacy/archived/inactive deny even replay/history/undo | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #14：persist guide/checklist payloads and per-item sources; source RLS never exposes another author personal sources | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #15：reverse dependency order maps place onto one trip candidate; edited child protects candidate and draft parent | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #16：record versions detect edit-and-restore; unregistered/mutated plan and foreign fill refuse | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #17：stale snapshot, outsider, foreign trip and revoked member fail closed | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `import-adapter.test.mjs` #18：rollback closes every entry point and preserves business rows, field state, sources and receipts | reviewed→rollback 設計 | PASS | 先證新版，再依原 rollback 撤銷 RPC；驗 42501 及資料保留，不把拒絕執行算成功 read |
| `feature-c01.test.mjs` #1：C01 applied source claims derive exact request values and adopted value; replay stays idempotent | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `feature-c01.test.mjs` #2：C01 another member cannot see private source, value, existence or private-only conflict; outsider/anon denied | 不適用 | PASS | 只驗來源／undo／recycle；有安裝新版 proof，但本案沒有 read 呼叫 |
| `feature-c01.test.mjs` #3：C01 rejected conflicts preserve adopted value and create no sources or batch; dates never refreshed | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `feature-c01.test.mjs` #4：C01 real undo removes its claims and replay does not resurrect them; unknown ledger stays unrecorded | 不適用 | PASS | 只驗來源／undo／recycle；有安裝新版 proof，但本案沒有 read 呼叫 |
| `feature-c01.test.mjs` #5：C01 recycled candidates and direct source reads stay hidden; rollback and forward replay fail closed | 不適用 | PASS | 只驗來源／undo／recycle；有安裝新版 proof，但本案沒有 read 呼叫 |
| `feature-c08.test.mjs` #1：C08 all five kinds use RPC, retain physical rows, hide every ordinary/formal/draft/shared read and totals | reviewed | PASS | read／prepare／apply 使用新版；原斷言不變 |
| `feature-c08.test.mjs` #2：C08 outsiders, other circle, anonymous, revoked member, private owner and stale version denied | 不適用 | PASS | 只驗回收、restore、帳務或 snapshot CAS；本案沒有 read 呼叫 |
| `feature-c08.test.mjs` #3：C08 one-off current companion can restore shared rows; parents first, ownership rechecked, persistence and expiry enforced | 不適用 | PASS | 只驗回收、restore、帳務或 snapshot CAS；本案沒有 read 呼叫 |
| `feature-c08.test.mjs` #4：C08 reference/payment/footprint checks protect rows and new links cannot target tombstones | 不適用 | PASS | 只驗回收、restore、帳務或 snapshot CAS；本案沒有 read 呼叫 |
| `feature-c08.test.mjs` #5：C08 formal snapshot restore is organizer-only, transactional CAS, creates lineage without changing paid/visit/shared records | 不適用 | PASS | 只驗回收、restore、帳務或 snapshot CAS；本案沒有 read 呼叫 |
| `feature-c08.test.mjs` #6：C08 archived trip forbids restore; additive replay and rollback retain hidden data and revoke RPC access | 不適用 | PASS | 只驗回收、restore、帳務或 snapshot CAS；本案沒有 read 呼叫 |
| `import-read-perf.test.mjs` #1：opt-in read retains RLS, actor records and exact metadata through rollback/reapply | 原版→reviewed→rollback→reviewed→rollback | PASS | 原 baseline／ACL mismatch、兩次新版 RLS／records／角色、兩次完整 rollback；不可整案計成純新版 |
| `oracle-read.test.mjs` #1：independent 200-row seed oracle covers ordering, currencies, zero/unknown, RLS fences and own records | reviewed | PASS | 獨立 seed 定義；200＋198 可見候選，兩角色、本人來源、版本、zero／null、fence／deleted／private 禁止集合 |
| `reviewed-concurrency.test.mjs` #1：same preview resend creates three rows once (two PostgreSQL backends; PGlite serializes) | reviewed | PASS | PGlite 單 backend 序列驗 idempotency；PG 雙 backend 真競爭仍待協調者 |

最低要求對照：匯入／版本衝突／撤權／重送／safe undo 見 import-adapter；角色與私人來源見 import-adapter、import-read-perf、oracle；soft-delete／recycle 見 feature-c08 #1、adapter recycle-undo、oracle；額外 RESTRICTIVE policy 見 import-read-perf 及 oracle。真雙連線 race 見 reviewed-concurrency（待真 PG）與 correct-real（待真 p）。沒有用序列 PGlite 宣稱真並行已驗。

協調者命令：`node scripts/local/test-db-real.mjs --with-reviewed-sql`。每檔 pass/fail、reviewed_proofs 與 metadata proof 必須保存；原版設計／不適用的通過數另外列。p oracle／演練命令及證據邊界見 SQL_RUNBOOK.md。
