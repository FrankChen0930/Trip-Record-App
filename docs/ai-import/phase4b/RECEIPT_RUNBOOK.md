# Phase 4B 收據重現與新 p 指令

本文件取代舊 RESEND_FIX.md「沿用現有 p」的前提；舊 p 已拆。真庫、Docker 與 App 指令全部交由協調者執行。只測這個工作樹的新 p，不操作 3000、B/C 或其他工作樹。若協調者正用另一個 p 做 Phase 4B 工作，先協調結束，不同時執行。本 worker 只跑下方合成重現與離線檢查。

## 合成重現（沒有 Docker／Next／DB）

在工作樹根目錄執行，一次一個瀏覽器。使用既有 Chromium 與函式庫，不安裝套件，沒有 trace、影片、截圖或額外建置。測試伺服器只綁定 127.0.0.1 的隨機埠，結束會關閉。

```bash
flock /tmp/trip-e2e.lock env LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf node scripts/import/p4a2-transport-probe.mjs --assert-legacy
```

預期 **exit 1**，`LOCAL_PERF_RECEIPT_MISMATCH`；這條刻意將頁面 Response.body() 當原始 bytes，顯示 pending 原文字串的安全差異。接著驗證新來源：

```bash
flock /tmp/trip-e2e.lock env LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf node scripts/import/p4a2-transport-probe.mjs
```

預期 **exit 0**，24 行安全 metadata；所有 `browser_fetch_equal`、`api_body_equal`、`full_receipt_equal` 為 true，charset 缺省時 `page_body_equal=false`，明訂 charset 時為 true。fulfill 兩組的 `route_bytes_equal=true`，其他兩組為 null。這些是合成預期，不代表真 p 已驗。壓縮回應另用相同矩陣：

```bash
flock /tmp/trip-e2e.lock env LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf node scripts/import/p4a2-transport-probe.mjs --gzip
```

預期 exit 0、24 行；比較的是解壓後實體 bytes，不是 gzip 封裝 bytes。

## 協調者：依序建立新 p

每條命令 exit 0 才繼續；失敗保留原因與紀錄，停止後續步驟，不降低門檻或自動 reset。先確定本次提交已完成；之後到 App 與測試結束前不要再變更 HEAD。以下命令尚未在新真 p 實跑。

**1．確認分支、空間與隔離。**

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
git status --short
git log -2 --format='%h %s'
test "$(git branch --show-current)" = wt/p4b-receipt
test ! -e .local-supabase/p/ready.json
df -B1 /mnt/d .
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
```

要求 status 沒有未提交變更。若現存 p／ready.json，先交回協調者核對，不照本節套用或刪除。preflight 必須通過原 60 GiB 門檻、p 專案／volume／loopback／埠；後續 perfTarget 再核對 PG17 與 authenticated 8 秒。不要拉新映像、同時 build 或並跑其他 E2E。新 p 的 volume／WAL／Next dev 快取尖峰未知；空間不足就停在離線結果，不把本 worker 的少量檔案大小當起庫估算。

**2．等待 Auth 健康，驗實際合成帳號登入。**

```bash
node --input-type=module <<'NODE'
import { perfTarget } from './scripts/local/perf-sql.mjs';
import { request } from './scripts/local/common.mjs';
import { candidateFixture } from './scripts/import/real-fixture.mjs';
const target = perfTarget();
let healthy = false;
for (let n = 0; n < 30; n++) {
  try {
    const r = await request(target.API_URL, '/auth/v1/health', target.ANON_KEY);
    healthy = r.ok;
    await r.body?.cancel();
  } catch { /* Only a generic readiness outcome is printed. */ }
  if (healthy) break;
  await new Promise(resolve => setTimeout(resolve, 1000));
}
if (!healthy) throw new Error('LOCAL_P4B_AUTH_NOT_READY');
const fixture = await candidateFixture(target, 0);
try {
  await fixture.owner.freshSession();
  await fixture.member.freshSession();
  console.log('PASS LOCAL_P4B_AUTH_PASSWORD_LOGIN synthetic=true');
} finally { await fixture.cleanup(); }
NODE
```

health 只是前置條件，後面建立一次性合成 fixture 並取得 owner／member 的真 GoTrue password session 才算登入 ready。登入失敗就停止並保留失敗，不以固定等待秒數推定成功；不要輸出 session／密碼／keys。此 fixture 於測量外清理，不執行全尺寸 seed 或讀取 credentials 檔。

**3．只套既有 reviewed SQL，關閉 profiling。**

```bash
node scripts/local/perf-sql.mjs --layer p snapshot
node scripts/local/perf-sql.mjs --layer p apply
node scripts/local/perf-sql.mjs --layer p status
node scripts/local/perf-sql.mjs --layer p profile-off
export P4B_RECEIPT_OUT=/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-p4b-receipt-50
test ! -e "$P4B_RECEIPT_OUT"
mkdir -m 700 "$P4B_RECEIPT_OUT"
```

status 要求 `state=applied`。只用 manifest 的 reviewed apply `a7555fb7ab31d2c7cd57523f3ff08321a6be2398959edbc65fbcbaf3e283f435`，rollback `d9c3930f0a88f31dc0a54f1e0a7b7a3fc27e826183bfd56fbfac321bf08c36ff`；不採用 277047e 或新的 SQL 試驗。driver 再核對 reviewed prosrc `e47f7a2468fab08224dcfaf302bad3af`、完整函式 metadata 與 `track_functions=none`。這輪不跑 oracle、correct-real 或 direct bench。

**4．另一個 App 終端啟動，等 Ready。**

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node scripts/local/perf-dev-log.mjs --out /home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-p4b-receipt-50
```

只在本工作樹開 3200 的 next dev。包裝器限制 startup／round logs 各 1 MiB，保存 worktree／SHA／pid／命令 marker。禁止 npm install 或 build。

**5．原測試終端，只跑下面這一輪。**

```bash
export LOCAL_LAYER=p
export LOCAL_APP_URL=http://127.0.0.1:3200
export PERF_MODE=development-diagnostic
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
node --experimental-strip-types scripts/import/p4a2-run.mjs --mode dev-diagnostic --round 50-resend --out "$P4B_RECEIPT_OUT"
```

driver 自取 `/tmp/trip-e2e.lock`，**不要再在外面 flock 同一把鎖**。只跑 desktop-chromium、50 筆、run 0 首次＋run 1–5 暖機，無自動重試，不跑手機、200 或 production。每個 attempt 自建等價 fixture，選零筆開始，預覽 11 筆、明確勾選三筆、確認及收據。六次的 +3 是各自 fixture 的增量，不累加到同一旅程。首輪不稱冷啟動。

**6．保留結果、核對狀態，再正常停止該 App。**

無論第 5 步結果如何，先保留 execution／completion／attempts／evidence 檔，再獨立查狀態：

```bash
node scripts/local/perf-sql.mjs --layer p status
```

在第 4 步原 App 終端正常 Ctrl-C，只停本次 3200。p 是否保留供協調者其他 Phase 4B 工作，由協調者安排；本文件不自動 teardown，不對其他程序送訊號。

## 驗收

檢查 `$P4B_RECEIPT_OUT/50-resend/summary.csv` 與 `desktop-chromium/browser-desktop-chromium.{attempts.json,evidence.jsonl}`：

- 恰好六次 attempts，preview／confirm_preview／confirm／resend 都 success；每次 write_diff=3、replay_diff=0。
- 每次 `resend_receipt_outcome`、`resend_database_outcome`、`resend_history_outcome` 都 success；`receipt_transport=route-fetch-buffer`。
- 每次三份 `receipt_snapshot` source 齊全，完整指紋一致；replay／reload_history 的 equal=true、differences=[]。每次三份 database_snapshot source 齊全，重送與重載相對 apply 都 equal=true；db_diff 所有集合 unchanged=true。
- 完整原物件 deep equality 才決定成功；指紋與 HTTP 200 不能單獨當通過。缺失、不可取得或 capped 證據列缺口，不能補 0 或挑最後一輪成功。

若新來源仍有正確 bytes → parser 後的收據差異，保留 App／harness 層原因。如果瀏覽器實際畫面或正確上游 bytes 也含錯字，停止並交回產品缺陷，不修改 app/lib、不修字求通過。此輪不能核准 production、200 筆效能、外部工具寫入或日常 C 升級。
