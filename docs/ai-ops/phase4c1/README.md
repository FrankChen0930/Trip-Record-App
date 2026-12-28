# 4C.1 唯讀連線

這輪只處理主線 A。基底 007241b；實際 route 為 `app/api/ai/v1/operations/route.ts`，框架共用 handler 為 `lib/ai-connect/handler.ts`。舊 `scripts/ai-gateway` 不變，只有測試用途。沒有新增外部寫入／MCP route；真正 App MCP 維持 MCP_GRANT_REQUIRED。

POST body 只有 `{"operation":"list_trips","input":{}}`，input 可加 limit（1–50，預設 20）與 cursor（最多 1000 字元）。未知欄位、身分欄位、其他 operation 均拒絕。成功只回 `{ok:true,data:{items,nextCursor},requestId}`，每筆限 id、name、startDate、endDate、timezone、availableOperations。timezone 維持 null；availableOperations 只有 list_trips。錯誤為 `{ok:false,error:{code,status},requestId}`；每次回應另有 X-Request-ID 與 no-store，不提供資料 fallback。body stream 上限 4096 bytes。

外部 HTTP Bearer 是 32 隨機 bytes 的 opaque token，資料庫只存 SHA-256 雜湊。它不是 App session、runner bearer 或 OAuth。部署程式先用受限 broker 查 client、grant 與 token 的有效狀態，再由設定好的 issuer 簽 60 秒 `sub=user_id,role=authenticated,aud=authenticated` Supabase JWT。不把外部 token 送進 Supabase，設定介面拒絕 service_role／未知 API key，不用 service_role 讀取資料，也不接受請求提供 userId／email／actor／confirmed。issuer 只支援 Supabase legacy HS256 專案；其他簽章設定一律尚未支援，不能亂填另一種密鑰。

資料透過 SupabaseRepository、SupabaseReadPort 與 executeRead 共用核心授權。核心的 human 是既有 policy vocabulary，這條路徑沒有呼叫 executeAppRead、human session adapter 或 runner；外部權限另外由持久 grant 驗證。資料查詢先用 grant.trip_ids 限制 app_trip_summaries，再依 UUID 分頁；每次及回傳前重讀 grant、token、可信 client、App member 及旅程權限。任何錯誤拒絕，不回 provider 錯誤原文。cursor 沿核心 user/member/operation scope，不能當授權。

## App 操作服務 API

`lib/ai-connect/consent.ts` 是內部服務，不是外部工具或公開 HTTP route。coordinator 的測試 driver 呼叫它，代表明確的 App 使用者操作。正式 UI 尚未接線。

1. App 在可信任頁面顯示目前帳號、已登錄 client 名稱、唯一旅程、list_trips 與一小時期限；使用者明確同意才呼叫 `consentConnection(request, clientId, tripId)`。
2. request 必須帶目前 App Supabase session。服務用 requireMember 的 Auth getUser 驗證身分，再用既有核心驗旅程摘要權限，最後由同一 caller JWT 執行 ai_connect_consent。不能從聊天工具或模型欄位建 request。
3. 服務回 grantId、token、expiresAt。可信 server credential store 只把這個 token 配給此次連線的已驗證使用者／client，不可放模型、前端 bundle、URL、log 或共用帳號。資料庫 grant 一小時；schema 限最高 24 小時，首次限一旅程／一操作。scope 不可改；重新同意建立新 grant，version 固定 1，舊 grant 須撤銷。
4. 使用者解除一條連線時呼叫 `revokeConnection(request, grantId)`；SQL 只改本人的 revoked_at，其他帳號與其他連線不沿用。撤銷不可還原；不提供 refresh token、OAuth authorize／callback 或 token exchange route。

測試以 factory 注入合成 client，部署 route 不匯入 consent 模組。真正外部身分到 App 的配對、credential store 隔離、可信 UI 與供應商 OAuth 參數尚待實接。只有持有 bearer 即可讀到該 grant；外部平台切換帳號時必須清空／重新選取該使用者的 credential，不能繼續帶前人的 bearer。此限制不能靠模型提供 accountId 解決。

## 隔離 SQL 與權限

只新增 `supabase/phase4c1/20261228000300_read_connections.sql` 及同名 rollback；不在日常啟動／upgrade 清單，完全不安裝 4B.2 寫入函式。

| 物件／角色 | 權限 |
| --- | --- |
| ai_connect.clients | 由隔離管理程序登錄可信 client；authenticated／broker 只能 SELECT enabled client |
| ai_connect.grants | authenticated 只讀本人、以目前 member／可見單旅程 INSERT，只能 UPDATE 本人的 revoked_at；無 DELETE／scope 更新 |
| ai_connect.tokens | authenticated 只讀／新增本人 grant 的 hash，token expiry 不得超過 grant；無 UPDATE／DELETE |
| ai_connect_broker | 新增 NOLOGIN、NOSUPERUSER、NOBYPASSRLS、NOINHERIT role；只讀新三表，不授予既有 App 表或寫入權 |
| ai_connect_consent／ai_connect_revoke | SECURITY INVOKER、固定空 search_path；僅 authenticated EXECUTE，PUBLIC／anon 無 EXECUTE |
| 新三表 | ENABLE／FORCE RLS；owner 同意／撤銷政策與 broker 唯讀政策，既有 App RLS／roles ACL 不改 |

部署另用新 LOGIN role，僅繼承 ai_connect_broker，無 App 表 SELECT、無其他 role membership、無 superuser／BYPASSRLS／CREATEROLE／CREATEDB。brokerLookup 每次查其屬性並拒絕高權限／App 讀取權。broker 完全不讀旅程；資料讀取始終使用 authenticated JWT。broker database credential 及 JWT signing secret 是高敏感設定，只限 server；本輪沒有設定它們。

rollback 逐一 DROP 本輪兩函式、三表、schema、broker role，不用 CASCADE。先停服務、關 pool、刪除此輪另建 login role／membership，再執行 rollback；未知依賴存在時拒絕。測試另比對既有函式全文、ACL、policy、表 RLS 與 roles 屬性，業務資料不變。PG17 實測由 coordinator 保存，不能借 PGlite owner 屬性代替。

驗證命令與未驗證條件見 [COORDINATOR_COMMANDS.md](COORDINATOR_COMMANDS.md) 及 [STAGING.md](STAGING.md)。本輪檢查結果見 [RESULT.md](RESULT.md)。
