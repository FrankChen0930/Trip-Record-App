# 交給 ChatGPT 的私人測試版指示

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

請保留舊 Site，另用私人測試版。第一輪只接 list_trips。不要取得或改 Sites 登入、外掛或公開發布設定；不要接 D1 假資料 fallback。下列是待部署的設計，沒有執行外部測試。

伺服器端 adapter 只向固定 `https://TRIP_RECORD_TEST_HOST_PLACEHOLDER/api/ai/v1/operations` POST `{operation:"list_trips",input:{}}`。此地址是佔位，不可直接呼叫；本人確定受控 HTTPS host 後逐字固定，不接受瀏覽器／模型指定 URL 或 redirect。Bearer 只能由伺服器安全保存、依目前使用者取出，不能出現在前端 bundle、模型、URL 或 log。不要把本機測試 bearer 上線。依 API_CONTRACT.md 處理 `{ok,data/error}`、timezone=null、cursor 和 x-request-id。

必須先安全配對目前平台使用者與唯一 App account/member，顯示將連線的 App 帳號和旅程，由本人同意。外部身分、OAuth／交換 session、逐 client／使用者／旅程／操作 grant、撤銷及資料保存尚未完成。連線使用目前本人 caller RLS，不能用共用萬用帳號或 service_role，也不能靠 JSON 的 email/userId/confirmed 配對。Sites 可用的伺服器 adapter、登入配對與憑證保管能力均「需外部確認」；沒有合適能力就保持拒絕。

第一輪只顯示旅程名稱、日期、時區（null 顯示未提供），保存 id 供核對。不自動推算 Day、今天或行程事實。後端錯誤時顯示「連線未授權」或「暫時無法讀取」，保留非敏感 requestId；不得改用 D1、快取舊成功或假資料裝成成功。

成功範例（合成）：`{ok:true,data:{items:[{id:"40000000-0000-4000-8000-000000000080",name:"合成韓國行 abc123",startDate:"2035-01-16",endDate:"2035-01-20",timezone:null,availableOperations:["list_trips"]}],nextCursor:null}}`。

拒絕範例：`{ok:false,error:{code:"INVALID_SESSION",status:401}}`；摘要不足讀明細為 FORBIDDEN，隱藏旅程為 NOT_FOUND。收到 401 應停止使用已配對憑證，交本人重新連線，不自動換帳號或重試寫入。

驗收順序：本人在受控測試 App 建立含隨機短碼的合成旅程 → 私人版 list_trips 核對 tripId 與短碼 → 透過 App 測試流程改名 → 私人版重新查詢同 id 看新名稱，服務不重啟 → 撤銷該連線，確認拒絕 → 換帳號，確認不沿用前人結果。保存去識別 requestId，不保存 token。後續才另審查四個明細操作；本輪沒有外部寫入。

本機 client-http.mjs 只驗 HTTP 合約與共用 mock，不能證明 ChatGPT、Sites 網路、帳號配對或 OAuth。雲端設定不要填 localhost 或 127.0.0.1。不要把 Site 自己的 /mcp 當 App API。本輪不進行部署、外掛註冊或任何外部請求。
