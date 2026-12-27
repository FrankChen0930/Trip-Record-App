# SQL worker 離線檢查與待驗證項目

工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-fin`，分支 `wt/p4a2-sql`，基底 0e65c56。本輪只改指定工具、tests/db 新增斷言及 phase4a2 SQL 文件；reviewed SQL／rollback／manifest、App、RPC、permissions、套件及環境檔沒有修改。未執行 build、Docker、Supabase CLI、真 p／B／C 或 Playwright browser；test:scripts 既有測試只會離線列出 Playwright 案例，不啟動瀏覽器。

| 命令 | 實際結果 | 本機紀錄（非公開交付內容） |
| --- | --- | --- |
| `npm run typecheck` | exit 0，0 型別錯誤；最終再驗相同 | `/tmp/p4a2-typecheck-final.log` |
| `npx eslint scripts/import/oracle-*.mjs scripts/import/rehearse-*.mjs scripts/import/correct-real.mjs scripts/local/test-db-real*.mjs tests/db/{reviewed-*,oracle-read.test,feature-c01.test,feature-c08.test,import-adapter.test,import-read-perf.test,real-postgres,usage-sources-fixture}.mjs` | exit 0，0 errors／0 warnings | `/tmp/p4a2-eslint-complete.log` |
| `npm test` | exit 0，796 pass／0 fail／0 skipped | `/tmp/p4a2-unit-unrestricted.log` |
| `npm run test:scripts` | 最終 exit 0，211 pass／0 fail／0 skipped | `/tmp/p4a2-scripts-complete.log` |
| `DB_TEST_REVIEWED_SQL=1 npm run test:db` | exit 0，PGlite 254 pass／0 fail／0 skipped；按 SQL_COVERAGE 分類，不能全算新版覆蓋 | `/tmp/p4a2-db-reviewed.log` |
| `npm run test:db` | exit 0，PGlite 254 pass／0 fail／0 skipped；保留原版 setup | `/tmp/p4a2-db-original.log` |
| `DB_TEST_REVIEWED_SQL=1 node --experimental-strip-types --test --test-isolation=none tests/db/import-adapter.test.mjs tests/db/import-read-perf.test.mjs tests/db/feature-c01.test.mjs tests/db/feature-c08.test.mjs tests/db/oracle-read.test.mjs tests/db/reviewed-concurrency.test.mjs` | exit 0，32 pass／0 fail／0 skipped，含逐案 metadata proof | `/tmp/p4a2-reviewed-proof-final.log` |
| `DB_TEST_REVIEWED_SQL=1 node --experimental-strip-types --test --test-isolation=none tests/db/oracle-read.test.mjs` | 最後增加兩筆 records 的反向 seq 排序後，exit 0，1 pass／0 fail／0 skipped | `/tmp/p4a2-oracle-order-final.log` |
| `node --experimental-strip-types --test --test-isolation=none scripts/local/test-db-real.test.mjs scripts/import/oracle-read.test.mjs scripts/import/rehearse-upgrade.test.mjs` | exit 0，6 pass／0 fail／0 skipped | `/tmp/p4a2-pure-complete.log` |
| `git diff --check` | exit 0 | 無大檔輸出 |

完整 DB suite 在最後加強 records 排序前已通過；該加強只修改新 oracle／其 fixture 與純測試，之後另跑上列 oracle 1/1 及純測試 6/6。metadata proof 最後增添固定 console 標記後，也以六個適用檔案 32/32 再驗。沒有把這些重疊案例加總成獨立覆蓋數。真 PostgreSQL 的雙 backend 分支、PG17 的完整新模式及 p 身份／重啟／資料保存仍未執行。

初次沙箱內 `npm test` 只看到 91 個檔案外層通過；允許測試子程序後原命令重新執行，才取得 796 個實際案例。初次沙箱內 test:scripts 190 pass／19 fail，既有子程序測試取得空輸出；允許子程序後第一次 208 pass／1 fail，`bounded desktop-chromium starts the servers used by every base-suite spec` 在既有 10000ms 上限返回 status=null（實際約 10022ms）。未修改該測試、斷言或上限。單獨完整重跑先得 209/209；新增 runner 的兩項結果判定測試後最終 211/211。保留 `/tmp/p4a2-scripts.log`、`/tmp/p4a2-scripts-unrestricted.log`、`/tmp/p4a2-scripts-final.log`，不抹除失敗，也不將它歸因於 DB／App。

開發中兩次失敗亦保留：最初使用 beforeEach 在 `--test-isolation=none` 跨檔生效，碰到另一組 rollback 後的 ACL 而失敗；改成在各案例內明確呼叫 proveReviewed，沒有改原斷言。oracle 初稿錯把新 seed 的 trigger state 當 unknown；依 seed 安裝順序及既有 field_state trigger 改為 value／missing／cleared，完整 view 比對後通過。只修測試預期，未改 SQL。

協調者的精確指令、前置狀態及順序在 [SQL_RUNBOOK.md](SQL_RUNBOOK.md)。先完成獨立 PG17 新模式，再在隔離 p 建 seed、套 reviewed 跑 correct-real 留既有收據、rollback、snapshot／apply／verify、精確 p DB restart／verify／rollback、重套 reviewed、oracle。將真庫輸出回填 [SQL_COVERAGE.md](SQL_COVERAGE.md)，保留 p/rehearsal 的去識別摘要。所有日常 C 行動仍是 [UPGRADE_C.md](UPGRADE_C.md) 的 NOT executed 清單，需擁有者另行授權及經審查的 C 執行入口；本輪沒有繞過 p-only guard。
