# Phase 4C｜先看這頁

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`，分支 `wt/p4bc-int`。4B.2 與 4C.0 已整合，修正前基準為 `ed40d2d`；本次受測程式為 `2874700`，結果見 INTEGRATED_EVIDENCE.md。內部候選新增、本人批次查詢與撤銷可用；create_plan_draft 保持 DRAFT_IMPORT_UNSUPPORTED，四站草案流程尚未完成。gateway 使用預置草案。這是本機測試授權，真 App MCP 仍回 MCP_GRANT_REQUIRED；外部寫入仍拒絕。來源與整合結果分列於 [整合驗證紀錄](INTEGRATED_EVIDENCE.md)，新 p 按 [協調者命令](COORDINATOR_COMMANDS.md) 執行。

已實跑的一鍵驗收：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node --experimental-strip-types scripts/ai-gateway/demo.mjs --source mock
```

來源分支曾實跑的手動啟動／停止流程，本輪未另重驗（同終端；服務不自動綁定 token，完整驗收用上面 demo）：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node --experimental-strip-types scripts/ai-gateway/server.mjs --test-mode --source mock &
p4c_gateway_pid=$!
```

```bash
kill -INT "$p4c_gateway_pid"
wait "$p4c_gateway_pid"
```

| 層次 | 本輪結果 |
| --- | --- |
| 本機 HTTP | 已驗 mock、五操作、白名單與拒絕 |
| 本機 MCP 協議 | 已驗官方 SDK initialize、tools/list、tools/call、GET SSE、拒絕 |
| mock | 已驗共用 repository、兩端改名、撤權、停止釋放埠 |
| PGlite | 已驗 caller RLS 草案與既有回歸；本次全套 281 通過，見 INTEGRATED_EVIDENCE.md |
| 真 p／真 Supabase Auth | 協調者已回報 ed40d2d 通過；本次 SQL 修正待新 p 重驗，見整合紀錄 |
| 真 OAuth／外部 grant | 未實作、未驗證，App MCP 持續拒絕 |
| ChatGPT／Sites | 外部未驗證；只備好 SITES_HANDOFF.md |
| Claude | 外部未驗證；只備好 CLAUDE_HANDOFF.md |

本人醒來後最少只需：先跑一次 mock 指令看證據；決定是否讓協調者跑新 disposable p；核對本次整合驗證紀錄。若要外部試用，再另決定 HTTPS 測試部署、身分／grant 設計，最後由本人登入並同意連線，細項見 ONLINE_TEST_INVENTORY.md，供應商能力一律「需外部確認」。不需要現在改 Sites 登入或外掛。

來源分支的 Windows D 單次讀值為 71,551,459,328 bytes，超過原 60 GiB 門檻 7,126,949,888 bytes；協調者啟 p 前仍要重測。本輪未起 p、Docker、App 或瀏覽器；所有本輪 mock 服務已關閉並驗埠釋放。沒有停止 3000／B／C，沒有 push／merge／rebase／雲端資源變動。完整結果、版本及命令分別在 INTEGRATED_EVIDENCE.md、VERSIONS.md、COORDINATOR_COMMANDS.md。

fixture 準備與工具讀取分開：`scripts/ai-gateway/source-p.mjs` 的 `resumeActor` 使用管理金鑰核對合成帳號、重設隨機密碼並準備真 Auth session；其後讀取使用 caller JWT／requireMember／caller RLS。fixture 控制也有管理 SQL，不表示整條啟動流程不用管理權限。沒有改變此行為。
