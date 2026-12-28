# 協調者依序執行

這份清單尚未實跑真 p。只限本工作樹 wt/p4c1-read、全新 disposable p。每步 exit 0 才繼續；已有 p 或 ready.json 便停下核對，不共用、不 reset。先在 Windows PowerShell 讀 `(Get-Volume -DriveLetter D).SizeRemaining`，至少 64,424,509,440 bytes；df 不能代替原生 D 餘額。確認沒有其他工作使用 p。這輪不安裝 reviewed A、query B 或任何 4B.2 函式，日常 B/C 與 3000 保持原狀。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
set -euo pipefail
test "$(git branch --show-current)" = wt/p4c1-read
test -z "$(git status --porcelain)"
git log -1 --format='%H %s'
test ! -e .local-supabase/p/ready.json
df -B1 /mnt/d .
docker system df
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as organizer seed
node scripts/ai-connect/sql.mjs --layer p apply
node scripts/ai-connect/sql.mjs --layer p status
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-connect/real-demo.mjs --layer p
```

seed 使用既有嚴格 p guard、合成 account 與真 Auth。管理金鑰只供 fixture 準備／合成密碼重設；不進 deploy handler、broker 或資料讀取 client。real-demo 不改 env 檔；從受 guard 的 p status 取得設定，僅以子程序 IPC 傳入，沒有憑證 log。需要 p status 回傳 JWT_SECRET；若無該欄位則拒絕，由協調者核對本機 Supabase 版本與狀態輸出，不能用猜測密鑰補值。

sql apply 先保存 `.local-supabase/p/ai-connect-evidence/baseline.json`（既有函式全文、ACL、policy、表 RLS、roles 屬性，不含憑證），新增物件後比對。status 印兩個 invoker 的 owner／ACL；owner 即使為高權限 postgres，也不會以其身分執行函式。真 p 結果必須保存，不借用 PGlite owner 值。

real-demo 的 App 操作是已驗 session 呼叫 consentConnection／revokeConnection；沒有 UI。新建 ai_connect_probe LOGIN role 只繼承 ai_connect_broker，隨機密碼只在程序記憶體。獨立 handler 子程序使用候選 handler／runtime，與 fixture/admin module 分離，只綁 ephemeral 127.0.0.1。HTTP client 讀取短碼、改名、重啟、無 grant／切換帳號、其他操作拒絕與兩條連線獨立撤銷；SDK 使用第二 grant 透過本機 in-memory transport 呼叫同一 HTTP handler，不能稱真 MCP／供應商登入。App fixture 改名只用管理 SQL，不新增外部改名 route。

正常結束的 finally 關閉子程序／pool、還原 fixture 名稱，移除此輪 grant／client／probe role。Auth 登入與名稱更新可能推進生命週期／revision，不稱完整業務 snapshot 回復。程序被 SIGKILL 或主機中斷時保留 p；先核對是否留下 ai_connect_probe 與 client，不盲跑或 teardown。失敗只印固定中文 FAIL，不洩漏底層錯誤或憑證。絕不設 LOCAL_DEBUG=1。

保存受測 SHA、命令 exit code、去識別 PASS／FAIL log。成功後按順序收尾：

```bash
node scripts/ai-connect/sql.mjs --layer p rollback
node scripts/local/perf-layer.mjs --layer p teardown
```

rollback 必須成功比對 baseline 及 schema 消失才准 teardown。若 demo 中斷或 rollback 遇到角色依賴，保留 p，核對本輪子程序已停止，清理本輪 probe membership／role 後才重試；不使用 CASCADE，不刪別人的服務。若 apply 交易失敗，先查安裝狀態，不能直接對不存在的物件 rollback。

## 離線檢查

以下可在沒有 p 時執行，不啟 App、不讀 env 檔、不跑 Docker／build。重型測試逐一跑完再往下。

```bash
npm run typecheck
npx --no-install eslint lib/ai-connect/*.ts app/api/ai/v1/operations/route.ts scripts/ai-connect/*.mjs tests/db/ai-connect.test.mjs
npm test
npm run test:scripts
env -u DB_TEST_URL npm run test:db
git diff --check
```

新增 DB 測試是真 SQL／RLS 的 PGlite。HTTP integration 用同一 deployable handler 綁實際 loopback port，Auth／issuer／PostgREST 是測試 adapter；DB dump 後開新 PGlite 引擎驗持久性。不能稱 PG17、真 Auth、OAuth、外部 host 已通過。若 sandbox 擋 loopback／子程序，保留 EPERM／EROFS 證據，協調者在正常環境重跑，不延長 8 秒或放寬斷言。
