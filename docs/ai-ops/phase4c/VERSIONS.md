# 版本與證據分界

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

基底為 69606a5；整合修正前 HEAD 為 ed40d2d。新的 SQL 完整集合檢查與 owner 證據工具在本機提交 `2874700df6bf0fdfa086c34db67c909a457841a1`；精確受測 SHA 與結果見 INTEGRATED_EVIDENCE.md。文件提交在程式提交後，沒有 push、merge 或 rebase。

| 證據範圍 | 分支／提交 | 意義 |
| --- | --- | --- |
| 4B.2 來源 | wt/p4b2-write | 來源 RESULT 的 815 unit、267 scripts、276 PGlite 等歷史數字，不當成本次結果 |
| 4C.0 來源 | wt/p4c0，019bbd8、539d6dc | 來源 RESULT 的 813 unit、271 scripts、266 PGlite；來源工作樹不供操作 |
| 整合修正前 | wt/p4bc-int，ed40d2d | 協調者回報真 p 寫入 suite/demo、gateway 兩次、九項讀取；離線 817/275/277 |
| 本次修正 | wt/p4bc-int，2874700 | 完整操作集合、owner 屬性與文件修正；本次新 p 尚未執行 |

整合提交：09af294、ad49e8a、30a6dfc、91036b5、43a3110、7975aef、a47d454、ed40d2d。來源 019bbd8／539d6dc 對應整合 7975aef／a47d454，不把來源與整合當成兩次驗收。

版本沿用 Node v24.19.0、Next 16.5.3、React 19.2.3、MCP SDK 1.32.2、PGlite 0.6.4；本次未安裝套件、未 build。新 SQL 函式 MD5 及 apply/rollback SHA-256 以 supabase/phase4b2/perf-only.json 為準；既有 A/B SQL 未變更。

來源程式檔案、測試授權、HTTP／SDK MCP 只在隔離 scripts 入口使用；真正 App MCP 仍拒絕 MCP_GRANT_REQUIRED。4B.2 與第五項讀取已整合，re-auth/version/undo 保護保留。真 OAuth、外部 ChatGPT／Claude 與四站新草案未驗證。
