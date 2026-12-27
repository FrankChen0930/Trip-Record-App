# 重送收據解析與獨立 DB 驗收

本次工具提交 `cfcfe9e`。已證實 harness 有 Flight 解析缺陷，合成重現可讓內容相同的收據在舊 parser 比較失敗。程式路徑要求同 hash 重送回傳既存收據，沒有找到會在此分支重寫收據或新增候選的程式。原六次瀏覽器回應全文與完整 diff 沒有保存，因此不能反推它們實際用了哪個 Flight 引用，也不能將當時尚未執行的 DB 比對補稱通過。真 p 仍須下方一輪重驗；日常 C 升級判斷不變。

## 程式證據與原因

- 舊版 `7dc84ec:scripts/import/browser-perf-auth.mjs:11` 逐行 JSON.parse，只以 `ok/data.batchId/data.createdIds` 找第一個物件。它沒解 Flight 的 `$<hex-id>:<path>` 引用，也沒沿 `0.a` 找真正 action 結果。兩個線路形狀可不同，但 decoded receipt 必須完全相同。新版 `scripts/import/browser-perf-auth.mjs:15` 從根 action 結果解開 promise、object/path 引用與 `$$` 字串跳脫，保留所有欄位；不認識、缺失、循環或超過界限就失敗，不回退掃其他物件。
- `app/trip/[id]/import/actions.ts:34` 的 `result` 只包 `{ok:true,data:...}`；`:52` 的 applyMock 先取原 preview，再直接回傳 service.apply。沒有回傳 preview 作重送結果的分支。`lib/import/service.ts:17` 的 Preview 沒有 batchId／createdIds，舊 parser 也不會單憑 digest／pending 就選到 preview。
- **digest 與 pending 本來就是 Receipt 欄位**（`lib/import/service.ts:18`），看到這兩個名稱不能斷定拿到錯物件。pending 保留未選的八筆；不可以為通過而刪除或忽略它。
- `lib/import/service.ts:83` 的 apply 每次重新授權、驗 preview 與 confirmation hash、查既存收據、比 content digest、重新 read；`:93` 重新檢查 scope，`:96` 對已套用 hash 直接 `return prior`。並行提交的查核也在 `:101` 回傳 raced receipt。這些步驟本次全未改。
- `lib/import/supabase.ts:33` 的 find 從本人完整 history 找 requestId；`:38` apply 直接回傳 RPC 的 Receipt；`:41` history 使用 app_import_history。首次 apply 與從 history 取回的物件，在 JS 記憶體與 Flight 中不需共用參照位置。
- `supabase/phase4/20261226000800_review_fixes.sql:28` 對既存 applied hash 直接回傳 `b.receipt`；首次建立／寫入回傳收據在該函式處理。reviewed Phase 4A.1 只改 read，沒有改此 apply。SQL 與 RPC 契約本次未改。
- 本機安裝的 React Flight 實作也明確有參照語義：`node_modules/next/dist/compiled/react-server-dom-webpack/cjs/react-server-dom-webpack-server.node.development.js:2464` 記錄 dedupe map，`:2865` 回傳已存在 reference；對應 client 檔的 `:2706` 依 hex id/path 取 outlined model，`:2964` 解析 `$`、`$$`、`$@`。此為本機原始碼查核，沒有安裝或改套件。

結論是已重現並修正解析缺陷；1806 與 8279 bytes 的差距與引用／內嵌形狀差異相容，不能單憑大小證明此六次的確切原因，也不能據此宣稱 DB 沒有重複。DB-level correct-real 的通過是另一條路徑的證據，不取代瀏覽器重送快照。

## 保留的斷言與新增證據

`tests/local/p-perf-production.ts:195` 解兩張完整收據，要求首次 createdIds 長度 3、兩次 createdIds 完全相等，及整張收據 deep equality。`:200` 的第二個檢查要求完整 dataSnapshot 完全相等及 replay_diff=0；trip/version、候選、votes、memos、plans、itinerary 都比較。重新載入的收據與 DB 驗收也保留。前段失敗仍不執行後段，六次 attempt 的既有控制流程不變。

`verifyReplay`（`scripts/import/p4a2-evidence.mjs:61`）總是嘗試 receipt 與 database 兩個檢查，分別記錄後才將失敗交回 stage。解析、receipt equality、HTTP 或網路失敗都不會跳過第二個 DB 檢查。attempt CSV／JSON 新增 `resend_receipt_outcome` 與 `resend_database_outcome`；DB 失敗不會被 receipt 失敗蓋住。連 DB 都不可讀時記 failure，不能填 replay_diff=0。

完整錯誤保留於 `browser-desktop-chromium.evidence.jsonl` 的 `assertion_error.error` 與 `replay_check.error`。每個訊息先移除 ANSI／控制字元、JWT、URI 密碼及明文／引號 credentials，再以 UTF-8 **8192 bytes** 截斷，保留換行、bytes、truncated。CSV 的 300 字摘要不再是唯一證據。preview／confirm_preview／confirm 也在短摘要前捕捉完整 assertion。檔案仍受既有 4 MiB writer 上限保護；不保存原始 RSC、request body、headers 或登入資料。

合成測試包含：首次 apply 引用 pending/target/warnings、重送內嵌相同收據、其他 history 收據排在 action 前面、拒絕／缺參照／循環／不完整結果、保留 digest/pending/createdIds 的真實差異、8 KiB diff 與遮罩、receipt 與 DB 同時失敗，以及短摘要前取得原始錯誤。舊 parser 下新增四案為 1 pass／3 fail；修正後四案全 pass。

## 本機檢查

沒有執行 build、Docker、Supabase CLI、App、真 DB 或真瀏覽器。使用 test-driven-development 與 verification-before-completion 核對失敗重現及結果。

| 命令 | 實際結果 |
| --- | --- |
| `npm run typecheck` | exit 0，無型別診斷 |
| 下列變更檔 ESLint | exit 0，0 errors／0 warnings |
| `npm test` | exit 0；Node 輸出 91 個檔案層級結果，91 pass／0 fail／0 skipped／0 cancelled；不冒稱 91 個內層 assertion |
| `npm run test:scripts` | 沙箱內 exit 1，219 pass／21 fail（子程序／loopback EPERM 及其衍生失敗）；原命令放寬沙箱後 exit 0，240 pass／0 fail／0 skipped／0 cancelled |
| 下列 Playwright `--list` | exit 0，Total: 1 test in 1 file；200-resend 桌機 first + five warm，沒有啟動瀏覽器 |
| `git diff --check` | exit 0 |

```bash
npx eslint scripts/import/browser-perf-auth.mjs scripts/import/browser-perf-auth.test.mjs scripts/import/p4a2-plan.mjs scripts/import/p4a2-plan.test.mjs scripts/import/p4a2-evidence.mjs scripts/import/p4a2-diagnostic.test.mjs scripts/import/browser-perf.test.ts scripts/local/perf-dev-log.mjs tests/local/p-perf-production.ts tests/local/perf-measurement.ts
env LOCAL_LAYER=p LOCAL_APP_URL=http://127.0.0.1:3200 PERF_MODE=development-diagnostic PERF_ROUND=200-resend PERF_OUTPUT=/tmp/p4a2-resend-list LOCAL_PERF_DEVICE=desktop-chromium npx playwright test --config=playwright.p4a2.config.ts --list
```

reviewed apply SHA-256 仍為 `a7555fb7ab31d2c7cd57523f3ff08321a6be2398959edbc65fbcbaf3e283f435`，rollback 仍為 `d9c3930f0a88f31dc0a54f1e0a7b7a3fc27e826183bfd56fbfac321bf08c36ff`，與 perf-only.json 相同。未使用 277047e 提案。

## Coordinator：只重跑一輪桌機

沿用目前 disposable p 與 reviewed SQL；不重建、不 seed、不套 SQL。保留 `perf-dev-loader-fix/200-r1..r3`。先在舊 App 原終端正常 Ctrl-C，只停止本 worktree 的 3200；新 launcher 綁定目前 HEAD，兩筆新提交完成後再啟動。下列命令由 coordinator 依序執行；若空間或隔離前置條件失敗，先停止處理，不降低門檻。

測試終端先執行：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
git status --short
git log -2 --format='%h %s'
export P4A2_RESEND_OUT=/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-resend-fix
test ! -e "$P4A2_RESEND_OUT" || exit 1
node --input-type=module -e 'import { preflight } from "./scripts/local/local-preflight.mjs"; if (!await preflight("p", 3200, console.log, { resume: true })) process.exitCode = 1;'
node scripts/local/perf-sql.mjs --layer p status
mkdir -m 700 "$P4A2_RESEND_OUT"
```

preflight 使用既有 resume 檢查，只接受已核對為本 p 容器的 loopback 埠；3200 仍須空閒。status 必須仍為 applied。另開 App 終端啟動，等 Ready：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node scripts/local/perf-dev-log.mjs --out /home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-resend-fix
```

回測試終端，App Ready 後執行唯一量測命令，再查狀態；兩個命令分別記 exit code，量測失敗也保留資料：

```bash
export LOCAL_LAYER=p
export LOCAL_APP_URL=http://127.0.0.1:3200
export PERF_MODE=development-diagnostic
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
node --experimental-strip-types scripts/import/p4a2-run.mjs --mode dev-diagnostic --round 200-resend --out "$P4A2_RESEND_OUT"
node scripts/local/perf-sql.mjs --layer p status
```

`200-resend` 僅開桌機，200 筆，首輪加五次暖機；原正式矩陣與三輪 diagnostic 計畫不變。driver 仍驗 reviewed MD5、PG17、authenticated 8 秒、track_functions=none、同 worktree／SHA 的 dev marker，並收集獨立資源／activity／server logs。這輪不跑手機、direct bench 或 build。舊分析器預設只分析三輪矩陣，這次直接使用 `200-resend/summary.csv` 與桌機 attempts/evidence，避免把專項併入三輪效能矩陣。

驗收六次皆 preview／confirm_preview／confirm／resend success，write_diff=3、replay_diff=0、resend_receipt_outcome=success、resend_database_outcome=success，並核對每次 resend 的 db_diff 全部 unchanged=true。若失敗，查看同 attempt 的兩個 replay_check 與 assertion_error；不能用 HTTP 200 或 DB-level correct-real 代替這輪結果。結束後在 App 終端正常 Ctrl-C。

尚未驗證：修正後真 p action/RSC、六次 DB snapshot、重新載入收據、production-build 效能與日常 C 升級。本文件不授權後兩者，也不回填舊六次未知的 duplication 結果。
