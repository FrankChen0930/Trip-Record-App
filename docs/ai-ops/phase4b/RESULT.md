# Phase 4B A 交付結果

唯讀服務、合成 demo、RLS 路徑測試及未來工具拒絕契約已交付。沒有外部 ChatGPT／Claude 連線。真 p 留給協調者執行；本 worker 未啟動 Docker、Supabase CLI、App、build 或 Playwright，未碰 B／C／3000，也未修改 SQL、權限、套件或環境檔。

一項已知規格缺口：既有摘要投影不提供時區，摘要使用者的 timezone 回 null。參與者的四步流程取得真實 Asia/Seoul。沒有為補齊此欄位而改權限或讀取特權整列，細節見 CONTRACT.md。

## 實際檢查

| 檢查 | 結果 |
| --- | --- |
| npm run typecheck | exit 0 |
| npx tsc --noEmit -p scripts/ai-ops/tsconfig.json | exit 0，另檢查測試入口、mock 與未來操作型別 |
| npx eslint lib/ai-ops/*.ts scripts/ai-ops/*.mjs scripts/ai-ops/*.ts tests/db/ai-ops.test.mjs tests/local/ai-ops.ts | exit 0，零診斷 |
| npm test | 807 pass，0 fail／skip，exit 0 |
| npm run test:scripts | 243 pass，0 fail／skip，exit 0 |
| npm run test:db | PGlite 255 pass，0 fail／skip，exit 0 |
| 最後修改後的 AI DB 單檔重驗 | 1 pass，0 fail／skip，exit 0；同時核對八項 PASS 名稱及額外 RLS／無效 session 斷言 |
| mock organizer flow | 四個操作成功，exit 0；實際完整輸出在 DEMO.md |
| PGlite verify | 八項 PASS，exit 0；相同 oracle 另由 DB 測試執行 |
| git diff --check | exit 0 |

最後修改補強正式方案讀取期間切換的拒絕，以及暫停成員後其票立即不列入彙總。完整 DB suite 通過後另重跑本任務 DB 單檔；沒有為未改動的舊 DB 測試再次建立整套資料庫。

開發中曾發現離線 PostgREST adapter 的 SQL DATE 需要從 PGlite Date 轉為 YYYY-MM-DD、登入階段的 AccessError 需要轉成公開錯誤契約，以及驗收項目應逐項比對八個名稱。已修正並重驗；沒有刪除既有測試、弱化既有斷言或放寬 8 秒 SQL 限制。

## 交付範圍

- lib/ai-ops：typed 白名單、嚴格輸入、穩定錯誤、每次授權及輸出前重驗、caller-JWT 查詢、候選／票數分頁、日曆與草案檢查。
- scripts/ai-ops：固定合成角色、mock／PGlite demo、僅 p 的 target guard／Auth readiness／合成 fixture 與共享驗收 oracle；不註冊任何伺服器。
- tests/local/ai-ops.ts：協調者專用真 p 入口，僅輸出 PASS／FAIL；命令詳見 DEMO.md。
- 未來四個操作只有型別／契約與拒絕測試；人工貼入預選仍為 0，沒有修改匯入路徑。

旅程 snapshot 包含兩個 fixture 旅程的資料、私人欄位、來源、偏好、匯入 batches／previews；before／after 相等。Auth 會建立或更新測試 session，不把它誤稱為 Auth 資料也完全不變。票數排除未參與／已撤權／已暫停身分；不回傳逐人票或私人內容。

## 空間觀測與界線

本 worktree 起點為 8df2d74，branch wt/p4b-read；開始時沒有既有變更。未讀 .env*／credentials*。只提交本任務新增檔案，沒有 push／merge／rebase。

本 worker 以 df -B1 實量：WSL Available 764,430,405,632 bytes；D 第一次 Available 64,639,221,760 bytes，之後 64,628,015,104 bytes，分別高於 64,424,509,440 bytes 原啟動線約 204.8／194.1 MiB。這是觀測值，不能把期間差額歸因於本工作或當作測試尖峰。node_modules 既有 747 MiB，未安裝套件；沒有 .next 建置。

本輪文字 logs 合計約 220 KiB，保存在 /tmp/ai-ops-*.log，沒有 token／真實資料；只此可列為本輪可回收的暫存檔，但本 worker 沒有刪除。新增原始碼與文件為小型文字檔。沒有刪除映像、volume、cache、備份或個人檔案；Docker 資源完整盤點及起庫尖峰估算由協調者負責，未以 WSL 可用量取代 D 盤點。

## 未驗證

真 p Supabase Auth／HTTP PostgREST／PG17、既有 disposable PG17 runner 的此新增測試、正式建置／瀏覽器／實體手機、真外部工具均未驗證。PGlite 不代表真 Supabase Auth 或 PG17，mock 不代表真庫。一般／大型匯入、效能優化與日常 C 升級不在此 worker 範圍，不據此給寫入或升級 GO。

協調者精確命令依 DEMO.md 順序執行；舊 p 已拆除，不沿用舊 RESEND_FIX 指令。只需協調者安排空間與真 p 驗收，無需修改 3000 或任何 B／C 資料。
