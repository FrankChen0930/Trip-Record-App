# Phase 4B A 審查修正結果

已修正 Day 0 對錯日期及漏列固定航班／住宿，並把回收候選及票數排除加入永久 DB 測試。沒有修改 SQL、RLS、權限函式、角色、grants、套件或環境檔。真正 MCP 仍回 MCP_GRANT_REQUIRED，四個未來操作仍回 WRITE_TOOLS_DISABLED。

本輪第一筆提交為 8840123（Day 0、固定行程投影與服務測試）；後續提交收錄增補 fixture、驗收 oracle、DB 回歸及本文件。

協調者回報前版 51fbe8f／f9e469f 在目前 p 已通過 8/8。本次新增的 Day 0／固定項目／回收情境已在 PGlite 驗證，真 p 新版九項 suite 留給協調者執行；不能用舊版結果當成本次驗收。這不是外部 ChatGPT／Claude 連線。

## 修正與資料界線

- 每次用 caller session 的 app_destinations_read 讀 day_zero。關閉時起始日為 Day 1，開啟時為 Day 0；起訖日期不變，五天分別是 Day 1–5／Day 0–4。首末日、日期／Day 等價及越界均有測試，讀取期間設定改變會拒絕。
- fixed 只取 caller RLS 可讀的 travel_timeline_refs 與航班／住宿交集，只回識別、名稱、類型及兩端當地時間／時區。跨夜航班包含抵達日，住宿排除退房日，與 FixedTimeline 相同；正式與草案使用相同固定項目。沒有讀 booking_private_details、票碼、訂位代碼或 notes。
- 永久 PGlite 測試確認已回收候選及兩張殘留票實體仍在，organizer／member 的直接 RLS 及服務候選／票數摘要都看不到。私密訂單 canary 也確認本人可讀，再驗服務不帶出。
- seed-extra 以一筆交易增補目前已 seed 一次的 schema:1 fixture。穩定 ID 加唯一鍵讓重跑整批拒絕；永久測試涵蓋舊 seed 增補成功、舊候選／票保留、重跑拒絕及 snapshot 不變。新 seed 已包含增補，不能接著跑 seed-extra。
- 旅程 snapshot 加入 destination、固定航班／住宿、references、passengers 及 booking private details；唯讀 suite 前後完整相等。Auth 登入及密碼更新不屬旅程 snapshot。

摘要使用者的 timezone 仍是 **null**：既有摘要投影不提供時區。本輪保留這項規格缺口，不改 SQL／權限；詳細白名單與錯誤契約見 [CONTRACT.md](CONTRACT.md)。

## 本輪實際檢查

| 命令 | 結果 |
| --- | --- |
| npm run typecheck | exit 0 |
| npx --no-install tsc --noEmit -p scripts/ai-ops/tsconfig.json | exit 0 |
| npx --no-install eslint（全部 15 個變更 TS／MJS，完整命令見下方） | exit 0，零診斷 |
| npm test | exit 0；811 pass，0 fail／skip |
| npm run test:scripts | exit 0；244 pass，0 fail／skip |
| npm run test:db | exit 0；PGlite 256 pass，0 fail／skip；含兩項 AI DB 測試及九項情境 oracle |
| mock organizer flow | exit 0；四個操作成功，完整輸出見 DEMO.md |
| PGlite member get_itinerary day=0 | exit 0；只有固定項目，實際輸出見 DEMO.md |
| git diff --check | exit 0 |

```bash
npx --no-install eslint lib/ai-ops/contracts.ts lib/ai-ops/port.ts lib/ai-ops/port.test.ts lib/ai-ops/service.ts lib/ai-ops/service.test.ts scripts/ai-ops/args.mjs scripts/ai-ops/args.test.mjs scripts/ai-ops/demo.mjs scripts/ai-ops/mock.ts scripts/ai-ops/pglite.mjs scripts/ai-ops/real.mjs scripts/ai-ops/scenario.mjs scripts/ai-ops/verify.mjs tests/db/ai-ops.test.mjs tests/local/ai-ops.ts
```

本輪紀錄放在 /tmp/ai-ops-fix-*.log，合計小於 300 KiB（含完整 DB log），只有合成資料及測試診斷。開發時 seed fixture 先遇到既有 TRAVEL_INVALID_REFERENCE／RECYCLE_RPC_REQUIRED 保護；改用交易內合成 caller claims 及既有帶版本的回收 RPC，沒有停用 trigger 或放寬權限。跨夜斷言另抓到離線 adapter 把 timestamp without timezone 經主機時區轉換；已在 SQL 查詢投影保留當地文字，沒有改資料或正規化服務結果來放過斷言。

## 協調者目前 p 的順序

先核對空間與隔離，每條 exit 0 才往下。不重跑 up 或 seed：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
node scripts/local/local-preflight.mjs --layer p --port 3200
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as organizer seed-extra
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as organizer flow
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/demo.mjs --layer p --as member flow
NODE_NO_WARNINGS=1 node --experimental-strip-types tests/local/ai-ops.ts --layer p
```

預期 seed-extra 印 PASS AI_OPS_SEED_EXTRA；suite 印九行 PASS，包含 AI_OPS_DAY_ZERO_FIXED_RECYCLE。seed-extra 已成功時，後續重驗從 flow 開始，不重複補種。失敗保留 PASS／FAIL 與 exit status，不印 Auth 或 SQL 原文；完整說明與範例見 [DEMO.md](DEMO.md)。

## 空間及未驗證

本輪開始時 D Available 64,579,321,856 bytes，比 60 GiB 原啟動線 64,424,509,440 bytes 多 154,812,416 bytes（約 147.6 MiB）；WSL Available 764,330,037,248 bytes。這是單次觀測，不是測試尖峰。沒有 npm install、build、Docker、Supabase CLI、App 或 Playwright，也沒有清除既有映像、volume、快取或個人檔案。協調者須重新盤點起庫空間，不調低門檻。

未驗證：本次修正的真 p Supabase Auth／HTTP PostgREST／PG17、disposable PG17 DB runner、正式建置、瀏覽器、實體手機及真外部工具。本 worker 沒有對 p、B／C、3000 或遠端服務執行操作，也沒有讀 .env* 或 credentials*。一般／大型匯入、效能優化及日常 C 升級維持原判定，不據此開啟寫入或給升級 GO。只在指定 worktree 提交，沒有 push／merge／rebase。
