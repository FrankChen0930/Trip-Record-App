# Phase 4C｜先看這頁

本機 HTTP 與官方 SDK MCP 可讀同一份合成資料，已驗短碼／即時改名、Day 2、候選／票數、Day 3 預置雨天草案、正式行程不變、獨立撤銷及共同失去旅程明細資格。這是測試授權，不是 App 登入或真 OAuth；真 App MCP 仍回 MCP_GRANT_REQUIRED。

工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-fin`，branch `wt/p4c0`，基底 `69606a5` 加既有 gap 文件 `3611ab3`。本輪受測程式與提交見 VERSIONS.md。4B.2 由另一 worker 在 wt/p4b2-write 實作，這是委託時狀態；本 worker 未整合或驗收該分支，不宣稱寫入完成。本輪草案採預置樣本，未依賴 4B.2 寫入。後續整合只需特別核對 contracts/service/port 的第五讀取操作，不能覆蓋寫入的 re-auth/version/undo 保護。

已實跑的一鍵驗收：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
node --experimental-strip-types scripts/ai-gateway/demo.mjs --source mock
```

已實跑的手動啟動／停止流程（同終端；服務不自動綁定 token，完整驗收用上面 demo）：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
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
| PGlite | 已驗 caller RLS 草案與既有回歸；全套結果見 RESULT.md |
| 真 p／真 Supabase Auth | 新 gateway 未驗證；精確協調者指令見 COORDINATOR_COMMANDS.md |
| 真 OAuth／外部 grant | 未實作、未驗證，App MCP 持續拒絕 |
| ChatGPT／Sites | 外部未驗證；只備好 SITES_HANDOFF.md |
| Claude | 外部未驗證；只備好 CLAUDE_HANDOFF.md |

本人醒來後最少只需：先跑一次 mock 指令看證據；決定是否讓協調者跑新 disposable p；確認 4B.2 實際交付版本。若要外部試用，再另決定 HTTPS 測試部署、身分／grant 設計，最後由本人登入並同意連線，細項見 ONLINE_TEST_INVENTORY.md，供應商能力一律「需外部確認」。不需要現在改 Sites 登入或外掛。

本次 Windows D 單次可用 71,551,459,328 bytes，超過原 60 GiB 門檻 7,126,949,888 bytes；協調者啟 p 前仍要重測。本輪未起 p、Docker、App 或瀏覽器；所有本輪 mock 服務已關閉並驗埠釋放。沒有停止 3000／B／C，沒有 push／merge／rebase／雲端資源變動。完整結果、版本及命令分別在 RESULT.md、VERSIONS.md、COORDINATOR_COMMANDS.md。
