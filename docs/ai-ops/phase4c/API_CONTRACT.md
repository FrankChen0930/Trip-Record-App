# Phase 4C 本機測試契約

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

這是測試授權。服務只聽 127.0.0.1，預設自動選埠；手動模式用 3210。不部署到 App，不接受外部目的地或工具指定身分。真 App MCP 仍回 MCP_GRANT_REQUIRED。這份契約沒有授權上線或解除外部寫入限制。

| 路徑 | 方法 | 認證／行為 |
| --- | --- | --- |
| `/healthz` | GET | 不需 token；僅 `{ "ok":true,"mode":"mock" }` 或 mode=p；不回 env、URL、帳號、憑證 |
| `/api/ai/v1/operations` | POST | Bearer 測試連線 token；JSON 必須只有 operation、input |
| `/mcp` | POST、GET | 相同 Bearer；官方 SDK 1.32.2 Streamable HTTP。實測 initialize、tools/list、tools/call。採 stateless JSON response，GET 交 SDK 處理並回 200 text/event-stream；client 關閉時清理，不保存跨請求 session |

不開 CORS，不接受 Origin 或非該埠的 127.0.0.1 Host。JSON 上限 16 KiB。請求回 `x-request-id` 隨機識別，不含憑證。HTTP 操作成功 status=200；失敗 status=error.status。錯誤只回 `{ok:false,error:{code,status}}`。MCP 協議結果的 content[0].text 是相同契約的 JSON，isError 反映操作失敗；未通過 transport 認證時直接 HTTP 401。協議解析錯誤可使用 SDK 的 JSON-RPC 錯誤格式，不能當成功工具結果。

## 測試連線

可信 runner 在程序內建立 conn-sites、conn-claude，各有獨立隨機 256-bit token，綁同一個 source 的固定合成 member。操作集合預設空，期限預設五分鐘，過期、未綁定、撤銷均 401 INVALID_SESSION。缺少操作 scope 回 403 FORBIDDEN。重新綁定使該連線舊 token 失效；另一連線不變。回傳資料前再次核對連線與當下 App 成員／旅程權限。

控制物件只有 runner 持有，沒有 admin HTTP route。工具 JSON 不得傳 actor、channel、role、confirmed、memberId、userId、grant 或任意 URL。手動服務預設沒有綁定連線，只有 health 能成功；demo 在程序內綁定並把 token 直接交給 client，不印出 token。停止程序即失去全部測試 token。測試 bearer 不是 App 登入，也不是 OAuth。

這個測試層把已驗證連線交給可信的內部 fixture/session adapter；既有 context 型別在該 adapter 內使用 human，僅代表內部合成測試入口，不代表 MCP 使用者已人工登入或取得 App grant。不能把這段 adapter 搬進正式外部 route。mock 使用同一個 MemoryRepository；p 僅由協調者啟動，先跑 perfTarget／exactApi，固定 p API 55621、DB 55622、PG17、authenticated 8 秒。以真合成使用者 Auth session 驗身分，固定原始 user/member，使用 SupabaseRepository 和 SupabaseReadPort caller RLS。fixture 控制可改合成資料；讀取絕不用 service_role，也不把外部請求送進 App 當 human。

## 五個工具

| operation | input | data |
| --- | --- | --- |
| list_trips | `{limit?,cursor?}` | `{items:[{id,name,startDate,endDate,timezone,availableOperations}],nextCursor}` |
| get_itinerary | `{tripId,day 或 date,draft?:{id,name}}` | `{tripId,date,day,timezone,plan,timed,timeTbd,fixed}`，沿用 Phase 4B 的窄欄位 |
| list_candidates | `{tripId,limit?,cursor?}` | `{items:[{id,name,category}],nextCursor}` |
| get_vote_summary | `{tripId,limit?,cursor?}` | 只回各候選五級 counts、score、validVoteCount、eligibleCount |
| list_drafts | `{tripId,limit?,cursor?}` | `{items:[{id,name}],nextCursor}` |

MCP tools/list 固定只有這五個 readOnlyHint 工具。工具參數只有 input，不含 operation；工具名稱提供 operation。HTTP envelope 的 operation 則與 input 分開。寫入和 list_activity 都回 WRITE_TOOLS_DISABLED，不公布為 MCP 工具。未知操作／欄位回 INVALID_INPUT；未知根欄位也拒絕。

list_drafts 需要 drafts 欄位權限、同旅程及 caller 可見資料，排除 active。現有 trip_plans 沒有 deleted_at；已實體刪除的方案不列出。只輸出 id/name，可原樣放進 get_itinerary.draft；名稱不符、active、跨旅程、刪除或不存在回 NOT_FOUND。讀取前後檢查 active plan 和權限，切換時拒絕混合結果。summary-only 不取得草案。

摘要 timezone 可能為 null，表示未提供，不能補 UTC、裝置或首爾時區，也不據此計算今天、Day 或倒數。行程日期遵循旅程時區和 caller 的 day_zero；固定航班住宿保留各自時區、跨夜與退房日規則。有效票排除失權／無效等級，0 是已回覆，未投不補 0。不回私人備註、日記、票碼、個人票、收據或 session。

分頁預設 20、上限 50，依 UUID keyset；nextCursor=null 結束。cursor 綁 user/member/trip/operation，換帳號或操作重新開始；它不是 grant，也不是固定 snapshot。保留既有 500 列分段、10000 安全上限、DB 8 秒限制。

## 最小合成例子

下列是文件範例，不是實際憑證。HTTP Authorization 使用由 runner 傳入的 Bearer TEST_TOKEN_PLACEHOLDER。

```json
{"operation":"list_trips","input":{"limit":1}}
```

```json
{"ok":true,"data":{"items":[{"id":"40000000-0000-4000-8000-000000000080","name":"合成韓國行 abc123","startDate":"2035-01-16","endDate":"2035-01-20","timezone":"Asia/Seoul","availableOperations":["list_trips","get_itinerary","list_candidates","get_vote_summary","list_drafts"]}],"nextCursor":null}}
```

```json
{"operation":"list_drafts","input":{"tripId":"40000000-0000-4000-8000-000000000080"}}
```

```json
{"ok":true,"data":{"items":[{"id":"40000000-0000-4000-8000-000000000101","name":"雨天草案"}],"nextCursor":null}}
```

```json
{"operation":"get_itinerary","input":{"tripId":"40000000-0000-4000-8000-000000000080","day":3,"draft":{"id":"40000000-0000-4000-8000-000000000101","name":"雨天草案"}}}
```

```json
{"ok":false,"error":{"code":"INVALID_SESSION","status":401}}
```

撤銷連線後兩個 transport 都不能再讀；撤銷旅程資格但仍在同群組可保留摘要，明細回 FORBIDDEN。隱藏／不存在回同一 NOT_FOUND。失效成員回 MEMBER_REQUIRED，無法確認資料回 DATA_UNAVAILABLE／AUTHORIZATION_UNAVAILABLE。完整既有 code/status 表見 ../phase4b/CONTRACT.md；真 App MCP 固定拒絕行為不受本測試層影響。

fixture 準備與工具讀取分開：`scripts/ai-gateway/source-p.mjs` 的 `resumeActor` 使用管理金鑰核對合成帳號、重設隨機密碼並準備真 Auth session；其後讀取使用 caller JWT／requireMember／caller RLS。fixture 控制也有管理 SQL，不表示整條啟動流程不用管理權限。沒有改變此行為。
