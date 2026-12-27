# 示範與協調者命令

目前可實跑的是三個已支援操作的示範，**不是完整雨天草案核心示範**。create_plan_draft 保持 DRAFT_IMPORT_UNSUPPORTED；輸出明列 coreDemoComplete=false、B=null、draftStops=[]。不能用這條命令宣稱四站草案已建立／重登後可讀。

## 已實跑的離線命令

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/write-demo.mjs --layer mock
```

mock 使用記憶體 PGlite 的真實 SQL/RLS/RPC（先 A 再 B），Auth/PostgREST 是合成 adapter，無網路／Docker，不是真 PG17。測試驅動明示呼叫 App prepare → confirm → execute，人工貼入不自動確認。新資料只有名稱與 ai/unconfirmed 來源，不聲稱查證營業時間／費用。

預先建立「安國站周邊室內餐廳（店家待選）」；候選沒有日期限制，因此未排除 Day 3。新 fixture N=4；A 新增三筆到 7，重送仍 7且完整收據相等。B 拒絕且不寫入，因此 A 此次無草案依賴、可以撤回三筆到 4。另批無依賴三筆全部撤回；混合三筆中一筆經合成旅伴投 0 而保護、另外兩筆撤回，最後 5。正式方案／原活動／固定項目／票券全量內部比對不變（不輸出私人值）。每次重新建立 session；PGlite 不稱為真 Auth 重登。測試另直接建立既有草案外鍵引用，確認 placed 保護；這不是 B 已由新操作建立。

示範輸出含本次 A 的真合成 batch UUID；B 為 null，候選前後數、重送相等、各批移除／保護數及 officialPlanDiff。重跑同一真 p 時重用唯一合成餐廳，混合批使用本輪唯一名稱；保護項目仍保留，N 會反映實際數量，不硬改回舊 N。real suite 的舊四讀 oracle 要求乾淨 seed，所以 suite 只在全新 seed 跑一次，之後才 demo。

## 全新 p，只有協調者執行

以下程式碼未在本輪真 p 執行；只能稱為待驗命令。從本 worktree 執行，勿用日常 checkout，勿連 3000／B／C。每步成功才下一步；任何失敗保留 log、停止 suite/demo，仍依收尾段處理已套用的測試物件。不要照舊文件起其他工作樹。

先在 Windows PowerShell 只讀盤點 `(Get-Volume -DriveLetter D).SizeRemaining`。下列 df 是 WSL 對 D 掛載點的讀值，不能取代 Windows 原生檢查。原 60 GiB（64,424,509,440 bytes）門檻保留；未估得新 p volume/WAL/映像尖峰，不以既有 headroom 保證可啟動。只盤點，不 prune 或刪既有資料。

### 1. 核對、preflight、起新 p

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
set -euo pipefail
test "$(git branch --show-current)" = wt/p4b2-write
test -z "$(git status --porcelain)"
git log -1 --format='%H %s'
test ! -e .local-supabase/p/ready.json
df -B1 /mnt/d .
docker system df
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
```

若已有 ready.json，先交協調者核對，不刪檔／reset。up 只建 schema，seed 分開。此流程不需要 App dev server，不跑 build／瀏覽器。保留 p guard、PG17、loopback 55621/55622、authenticated 8 秒。

### 2. Auth 輪詢，再以真 Auth 建合成 seed

```bash
node --input-type=module <<'NODE'
import { perfTarget } from './scripts/local/perf-sql.mjs';
import { authReady } from './scripts/ai-ops/real.mjs';
await authReady(perfTarget());
console.log('PASS P4B2_AUTH_HEALTH');
NODE
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as organizer seed
```

authReady 每 250 ms 重試，30 秒截止，不用固定 sleep 假設已就緒。seed 透過既有合成 Auth fixture 建帳號；新 seed 已含 Day 0、固定交通、回收資料，不再 seed-extra。suite 每個操作重新 getUser／requireMember，不能以 health 通過代替真登入。

### 3. 依序 reviewed A → query B → 新確認物件

```bash
node scripts/local/perf-sql.mjs --layer p snapshot
node scripts/local/perf-sql.mjs --layer p apply
node scripts/local/perf-sql.mjs --layer p status
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p apply
node scripts/ai-ops/write-sql.mjs --layer p apply
node scripts/ai-ops/write-sql.mjs --layer p status
```

A prosrc MD5=e47f7a2468fab08224dcfaf302bad3af，B=7abf1fb0324e2c5c0ea49f4d31851ad8。原 manifests 固定其 SHA-256；新物件的 apply/rollback SHA-256 與三個函式 MD5 見 `supabase/phase4b2/perf-only.json`。write-sql 在同交易核對既有函式定義／ACL／policy 全量相同，status 另驗新函式 hash、空 search_path、SECURITY DEFINER 和新 ACL。沒有套用一般 startup/upgrade 清單或更動既有檔案。實際工具會先驗 p 的實體容器、port、PG17、8 秒與來源指紋。

### 4. 真 p suite，再跑同一條示範（僅 layer 不同）

```bash
NODE_NO_WARNINGS=1 node --experimental-strip-types tests/local/ai-ops-write.ts --layer p
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/write-demo.mjs --layer p
```

writeRealRunner 先輪詢 PostgREST 新 RPC：只接受預期 BATCH_FORBIDDEN 代表 schema ready，PGRST202 才重試，30 秒截止；其他錯誤停止。先跑原四讀九檢查，再跑新寫入邊界與支援的 scenario。真 p 模式用兩個並行 HTTP confirm／execute；PGlite 模式不假稱雙 backend 競爭。suite 含摘要／未邀請／撤權／換帳號／跨旅程／MCP／過期／零選取／原收據重送；完整寫入與撤銷則由 scenario 驗。真登入與資料庫競爭結果仍待實跑。

請將兩條命令的退出碼和短輸出存到新的交接子目錄（不要覆蓋舊 log）。這些程式只輸出安全摘要；失敗只印 marker，私人完整收據留內部斷言。

### 5. 無論 suite 成敗，都依已安裝狀態收尾

若第 3 段三層都成功安裝，依序執行：

```bash
node scripts/ai-ops/write-sql.mjs --layer p rollback
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p rollback
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify
node scripts/local/perf-sql.mjs --layer p status
```

第一步刪除本輪新函式／表／自有 sequence，保留 import receipts 與業務資料，驗證舊函式／policy 不變及新物件確實消失。第二、三步必須看到 PHASE4B_EXACT_ROLLBACK、PHASE4B_REVIEWED_EXACT。第四步的狀態應是 reviewed A。這不是回到日常 C 的實際起點。

若新物件 apply 失敗，它的 DDL 交易會回復；不要盲跑新 rollback 或重套。先由協調者依 apply/status 的結果判斷，保留 p，核對新 schema 是否存在；確認新物件已不存在後才能 B→A。任何 rollback／verify 失敗都保留 p，不進 teardown、不改 guard。

完整保留去識別短證據、確認只剩本輪 p 使用者後，協調者才清理此 p：

```bash
node scripts/local/perf-layer.mjs --layer p teardown
```

本輪沒有提供日常 C 升級／還原命令，沒有正式部署或外部模型驗收。完整草案仍需另外審查安全的原 import 路徑修正；不要透過少 planId 或兩筆分開交易替代。
