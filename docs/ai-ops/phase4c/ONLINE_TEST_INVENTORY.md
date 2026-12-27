# 上線測試最短路徑盤點

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

只讀核對 docs/ops/STAGING_ENVIRONMENT_MATRIX.md、STAGING_SETUP_RUNBOOK.md、STAGING_IMPLEMENTATION_REPORT.md 及 lib/server 授權邊界；沒有讀 env／credentials、平台現況或遠端 URL。舊文件提供獨立 staging、Preview branch 限制、deploy guard、精確 allowlist 與 OAuth callback 範本，但沒有證據證明現在已有可用的受控遠端讀取 gateway。本機 scripts 不會被 App release 自動打包，也沒有新增 App route。

| 項目 | repo 有什麼 | 還缺什麼／由誰處理 |
| --- | --- | --- |
| 讀取核心 | 五操作、欄位白名單、重新驗權 | 已整合；本次修正待新 p 驗證 |
| 本機 transport | HTTP 和真 SDK MCP，mock 已跑 | ed40d2d 已回報通過；修正後由協調者依命令重驗 |
| HTTPS gateway | 只有固定地址佔位 | 本人決定獨立受控測試部署，另授權實作／部署；不得直接公開此測試 server |
| 外部身分／grant | 真 App MCP 仍拒絕 | 本人決定 OAuth／交換 session，實作唯一帳號配對、持久 grant、撤銷、caller RLS，另審查 |
| 憑證／稽核／限流 | 測試 token 僅記憶體 | 部署版安全保管、逐 client/user/trip 限流、稽核、保存和刪除政策 |
| Sites 私人版 | SITES_HANDOFF.md 可交付 | 本人保留舊版、登入並建立私人測試版；adapter 能力需外部確認 |
| Claude | CLAUDE_HANDOFF.md 可交付 | 本人決定方案、登入、同意連線；transport/OAuth/資料保存需外部確認 |

本人醒來後依序：先看 START_HERE 的 mock 證據 → 決定是否讓協調者跑新 disposable p → 核對本次受測版本與整合證據 → 決定是否另行授權外部身分／grant 和 HTTPS 測試部署 → 私下填精確測試 host、設定憑證並登入同意 → 分別驗 Sites 的 list_trips 短碼／改名及 Claude MCP。沒有安全授權鏈時停在 MCP_GRANT_REQUIRED。

本輪沒有建立雲端資源、修改 GitHub／Vercel／Supabase 設定、設定外部 keys、登入供應商、外部模型／工具測試、Sites 發布或日常 C 升級。舊 staging 文件的操作步驟不構成本輪授權。方案差異、遠端可達性、帳號配對 UI、OAuth、資料處理區域與保存條款皆「需外部確認」。

來源分支在 2026-12-28 只跑 df：Windows D 可用 71,551,459,328 bytes，比既有 60 GiB 門檻多 7,126,949,888 bytes。這是單次讀值，不代表啟動時尖峰足夠；協調者仍須重跑原 preflight。未起 Docker，沒有 p 可由本 worker 清理。不得停 3000、B、C 或別人的服務。
