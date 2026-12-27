# 本機示範

這不是外部 ChatGPT／Claude 連線。只使用 App 內部服務與合成資料，沒有註冊伺服器，也不呼叫模型。下列 mock／PGlite 指令可完全離線執行。

## 最短示範

```bash
node --experimental-strip-types scripts/ai-ops/demo.mjs --layer mock --as organizer flow
```

把 organizer 換成 member 可跑旅伴流程。固定角色只有 organizer、member、summary、uninvited、revoked；不接受 email、UUID 或任意 actor。`flow` 依序查旅程、韓國行 Day 2、候選及票數。單一操作可在最後加 JSON 參數，例如：

```bash
node --experimental-strip-types scripts/ai-ops/demo.mjs --layer mock --as member get_itinerary '{"day":2,"draft":{"id":"40000000-0000-4000-8000-000000000101","name":"雨天草案"}}'
```

以下是實際 mock 執行的四行輸出，ID 均為合成值。

```jsonl
{"operation":"list_trips","ok":true,"data":{"items":[{"id":"40000000-0000-4000-8000-000000000080","name":"合成韓國行","startDate":"2035-01-16","endDate":"2035-01-20","timezone":"Asia/Seoul","availableOperations":["list_trips","get_itinerary","list_candidates","get_vote_summary"]}],"nextCursor":null}}
{"operation":"get_itinerary","ok":true,"data":{"tripId":"40000000-0000-4000-8000-000000000080","date":"2035-01-17","day":2,"timezone":"Asia/Seoul","plan":{"kind":"official"},"timed":[{"id":"40000000-0000-4000-8000-000000000110","name":"合成景福宮","startTime":"09:00:00","endTime":"11:00:00","category":"activity"}],"timeTbd":[{"id":"40000000-0000-4000-8000-000000000111","name":"合成市場","startTime":null,"endTime":null,"category":"activity"}]}}
{"operation":"list_candidates","ok":true,"data":{"items":[{"id":"40000000-0000-4000-8000-000000000091","name":"合成景福宮","category":"attraction"},{"id":"40000000-0000-4000-8000-000000000092","name":"合成市場","category":"attraction"},{"id":"40000000-0000-4000-8000-000000000093","name":"合成咖啡","category":"cafe"}],"nextCursor":null}}
{"operation":"get_vote_summary","ok":true,"data":{"nextCursor":null,"items":[{"candidateId":"40000000-0000-4000-8000-000000000091","counts":{"0":1,"2":0,"3":1,"-1":0,"-3":0},"score":3,"validVoteCount":2,"eligibleCount":2},{"candidateId":"40000000-0000-4000-8000-000000000092","counts":{"0":0,"2":0,"3":0,"-1":0,"-3":0},"score":0,"validVoteCount":0,"eligibleCount":2},{"candidateId":"40000000-0000-4000-8000-000000000093","counts":{"0":0,"2":0,"3":0,"-1":0,"-3":0},"score":0,"validVoteCount":0,"eligibleCount":2}]}}
```

## PGlite 的 RLS 路徑

```bash
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer pglite --as organizer verify
```

此模式安裝現有 upgrade manifest 到記憶體資料庫，以既有 SQL／RLS／RPC 執行相同 ReadPort 與 requireMember 入口。只有 Auth／PostgREST 傳輸使用合成 adapter，不把它稱為真 Supabase Auth 或真 PG17。pglite 模式拒絕外部 DB_TEST_URL；只有既有 disposable PG17 DB runner 的測試可透過受限測試選項使用它原有的 guard。

已驗的八行：

```text
PASS AI_OPS_ORGANIZER_FLOW
PASS AI_OPS_MEMBER_FLOW
PASS AI_OPS_SUMMARY_ONLY
PASS AI_OPS_HIDDEN_REVOKED_ACCOUNT_SWITCH
PASS AI_OPS_DRAFT_CROSS_TRIP
PASS AI_OPS_MCP_WRITES_DISABLED
PASS AI_OPS_LIVE_MEMBERSHIP_RECHECK
PASS AI_OPS_SNAPSHOT_UNCHANGED
```

## 協調者真 p 指令，依序執行

本 worker **未執行**以下真庫命令。舊 p 已拆除，不能使用 RESEND_FIX.md 假設舊 p 存在的命令。先由協調者盤點 Windows D、WSL、現有映像／volume 與空間尖峰，保留 60 GiB 原啟動門檻；空間不夠就停在離線驗證。不得拿 B／C 或 3000 代替。

在此工作樹執行。每條 exit 0 才往下：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as organizer seed
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as organizer flow
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as member flow
NODE_NO_WARNINGS=1 node --experimental-strip-types tests/local/ai-ops.ts --layer p
```

`up` 只由協調者執行，不啟動 App／瀏覽器，不需 import perf SQL apply。若協調者已為其他 Phase 4B 工作建立 p，先核對其隔離與 manifest，不重跑 up；本入口再用既有 perfTarget 核對精確 p 專案／容器／loopback 55622／PG17／authenticated 8s，API 必須為 `http://127.0.0.1:55621`。Auth 以 health readiness 重試，最多 30 秒，不用固定等待猜測服務已可用。

seed 重用既有 fixture／合成 test-only Auth 帳號，建立獨立韓國行、第二旅程、正式與草案方案，以及私人備註、票券、私人來源、未分享偏好和日記。revoked 帳號先加入再移除參與關係，其殘留票不得計入。seed 不呼叫 import prepare，也不建立收據。seed 已存在時明確拒絕，不能覆寫。fixture 留到協調者拆 p，方便其他工作者核對；不自行清除其他旅程。

`ai-ops-seed.json` 放在 disposable p 的私密目錄，只保存合成帳號的 UUID／email、fixture ID，沒有密碼或 session。讀取時驗證格式、固定合成名稱及 Auth synthetic metadata。後續登入重用 real-fixture 的 resumeActor，隨機換合成帳號密碼並經真 Supabase Auth 取得 session；actor 由 JWT 驗證，CLI 只能選固定角色。client 固定精確 p API，禁止 redirect／其他目的地。

真 p suite 的 **stdout 僅印上述 PASS／FAIL 行**，失敗另有 `FAIL AI_OPS_REAL_P`、exit 1，不印 token、email、資料或 provider 訊息。NODE_NO_WARNINGS 只關閉 Node 的既有模組格式提示，不關閉測試斷言。flow 指令則印四行白名單 JSON。

suite 另外用同一個已登入 client 驗證成員暫停立即拒絕，finally 還原成員狀態；對 trip／participant／candidate／vote／private note／itinerary／plan／journal／source／preference／batch／preview 做完整 JSONB 前後比對。Auth 的登入／密碼與 session 生命週期不屬旅程 snapshot。驗證 read 不建立匯入預覽或收據。

本輪全部協調工作完成，且不再需要保留 p 時，由協調者決定執行既有精確 p 清理：

```bash
node scripts/local/perf-layer.mjs --layer p teardown
```

此步驟不是本 worker 已執行的結果，也不適用 B／C。若其他工作還使用 p，保留到協調者完成。

## 重跑離線檢查

```bash
npm run typecheck
npx tsc --noEmit -p scripts/ai-ops/tsconfig.json
npx eslint lib/ai-ops/*.ts scripts/ai-ops/*.mjs scripts/ai-ops/*.ts tests/db/ai-ops.test.mjs tests/local/ai-ops.ts
npm test
npm run test:scripts
npm run test:db
```

結果與未驗範圍見 RESULT.md。沒有 build、Playwright、Docker、Supabase CLI、真 p、B／C、3000、遠端模型或外部工具驗收。
