# 重新登入修正與既有 p 重跑

本次從 `47c290e` 修正示範驅動與 PG17 runner 摘要。沒有改 SQL、RLS、角色、8 秒 timeout、確認、版本或撤銷斷言。

`realRunner()` 每次重新取得合成 Auth 登入，舊 session 會失效。原先 HTTP／MCP 使用新 runner，內部撤銷仍使用舊 runner。現在兩趟旅程共用 `draftAuth` 的 session 取得函式；重新登入先取得新 session，再切換 runner，後續 prepare、confirm、execute、version 和 listActivity 都走新登入。第二趟從 base 複製時也使用同一函式，不會留在舊 runner。

新增回歸讓新登入撤銷舊 session。修正前在 requireMember 重現 INVALID_SESSION；修正後兩趟完成，另確認舊 session 仍被拒絕。PG17 runner 每檔及總計新增 `skip`，只轉印測試實際產生的 `PG17_TWO_BACKENDS_BLOCKED_LAST_SLOT_AND_EXACT_REPLAY` 診斷，不自行宣稱並行通過，也不改測試斷言。

本次檢查：

| 命令 | 結果 |
| --- | --- |
| `NODE_NO_WARNINGS=1 node --experimental-strip-types --test --test-isolation=none scripts/ai-ops/draft-write.test.mjs scripts/local/test-db-real.test.mjs` | exit 0；6 pass、0 fail、0 skip |
| `npm run typecheck` | exit 0；無診斷 |
| `npx --no-install eslint scripts/ai-ops/draft-demo.mjs scripts/ai-ops/draft-write.test.mjs scripts/local/test-db-real.mjs scripts/local/test-db-real.test.mjs` | exit 0；無診斷 |
| `env -u DB_TEST_URL NODE_NO_WARNINGS=1 node --experimental-strip-types --test --test-isolation=none tests/db/ai-ops-draft.test.mjs` | exit 0；9 pass、0 fail、1 skip（PGlite 無 PG17 雙 backend） |
| `NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/draft-demo.mjs --layer mock` | exit 1；sandbox 拒絕 listen 127.0.0.1，診斷為 EPERM；完整 transport 未驗 |
| `git diff --check` | exit 0 |

依本次指示只跑受影響測試；未跑完整 unit／scripts／DB suites、build、Docker、真 p 或 PG17 runner。直接呼叫的回歸通過不能代替 HTTP／MCP、Supabase Auth 或 PG17 真實驗收。

以下由協調者逐條執行，前條成功才繼續。使用目前已啟動、已 seed 且四層 SQL 都已套用的 p。**不要重跑 up、seed 或 apply。** 示範每次用新 UUID 建立兩趟旅程、午餐候選、正式方案及 requestId；失敗輪留下的合成旅程不會被下一輪當作新草案，因此可在同一 p 安全重跑。這項確認來自程式核對，尚待協調者真 p 驗證。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
set -euo pipefail
H=/home/frank/trip-record-handoffs/phase4c1-read-and-draft/run-20261228-1200
test "$(git branch --show-current)" = wt/p4b3-draft
test -z "$(git status --porcelain)"
git log -1 --format='%H %s'
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/draft-demo.mjs --layer mock | tee "$H/logs/p-b3-relogin-mock.log"
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/draft-demo.mjs --layer p | tee "$H/logs/p-b3-relogin-demo.log"
node scripts/local/test-db-real.mjs ai-ops-draft --with-reviewed-sql | tee "$H/logs/pg17-draft-visible-summary.log"
```

p 示範須顯示 coreDemoComplete=true、fresh synthetic Auth login、undoA removed=0/protected=3、independent removed=3、mixed removed=2/protected=1、draftUndo=2、changedAndActiveProtected=true、officialPlanDiff=0，以及 authorized local HTTP + MCP。PG17 須為 10 pass、0 fail、skip=0，且實際印出上述 PG17 標記；兩者缺一都不能宣稱完成。PG17 runner 另建自己的 disposable tmpfs server，不改目前 p，請與其他真庫／重型檢查串行。

本次沒有新增 migration 或 rollback 步驟。上述是既有 p 的局部重跑，不執行清理；原本 SQL 回復和拆除命令仍見 [完整協調者命令](COORDINATOR_COMMANDS.md)。未寫入 repo 外交接目錄，協調者可將本頁與重跑結果放入本輪 owner handoff。
