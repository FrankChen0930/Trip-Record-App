# 協調者依序指令

以下真 p 命令本 worker 沒有執行。只在本工作樹使用全新 disposable p；若協調者確認已有 p，停下核對來源、manifest、seed 與排他時段，再決定從哪步接續，不能重跑 up/seed 或覆寫別人的 fixture。每步 exit 0 才繼續，失敗保留去識別證據並停止，不改 timeout／RLS／門檻。本清單不啟 App、不使用 3000、不使用 B/C，不跑 build。

## 本機 mock 一鍵驗收

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
node --experimental-strip-types scripts/ai-gateway/demo.mjs --source mock
```

每次重建獨立記憶體 fixture，隨機短碼不含真資料。程序內建立兩個測試連線，不印憑證；比較 HTTP 與 SDK MCP 的 id／改名／Day 2／候選／票數／Day 3 預置草案與撤權。finally 關閉 clients/server 並重新綁定原埠證明釋放。沒有呼叫模型。

## 手動啟動／停止

在同一個終端依序執行（手動服務不綁定測試連線，預設拒絕操作；完整雙 client 請用 demo）：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
node --experimental-strip-types scripts/ai-gateway/server.mjs --test-mode --source mock &
p4c_gateway_pid=$!
```

成功時印 127.0.0.1:3210。3210 被占用則啟動失敗，不接管原服務。只停止剛才的 PID：

```bash
kill -INT "$p4c_gateway_pid"
wait "$p4c_gateway_pid"
```

也可前景啟動同一命令（去掉 &）後 Ctrl-C。不要用 pkill/node 全域停止。缺少 --test-mode、--source，或指定任意 URL 都拒絕啟動。

## 真 p：先盤點，再新建

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
set -e
git status --short
git log -1 --format='%H %s'
test "$(git branch --show-current)" = wt/p4c0
test -z "$(git status --porcelain)"
test ! -e .local-supabase/p/ready.json
df -B1 /mnt/d .
docker system df
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
```

原 preflight 保留 Windows D 60 GiB、RAM、精確 p 容器與埠檢查。沒有過就停，不 prune、不刪別人資源。若 ready.json 已存在也停，由協調者先認領排他時段，不刪該檔案。

## 真 p：reviewed A，再套 query B baseline

```bash
node scripts/local/perf-sql.mjs --layer p snapshot
node scripts/local/perf-sql.mjs --layer p apply
node scripts/local/perf-sql.mjs --layer p profile-off
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p apply
```

只使用既有 reviewed Phase 4A.1 和 Phase 4B B SQL；本 worker 沒有更動 SQL。此處 apply B 不需要大型 benchmark fixture，也不跑 timing/plans。下一個 seed 先等 Auth 健康（既有 authReady 最多 30 秒），不延長 authenticated 8 秒。

## 真 p：只 seed 一次，再跑雙 transport demo

```bash
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as organizer seed
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-gateway/demo.mjs --source p
```

source=p 固定精確 127.0.0.1:55621；perfTarget 驗 p 容器／DB 55622／PG17／8 秒。沿用真合成 Auth session 和 caller RLS，固定同一個 seed member。只在可信 fixture 控制路徑加入本輪短碼、改名、把預置草案活動放 Day 3、移除參與資格；沒有 gateway 寫入工具。seed 索引只讀 ai-ops-seed.json，不直接讀 credentials 檔。

demo finally 還原該 fixture 的名稱、草案活動日及參與列，並釋放 gateway 埠。這不是完整 DB snapshot 還原：trigger 的 import_revision／version、Auth 登入生命週期可能前進；fixture 留在 disposable p，不能用在日常資料。不得與另一 worker 共用這份 fixture 同時修改。SIGKILL／斷電不能保證 finally；遇到此情況保留 p 給協調者核對，不盲目重跑 seed 或改名。第二次正常 demo 可直接重跑，不能再次 seed。

真 p 的測試授權不等於真 OAuth 或兩家外部連線。沒有先完成上述步驟，--source p 應拒絕，不改用 mock 裝成成功。

## 真 p：保存證據，還原 A，最後清理本次 p

```bash
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p rollback
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify
```

需看到 EXACT_ROLLBACK 與 REVIEWED_EXACT。demo 失敗時也先做 rollback／verify；失敗則停留保存證據，不繼續改 SQL。確認本輪其他工作不再使用 p，只有協調者執行：

```bash
node scripts/local/perf-layer.mjs --layer p teardown
```

只清這次新建精確 p，不停止 App 3000、B、C。沒有啟動 App server，無須啟動／停止 3200。

## 重跑本機檢查

```bash
npm run typecheck
npx --no-install tsc --noEmit -p scripts/ai-ops/tsconfig.json
npx --no-install tsc --noEmit -p scripts/ai-gateway/tsconfig.json
npx --no-install eslint lib/ai-ops/contracts.ts lib/ai-ops/port.ts lib/ai-ops/service.ts lib/ai-ops/service.test.ts lib/ai-ops/drafts.ts lib/ai-ops/drafts.test.ts scripts/ai-ops/pglite.mjs scripts/ai-ops/verify.mjs scripts/ai-gateway/*.mjs scripts/ai-gateway/*.ts tests/db/ai-gateway-drafts.test.mjs
npm test
npm run test:scripts
npm run test:db
node --experimental-strip-types scripts/ai-gateway/demo.mjs --source mock
git diff --check
```

以上沒有 Playwright。若之後需要 mock Playwright，必須另按既有 flock /tmp/trip-e2e.lock、LD_LIBRARY_PATH、FONTCONFIG_FILE 規則，一次只跑一個。本輪沒有 UI 變更，不把未跑的瀏覽器測試列通過。
