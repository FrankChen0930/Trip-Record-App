# Phase 4B 共用唯讀介面

這是 App 內部服務與本機測試入口，**不是外部 ChatGPT／Claude 連線**。沒有新增 HTTP／MCP 伺服器、模型呼叫或遠端註冊。真正 MCP 通道固定回 `MCP_GRANT_REQUIRED`；不可把 MCP 請求標成 `human` 來使用此服務。

`lib/ai-ops/app.ts` 的 `executeAppRead(request,input,channel)` 先用既有 `requireMember` 驗證目前 JWT。`channel` 是可信任的傳輸層資訊，不在 JSON 輸入中。每次操作都建立新 context，再以 `authorizeTripAction` 重讀綁定、成員狀態、群組、參與關係及欄位權限；輸出前再檢查一次。`executeRead` 是供可信任伺服器與測試使用的核心，不是可接受 CLI actor 的端點。不沿用前一次操作的授權結果，不傳入維護授權。

資料來源沿用 `tripsApi`／`itineraryApi`／`pretripApi` 的查詢與 RPC，使用 caller JWT 的 `SupabaseRepository` 和 `SupabaseReadPort`。不直接呼叫瀏覽器 singleton，也不讀取整份 `PretripBundle`。票數沿用 `voteTally`。服務沒有 import prepare、收據或寫入方法。

## 操作與白名單

所有輸入拒絕未知欄位，包括 actor、memberId、userId、channel、grant。UUID 必須合法。成功為 `{ok:true,data:...}`；失敗為 `{ok:false,error:{code,status}}`，不傳回 DB／Auth 錯誤原文。

| 操作 | 輸入 | data 白名單 |
| --- | --- | --- |
| `list_trips` | `operation`；可選 `limit,cursor` | `items:[{id,name,startDate,endDate,timezone,availableOperations}],nextCursor` |
| `get_itinerary` | `operation,tripId`；`day` 或 `date` 擇一；可選 `draft:{id,name}` | `tripId,date,day,timezone,plan,timed,timeTbd,fixed`；活動項目只有 `id,name,startTime,endTime,category` |
| `list_candidates` | `operation,tripId`；可選 `limit,cursor` | `items:[{id,name,category}],nextCursor` |
| `get_vote_summary` | `operation,tripId`；可選 `limit,cursor` | `items:[{candidateId,counts,score,validVoteCount,eligibleCount}],nextCursor`；counts 只有 `3,2,0,-1,-3` |

`plan` 是 `{kind:'official'}` 或 `{kind:'draft',id,name}`。正式行程使用 `app_formal_itinerary` 與目前 active plan，保留 plan_id 為 null 的共同行程；不混入 inactive plan。草案必須指定同旅程、可讀、名稱相符且非 active 的方案，另用 `app_pretrip_items`。活動只輸出 activity，不輸出票券。固定航班與住宿另放 fixed，不受方案切換影響。沒有 start_time 的項目只放 timeTbd；有時間的項目按開始時間、ID 排序。

date 是旅程起點時區中的 `YYYY-MM-DD` 曆日，不接受 UTC timestamp，不使用伺服器本地日期。每次以 caller session 呼叫 `app_destinations_read` 讀 day_zero，與 App 日檢視使用同一設定。關閉時 start_date 是 Day 1；開啟時 start_date 是 Day 0。兩者有效日期都是 start_date 至 end_date（含首末日），天數不增加；五天旅程分別是 Day 1–5 或 Day 0–4，不包含出發前一天。讀取結束再核對 day_zero，設定中途改變時回 DATA_UNAVAILABLE。先檢查時區與真實曆日，再做曆日加減，避免 DST／主機時區改變映射。缺少可用日期或時區時拒絕讀取行程。

`fixed` 每項只回 `id,name,type,startLocal,endLocal,startTimezone,endTimezone`，type 為 flight 或 lodging。沿用 FixedTimeline 的 caller RLS 來源：`travel_timeline_refs` 與 `flight_segments`／`lodging_stays` 的可讀列交集，沒有 reference 的訂單不列入。航班只能由既有 passenger RLS 可讀，主辦人不繞過限制。所有來源都窄選欄位；不查 `booking_private_details`、票碼、訂位代碼、notes 或私人訂單內容。

固定項目沿用 App 的曆日條件：航班出發當地日期 ≤ date ≤ 抵達當地日期；住宿入住當地日期 ≤ date < 退房當地日期。時間是來源原有的無時區 local timestamp 文字，出發與抵達各保留自己的 IANA 時區；住宿兩端使用住宿時區。不得把 fixed 的時間套成回應頂層的旅程時區，也不把跨夜航班裁成當日時間。fixed 按 startLocal、ID 排序，這是穩定呈現順序，不表示跨時區的絕對時間排序。正式與草案使用相同固定項目。

既有 `app_trip_summaries` 供摘要使用者讀日期，但 `app_trip_authorization_facts` 只向參與者提供時區。因此摘要使用者的 `timezone` 是 **null**，不是假定 UTC；endDate 也可為 null。參與者取得真實旅程時區。這是本輪禁止修改 SQL 投影下的已知規格缺口，仍需後續獨立審查才可讓摘要使用者取得時區。

候選固定只回 id／名稱／分類，連參與者也不額外回地址、備註或來源。只讀 caller RLS 可見的候選，不使用匯入讀取 RPC。分頁預設 20、最少 1、最多 50；依 UUID 升冪做 keyset 分頁，nextCursor 為 null 表示結束。list_trips 與票數也使用同樣的有界分頁，票數分頁單位是候選。cursor 綁 user、member、trip、operation；換帳號或操作必須重新開始。cursor 只表示位置，不是權限或簽章；客戶端修改位置不能取得未授權資料。新增／刪除時仍按 ID 前進，不保證跨頁固定資料庫 snapshot。

票數只計 `app_pretrip_voters` 認定的 active、已綁定參與者；RLS 再排除失效身分的票。服務排除五級以外的值，沿用既有每人每候選一票彙總。0 是有效回覆；未回覆不補成 0。有效票數不包含失權者。從不傳回個人票、成員 ID、暱稱、逐人意見或未回覆名單。

為避免 PostgREST 1000 列上限造成漏票／漏行程，活動行程按日、固定來源、票及有效身分以 500 列讀取，最多 10000 列；達到安全上限明確回 DATA_UNAVAILABLE，絕不回截斷的成功摘要。DB authenticated 的 8 秒限制不變。

## 權限矩陣

權限是 App 欄位權限、工具白名單與 caller RLS 的交集。`availableOperations` 只列本輪唯讀操作，不包含未來工具。摘要權不升級成規劃權。

| 身分／關係 | list_trips | 正式行程／草案 | 候選 | 票數 |
| --- | --- | --- | --- | --- |
| active 主辦人／旅伴 | 可見旅程摘要 | `itinerary`／`drafts` 欄位權限 | `places` 欄位及候選 RLS | `vote_summary` 欄位及投票 RLS |
| 同群組 limited 摘要使用者 | 摘要，操作僅 list_trips | FORBIDDEN | FORBIDDEN | FORBIDDEN |
| group_shared 非參與者 | 摘要 | 工具要求 itinerary，不開放 published_itinerary 替代 | App 允許 places，但仍受既有候選 RLS，可能為空 | FORBIDDEN |
| 未受邀／移除參與關係且不同群組 | 不列出隱藏旅程 | NOT_FOUND | NOT_FOUND | NOT_FOUND |
| suspended／失效綁定／換成無效 session | MEMBER_REQUIRED／INVALID_SESSION | 同左 | 同左 | 同左 |
| 任何 MCP 請求 | MCP_GRANT_REQUIRED | 同左 | 同左 | 同左 |

隱藏與不存在的 trip 使用同一 NOT_FOUND；草案不存在、跨旅程、名稱不符或實際為 active 也使用 NOT_FOUND。摘要可見但欄位不可讀才使用 FORBIDDEN。列出旅程時若關係在讀取期間改變，整次失敗，不回傳已失權摘要。

任何身分均不回整筆 trips、PretripBundle、票碼、私人日記／備註、匯入原文／來源紀錄、憑證或未同意分享偏好；即使本人可在 App 讀取，工具也不開放。

## 錯誤契約

| code | status | 意義 |
| --- | --- | --- |
| AUTH_REQUIRED | 401 | 沒有 Bearer session |
| INVALID_SESSION | 401 | Auth 未驗證目前 session |
| MEMBER_REQUIRED | 403 | 沒有唯一有效綁定，或成員已失效 |
| MCP_GRANT_REQUIRED | 403 | 本輪 MCP 固定關閉 |
| NOT_FOUND | 404 | 隱藏／不存在旅程，或不可指定的草案 |
| FORBIDDEN | 403 | 看得到摘要，但沒有該欄位權限 |
| INVALID_INPUT | 400 | 未知欄位／操作、參數錯誤或超出分頁限制 |
| INVALID_ID | 400 | UUID 格式錯誤 |
| INVALID_CURSOR | 400 | cursor 無效或不屬目前帳號／旅程／操作 |
| DATE_OUT_OF_RANGE | 400 | 無效曆日或不在旅程起訖日內，或 Day 不在目前 day_zero 對應範圍 |
| AUTHORIZATION_UNAVAILABLE | 503 | 無法確認授權資料 |
| DATA_UNAVAILABLE | 503 | 資料讀取失敗、必要日期／時區缺失或安全上限 |
| WRITE_TOOLS_DISABLED | 403 | 四個未來操作全部拒絕，包含 list_activity |

先檢查 MCP 與成員，再解析操作參數。因此 MCP 連未知／寫入操作也回 MCP_GRANT_REQUIRED；失效成員不取得旅程錯誤差異。
