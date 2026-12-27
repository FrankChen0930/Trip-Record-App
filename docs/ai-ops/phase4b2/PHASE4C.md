# Phase 4C 共用介面與接入條件

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

可共用五個唯讀操作（含 list_drafts）、窄欄位輸出、時區／Day 0／固定交通／票數分頁、InternalOperations 的候選 prepare/confirm/execute、本人批次查詢、undo preview/confirm/execute 及原 ImportService 完整 receipt。內部版本用 snapshot 字串；成功重送的 replayed 在外層。測試專用 SQL 必須另行產品化審查，不能直接加入 C 清單。

仍缺外部登入到 App actor 的可靠綁定、每個客戶端獨立 grant、trip／operation／selection／期限的交集、grant 撤銷與 token 生命週期驗證、可信任 App 確認 UI 接線，以及新草案的安全原子匯入路徑。未來指定候選預授權是另一個 extension point，不可把一次人工預覽變成永久 grant。

ChatGPT 接入時須獨立驗證 OAuth/session、真正 MCP channel metadata、grant 與回收、提示注入下的選取／確認分離及全欄位白名單；未驗前繼續 MCP_GRANT_REQUIRED。Claude 接入須分別驗證其 client/session/grant/重送與 App 確認行為，不能借用 ChatGPT 的權限或測試結果。兩者都不得把 JSON 的 human/confirmed/actor 標記當成授權，不得以服務金鑰代本人寫入。

本機測試入口不是已可從聊天直接操作 App。沒有連接 ChatGPT Sites／Claude／任何模型服務或註冊外部 MCP。日常 C 升級、備份還原、部署與正式模式建置均未授權；本輪不提供執行它們的捷徑。草案及完整核心示範的阻擋證據見 AUTH_FLOW，真 p 待驗命令見 DEMO。
