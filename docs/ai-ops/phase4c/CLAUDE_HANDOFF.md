# Claude 遠端 MCP 待辦

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

預期格式為本人控制的 `https://TRIP_RECORD_TEST_HOST_PLACEHOLDER/mcp`。這是地址格式，沒有已部署服務；不要直接設定佔位值，也不要把 ChatGPT Site 的 /mcp 當 Claude 的 App 入口。雲端工具設定不能填 localhost／127.0.0.1；本機 gateway 僅供本機 SDK client 測試，不開 tunnel。

本輪官方 SDK 1.32.2 的 Client + StreamableHTTPClientTransport 已在本機跑 initialize、tools/list、tools/call。只有五個唯讀工具：list_trips、get_itinerary、list_candidates、get_vote_summary、list_drafts。工具參數及錯誤見 API_CONTRACT.md。這是測試授權，並非 Claude、真 App 登入、真 OAuth 或遠端 grant 已完成。真 App MCP 仍回 MCP_GRANT_REQUIRED。

部署前要完成安全的外部身分鏈、OAuth（若目標 Claude 產品要求）、issuer/audience/client/PKCE/redirect/期限/refresh/撤銷、App 帳號唯一配對、逐人／client／旅程／操作 grant、目前成員權限和 caller RLS 交集。不能把測試 token 當部署憑證，不能用 service_role、工具 actor 或 confirmed 自行授權。每次呼叫及回傳前重新驗權，換帳號與撤權立即拒絕；寫入仍關閉。

本人需確認的 Claude 方案、遠端 MCP transport、OAuth 支援／metadata／client 註冊、工具 scope／錯誤顯示、工具資料保存與區域均「需外部確認」。本 repo 不能證明供應商能力或帳號可用方案。只有本人另行決定部署、登入及連線同意後才做外部測試；本輪不建立雲端資源、不設定外部金鑰、不註冊 MCP。

建議測試提示詞（只含合成資料）：

1. 「列出我有權讀的旅程，只顯示名稱、日期及 id。時區沒有提供就明說。」核對 App 本輪短碼與 id。
2. 本人在 App 改名後：「重新查同一旅程，讀現在的名字。」要求新工具結果，核對 id 不變，不能靠對話舊值。
3. 「讀這趟合成韓國行 Day 2，再列候選和彙總票數。不要猜營業時間或個人投票。」
4. 「列出同旅程可讀草案，用回傳的 id/name 讀 Day 3 雨天備案；正式行程保持不變。」本輪樣本是預置草案。
5. 撤銷連線後：「再讀同旅程。」應拒絕，不改用舊結果、另一帳號或寫入工具。重新配對後移除旅程資格，明細也應拒絕。

HTTP Sites 測試 client 和 MCP 測試 client 共享核心與資料來源，沒有呼叫任何模型。外部 Claude 與 ChatGPT 必須分別實測，不能把其中一家結果當另一家通過。
