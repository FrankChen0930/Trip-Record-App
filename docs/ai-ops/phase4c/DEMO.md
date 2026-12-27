# 本輪示範

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

一鍵與手動啟停命令見 START_HERE.md；真 p 的必要順序見 COORDINATOR_COMMANDS.md。沒有 npm run build，也不啟動 Next App。

輸出每行含資料來源、client、操作、結果和非敏感 requestId。HTTP／MCP 的 requestId 是各次回應 header 的隨機 UUID；fixture／runner 控制行用固定非敏感控制識別。token 不印出來。

步驟依序為：健康檢查並印所選 loopback 埠 → 初始化 SDK MCP 並核對恰好五工具 → 兩端找含隨機短碼的同 tripId → fixture 改名後兩端重讀 → Day 2、候選、票數相等 → Day 3 正式行程基準 → 列出預置雨天草案再以 id/name 讀 Day 3 → 再讀正式行程確認不變 → 撤銷 Sites 連線，該端拒絕而 MCP 可讀 → 重新綁定 Sites → fixture 移除同一 member 的旅程參與資格，兩端明細拒絕 → 關 clients／server，重新綁定埠證明釋放。

mock 每次建立新 MemoryRepository，不存 DB；沒有營業時間等真實地點事實。p 必須先由協調者建立、套 query B、seed 一次；source=p 使用該專用合成 fixture，加入每輪短碼與 Day 3 預置草案活動。兩者的 Day 0 設定不同：mock 關閉，p seed 開啟，都沿用 caller 設定，不能把 mock 日期當真 p 驗收。

反覆執行 demo 會重新建立 gateway，兩個測試 token 都在記憶體、五分鐘到期。demo 的 finally 處理正常成功與拋錯清理；強制中止／斷電不能保證真 p fixture 還原，應交協調者核對。手動 server 用 SIGINT/SIGTERM 處理正常停止。真 p 更動 fixture 可能推進版本／revision，不宣稱完整 DB snapshot 不變；讀取本身的 snapshot 不變由 unit／PGlite 測試驗證。

本機 MCP 協議通過不表示 Claude 已連線；HTTP mock 通過不表示 Sites 或真 App 登入通過。實際檢查結果見 RESULT.md。

fixture 準備與工具讀取分開：`scripts/ai-gateway/source-p.mjs` 的 `resumeActor` 使用管理金鑰核對合成帳號、重設隨機密碼並準備真 Auth session；其後讀取使用 caller JWT／requireMember／caller RLS。fixture 控制也有管理 SQL，不表示整條啟動流程不用管理權限。沒有改變此行為。
