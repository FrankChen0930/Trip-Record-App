# 協調者依序指令

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

以下真 p 命令本 worker 沒有執行。只在本工作樹使用全新 disposable p；若協調者確認已有 p，停下核對來源、manifest、seed 與排他時段，再決定從哪步接續，不能重跑 up/seed 或覆寫別人的 fixture。每步 exit 0 才繼續，失敗保留去識別證據並停止，不改 timeout／RLS／門檻。本清單不啟 App、不使用 3000、不使用 B/C，不跑 build。

## 本機 mock 一鍵驗收

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node --experimental-strip-types scripts/ai-gateway/demo.mjs --source mock
```

每次重建獨立記憶體 fixture，隨機短碼不含真資料。程序內建立兩個測試連線，不印憑證；比較 HTTP 與 SDK MCP 的 id／改名／Day 2／候選／票數／Day 3 預置草案與撤權。finally 關閉 clients/server 並重新綁定原埠證明釋放。沒有呼叫模型。

## 手動啟動／停止

在同一個終端依序執行（手動服務不綁定測試連線，預設拒絕操作；完整雙 client 請用 demo）：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node --experimental-strip-types scripts/ai-gateway/server.mjs --test-mode --source mock &
p4c_gateway_pid=$!
```

成功時印 127.0.0.1:3210。3210 被占用則啟動失敗，不接管原服務。只停止剛才的 PID：

```bash
kill -INT "$p4c_gateway_pid"
wait "$p4c_gateway_pid"
```

也可前景啟動同一命令（去掉 &）後 Ctrl-C。不要用 pkill/node 全域停止。缺少 --test-mode、--source，或指定任意 URL 都拒絕啟動。

## 真 p：全新 disposable p 的整合順序

以下只由協調者執行，不是本 worker 的實跑結果。先在 Windows PowerShell 只讀核對 `(Get-Volume -DriveLetter D).SizeRemaining`，保留原 60 GiB（64,424,509,440 bytes）門檻；df 不取代原生讀值。每步 exit 0 才繼續，若已有 ready.json 便停止核對，不重跑 up/seed、不 reset。先確認沒有其他工作使用 p。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
set -euo pipefail
test "$(git branch --show-current)" = wt/p4bc-int
test -z "$(git status --porcelain)"
git log -1 --format='%H %s'
test ! -e .local-supabase/p/ready.json
df -B1 /mnt/d .
docker system df
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up

NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as organizer seed
node scripts/local/perf-sql.mjs --layer p snapshot
node scripts/local/perf-sql.mjs --layer p apply
node scripts/local/perf-sql.mjs --layer p profile-off
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p apply
node scripts/ai-ops/write-sql.mjs --layer p apply
node scripts/ai-ops/write-sql.mjs --layer p status

NODE_NO_WARNINGS=1 node --experimental-strip-types tests/local/ai-ops-write.ts --layer p
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/write-demo.mjs --layer p
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-gateway/demo.mjs --source p
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-gateway/demo.mjs --source p
```

與前次整合驗收維持相同順序；第二次 gateway 驗重啟／清理，不再次 seed。seed 的 authReady 輪詢最多 30 秒；新 RPC readiness 同樣有界。寫入 suite 先跑乾淨 seed 的九項唯讀回歸，再跑寫入，不能在 demo 修改 fixture 後重跑乾淨 oracle。完整集合負測試在本次 PGlite 回歸；真 p 命令驗正式 RPC 路徑與支援的寫入情境。

只套既有 reviewed A → query B → 本輪新 test-only 確認物件，既有 SQL 不改。A MD5=e47f7a2468fab08224dcfaf302bad3af，B=7abf1fb0324e2c5c0ea49f4d31851ad8。新物件指紋見 supabase/phase4b2/perf-only.json。apply/status 列出每個新 SECURITY DEFINER 函式的 owner、rolsuper、rolbypassrls；非 postgres owner 若有 BYPASSRLS 便拒絕。保留這些短行作證據，含 postgres 的高權限也如實列出，不能稱為已證明最小權限。既有函式、ACL、policy 全量 snapshot 仍須相同。

source=p 固定 API 127.0.0.1:55621、DB 55622、PG17 與 authenticated 8 秒。`source-p.mjs` 在 fixture 準備呼叫 `resumeActor`，使用管理金鑰核對合成帳號並重設隨機密碼，再經真 Auth 建立 session；這個階段使用管理權限。工具讀取使用同一位合成成員的 caller JWT，經 requireMember 和 caller RLS，不使用管理金鑰代替讀取。改名、草案活動日和參與列控制也只在 fixture 路徑，不是 gateway 寫入工具。測試授權不等於真 OAuth。

demo 的 finally 還原 fixture 名稱、草案活動日及參與列並釋放 gateway 埠；import_revision/version 與 Auth 生命週期可能前進，不稱完整 snapshot 回復。SIGKILL／斷電時保留 p 給協調者核對，不盲目重跑。沒有啟動 App server，不需啟動或停止 3200。

## 真 p：保存證據，再依序收尾

若三層 SQL 都成功安裝，不論 suite/demo 成敗都按下列順序。每步成功才繼續，rollback/verify 失敗便保留 p，不能 teardown。apply 失敗交易會回復，先核對 status 與已安裝狀態，不盲跑未安裝層的 rollback。

```bash
node scripts/ai-ops/write-sql.mjs --layer p rollback
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p rollback
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify
node scripts/local/perf-sql.mjs --layer p status
```

需看到新物件消失、既有函式／policy 相同、PHASE4B_EXACT_ROLLBACK、PHASE4B_REVIEWED_EXACT 及 reviewed A。新 rollback 只移除三函式、確認表、自有 sequence 和 schema，保留 import receipts／業務資料；它隨表刪除新增欄位，不需另一個 DROP。

保存本次 SHA、退出碼、去識別短 log 與 owner 屬性，確認本輪 p 沒有其他使用者後，只有協調者執行：

```bash
node scripts/local/perf-layer.mjs --layer p teardown
```

只清本次新 p，不停止 3000、B/C 或別人的服務。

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
