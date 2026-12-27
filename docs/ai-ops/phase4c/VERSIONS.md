# 版本與整合邊界

本 worktree `/home/frank/projects/travel-record-project/my-trip-app-wt-fin`，branch wt/p4c0；基底 69606a5，加原本 gap 文件 3611ab3。受測程式完整 SHA：539d6dc2505df284abd2e57a05c4b8d54658915e（完整值以交接 FINAL_COMMIT.txt／git log 核對；文件提交會在其後）。

| 提交 | 內容 |
| --- | --- |
| 019bbd8 | feat(ai-ops): list caller-readable inactive drafts |
| 539d6dc | feat(ai-gateway): add isolated test HTTP and SDK MCP read demo |

每個本輪 commit 訊息末行都有 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。第三個文件提交在最終回覆及交接 FINAL_COMMIT.txt 列出，不在自身內容寫入會改變自己的 hash。

安裝版本實讀：Node v24.19.0、Next 16.5.3、React 19.2.3、官方 MCP SDK 1.32.2、PGlite 0.6.4。只加 MCP SDK devDependency，沒有 build。精確 checks 與結果見 RESULT.md，完整命令見 COORDINATOR_COMMANDS.md。logs 是本輪結果，未拿舊 handoff 的 pass 數當新版證據。

本輪對既有 lib/ai-ops 的改動限第五讀取 op／input／output、availableOperations、dispatch branch 及 caller port 的 additive draft 查詢。查詢 helper 在新 drafts.ts；transport、測試授權、兩 client、fixture adapters 和 demo 全在新 scripts/ai-gateway 檔案。既有 mock 本體沒有更動；新 source-mock 加上草案能力，舊 CLI flow 仍是原四讀取，五工具驗收請用新 gateway demo。

既有 service.test.ts／scripts/ai-ops/verify.mjs 的精確操作陣列斷言新增 list_drafts，沒有移除舊斷言。scripts/ai-ops/pglite.mjs 的 query builder 新增 neq，不改 RLS 模擬身分；新 tests/db/ai-gateway-drafts.test.mjs 跑既有實際 SQL/RLS。

4B.2 worker 的 lib/ai-ops/contracts.ts、service.ts、port.ts 可能也有變更；整合時逐項保留第五讀取與寫入版本／確認／undo 保護。不要整檔覆蓋，不改真 App lib/server/authorization.ts 的 MCP 拒絕。不在本輪合併或操作另一 worktree。4B.2 的受測 SHA／實際完成狀態由該 worker 交付，本文件沒有推定它完成。

真 p adapter 已備妥但未執行；其固定使用者驗證與 cleanup 行為仍待協調者真 p 驗證。PGlite 不能證明真 Auth、PostgREST、PG17 並行、供應商 transport 或 OAuth。真正外部方案仍需另外審查和本人授權。
