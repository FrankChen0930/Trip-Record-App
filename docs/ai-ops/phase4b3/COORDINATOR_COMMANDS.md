# 協調者命令：全新一次性 p

以下全部由協調者執行，worker 沒有跑 Docker、Supabase CLI、真 p 或 PG17 runner。只在本 worktree／分支操作，每步 exit 0 才繼續。不要碰 3000、B/C、其他 worktree；不要重用別人的 p。已有 ready.json、seed 或 baseline 時停止核對，不能盲目重跑 up／seed／apply。這份清單不啟 App server、不跑 build。

先在 Windows PowerShell 讀取 D 原生餘額，至少 60 GiB（64,424,509,440 bytes）。不足就停止，不調門檻、不清 WSL。

```powershell
(Get-Volume -DriveLetter D).SizeRemaining
```

協調者先保留本輪受測 SHA 與工作樹狀態，再建新 p。H 為已授權交接目錄，內含本輪 B 文件，不要求 A 工作者清空它。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
set -euo pipefail
H=/home/frank/trip-record-handoffs/phase4c1-read-and-draft/run-20261228-1200
test "$(git branch --show-current)" = wt/p4b3-draft
test -z "$(git status --porcelain)"
git log -1 --format='%H %s'
test ! -e .local-supabase/p/ready.json
df -B1 /mnt/d .
docker system df
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
```

下列 seed 內建 Auth readiness 輪詢，最多 30 秒，每 250 ms 查一次 health，成功後才建立合成帳號和 fixture；不是固定 sleep。不要改成 reset 或對別層 seed。

```bash
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as organizer seed
node scripts/local/perf-sql.mjs --layer p snapshot
node scripts/local/perf-sql.mjs --layer p apply
node scripts/local/perf-sql.mjs --layer p profile-off
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p apply
node scripts/ai-ops/write-sql.mjs --layer p apply | tee "$H/logs/p-b2-apply.log"
node scripts/ai-ops/write-sql.mjs --layer p status | tee "$H/logs/p-b2-before.log"
node scripts/ai-ops/draft-sql.mjs --layer p apply | tee "$H/logs/p-b3-apply.log"
node scripts/ai-ops/draft-sql.mjs --layer p status | tee "$H/logs/p-b3-after.log"
```

保留原 4B.2 套用工具不改，隨後於另一交易安裝權限修正及專用草案；兩段之間不要開放服務。新 migration 建角色、授權、移交三個 owner、建立草案函式在同一交易。before.log 是真 p 原 postgres owner 屬性，after.log 包含角色、membership、完整呼叫鏈 owner/ACL、schema/table ACL、RLS flags 及 policies。需確認新角色 super/bypass/login 均 false、只繼承受限 adapter、App 表 owner 不是新角色、authenticated 8 秒保留；既有函式與 policy snapshot 必須 exact。apply/status 失敗就停止。

先在乾淨 seed 跑既有唯讀／候選／撤銷回歸，再跑新增四站示範。舊 suite 仍會印 core_draft=blocked，指它自己的舊 candidateRef 範例；新草案證據看下一條新示範，不把舊拒絕當新驗收。

```bash
NODE_NO_WARNINGS=1 node --experimental-strip-types tests/local/ai-ops-write.ts --layer p | tee "$H/logs/p-existing-suite.log"
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/draft-demo.mjs --layer p | tee "$H/logs/p-draft-demo.log"
```

新示範會對新草案 RPC readiness 最多輪詢 30 秒，先取得真 Auth 的合成 session；fixture 只在可信驅動用管理 SQL 建立兩趟全新旅程。第一趟起始僅午餐候選和正式行程，沒有雨天草案；A 新增三候選、B 以最新版本建四站，重送完整收據相同。重新取得合成 Auth 登入後，用 caller JWT 的 sessionRead 經既有 HTTP 和 MCP test clients 讀同一新草案，ID 與 Receipt 相同，正式行程 ID／active plan 不變。A 撤 0／保護 3；重載保留四站；獨立撤 3、混合撤 2／保護 1。第二趟實測撤草案，並保護修改或已 active 的草案。測試連線不是 OAuth，fixture 管理步驟不能對外暴露。finally 關閉 clients、listener 和此驅動的 DB connection；保留 p 的合成業務資料供檢查。

PG17 真鎖競爭使用既有 disposable runner，另外建 loopback tmpfs PG17 server／fresh database，與 p 的 Supabase Auth 證據分列。不要與其他 Docker／重型測試平行執行。

```bash
node scripts/local/test-db-real.mjs ai-ops-draft --with-reviewed-sql | tee "$H/logs/pg17-draft.log"
```

此檔所有 10 項都須通過、0 skip。並行項目必須實際開兩個不同 backend PID，透過 pg_blocking_pids 看到第二個在等待父列鎖；先測同 requestId 首次執行尚未提交時的重送，須同完整收據、1 batch／1 draft；再測兩個已確認請求搶最後名額，須只有一個建立、總數 3，另一個拒絕。成功時含 `PG17_TWO_BACKENDS_BLOCKED_LAST_SLOT_AND_EXACT_REPLAY`。PGlite 的 skip 不能代替這個結果。runner stdout 若失敗摘要不足，保留環境並由協調者循既有 runner 的守衛方式取詳細合成錯誤，不延長 8 秒。

保存 SHA、退出碼與去識別摘要；不要複製 ready/status/seed 檔、環境檔或連線字串。以下反向回復四層，任何 rollback／verify 失敗都保留 p，不 teardown。若前段 apply 失敗，先核對已安裝層，只回復成功安裝者。

```bash
node scripts/ai-ops/draft-sql.mjs --layer p rollback | tee "$H/logs/p-b3-rollback.log"
node scripts/ai-ops/write-sql.mjs --layer p status
node scripts/ai-ops/write-sql.mjs --layer p rollback
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p rollback
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify
node scripts/local/perf-sql.mjs --layer p status
node scripts/local/perf-sql.mjs --layer p rollback
node scripts/local/perf-sql.mjs --layer p status
node scripts/local/perf-layer.mjs --layer p teardown
```

第一步須精確還原三個 owner/ACL/definition 與原 schema/object grants；舊確認表及 App／ledger 資料保留。B rollback 後須為 reviewed A，verify 顯示 exact；A rollback 再回原 snapshot。最後才拆本輪 p。PG17 runner 自行關閉所建 server；不停止 3000、B/C 或其他人的服務。

本機重跑命令如下，重型項目依序跑。第一條 mock 含真本機 HTTP／SDK MCP，但沒有真 Supabase Auth；第二條輸出純 metadata，不含憑證。

```bash
node --experimental-strip-types scripts/ai-ops/draft-demo.mjs --layer mock
node --experimental-strip-types scripts/ai-ops/draft-audit.mjs
npm run typecheck
npx --no-install eslint lib/ai-ops/internal.ts lib/ai-ops/internal-app.ts lib/ai-ops/draft-write.test.ts scripts/ai-ops/draft-*.mjs scripts/ai-ops/write-fixture.mjs tests/db/ai-ops-draft.test.mjs
npm test
npm run test:scripts
env -u DB_TEST_URL npm run test:db
git diff --check
```
