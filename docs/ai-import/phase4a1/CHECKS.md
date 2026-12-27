# 離線驗證命令

程式內容 `2a42dcc`；文件後續提交不改程式。所有檢查在本 worktree，無 Docker 或真庫；最後 raw logs 保存於 `test-results/p4a1/checks/` 與本輪交接副本。npm test 的 MODULE_TYPELESS_PACKAGE_JSON 提示為既有狀態，未改 package。

```bash
npm run typecheck
npx eslint scripts/local/common.mjs scripts/local/local-start.mjs scripts/local/local-app.mjs scripts/local/local-preflight.mjs scripts/local/verify-support.mjs scripts/local/test-db-real.mjs scripts/local/verify-import.mjs scripts/local/verify.test.mjs scripts/local/perf-sql.mjs scripts/local/perf-layer.mjs scripts/local/perf.test.mjs scripts/import/real-fixture.mjs scripts/import/bench-real.mjs scripts/import/bench-real.test.mjs scripts/import/correct-real.mjs tests/db/import-read-perf.test.mjs tests/local/support.ts tests/local/p-perf.spec.ts playwright.local.config.ts
npm test
npm run test:scripts
npm run test:db
node --test tests/db/import-read-perf.test.mjs
node --experimental-strip-types --test scripts/local/perf.test.mjs
npx eslint scripts/local/perf-sql.mjs scripts/local/perf.test.mjs
npx eslint scripts/import/bench-real.mjs tests/local/p-perf.spec.ts
LOCAL_LAYER=p LOCAL_SUITE=p-perf LOCAL_APP_URL=http://127.0.0.1:3200 PERF_LABEL=original npx playwright test --config=playwright.local.config.ts --list
LOCAL_LAYER=p LOCAL_SUITE=p-perf LOCAL_APP_URL=http://127.0.0.1:3200 PERF_LABEL=original LOCAL_PERF_DEVICE=mobile-pixel npx playwright test --config=playwright.local.config.ts --list
git diff --check
```

結果依序：exit 0／exit 0（0 errors、0 warnings）／791 pass／181 pass／PGlite 252 pass／1 pass／6 pass／lint 0/0／lint 0/0／列出 5 案／列出 5 案／exit 0；所有實跑測試 0 fail、0 skipped。252 是原 manifest suites 加一個實際套用 reviewed SQL 的回歸案例；最後 focused 1 案與六個 guards 在 profiling 管理員修正後重跑。

原 full lint 後的 profiling 改動與最後 screenshot artifact 路徑增補已分別 lint；Playwright list 載入最後的桌機／手機 suite，沒有執行 browser。typecheck 的 tsconfig 不包含 tests/local，不能把它當成瀏覽器實跑。
