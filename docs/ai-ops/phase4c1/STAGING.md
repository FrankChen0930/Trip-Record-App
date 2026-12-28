# 候選 staging 交付包

目前沒有部署、測試主機或外部 URL。此包是送審材料，不能直接對外啟用。先完成 coordinator 真 p 驗收，之後另由本人核准測試主機、隔離測試庫與外部身分配對。本輪沒有查供應商最新報價、建雲端資源、註冊 client 或設定平台秘密。

真正 Next 部署入口為 `app/api/ai/v1/operations/route.ts`（Node runtime，force-dynamic）；handler 是 `lib/ai-connect/handler.ts`，production resolver 是 `lib/ai-connect/runtime.ts`。不要公開 scripts/ai-gateway、scripts/ai-connect 或 localhost listener。route 沒有 fixture/admin/reset、測試登入、test issuer 或 mock fallback；`scripts/ai-connect/boundary.test.mjs` 以 TypeScript 發出後的 import graph 驗證，另檢查沒有 serverAuth／App human adapter 匯入。這是靜態依賴證據，沒有跑 Next production build 或驗產物。

現有 pg 8.23.1 從 devDependency 移到 runtime dependency；未新增版本、未安裝套件。broker 需要 Node pg TCP 與正確 TLS 憑證。平台部署前需另驗 build、server tracing、pg 封裝與網路連線；本輪沒有宣稱可直接發布的 bundle 已驗。

| server-only 變數名稱 | 用途／缺少時行為 |
| --- | --- |
| AI_CONNECT_READ_ENABLED | 只有逐字 true 才啟用；未設定預設 503 ENTRY_DISABLED，日常試用／release defaults 保持未設定 |
| AI_CONNECT_ALLOWED_HOSTS | 以逗號列出精確 host[:port]，無 wildcard、scheme 或 path；空值全部拒絕。使用實際核准 host，不填虛構地址 |
| AI_CONNECT_BROKER_DATABASE_URL | 隔離測試庫新 LOGIN role 的私密連線設定，只繼承 ai_connect_broker，沒有 App 表讀取／寫入權；禁止 postgres／service role／BYPASSRLS；遠端必須 sslmode=verify-full 並驗證憑證 |
| AI_CONNECT_SUPABASE_URL | 與 broker 相同隔離專案的 Supabase HTTPS origin；不接收模型指定 URL、不跟隨 redirect；只有受控本機測試可用 127.0.0.1 HTTP |
| AI_CONNECT_SUPABASE_ANON_KEY | 同專案 anon／publishable API key；不填 service_role／admin key |
| AI_CONNECT_SUPABASE_JWT_SECRET | 同一隔離專案的 legacy HS256 signing secret；伺服器簽 60 秒 authenticated JWT，只含必要 claims；沒有值就拒絕，沒有預設或假密鑰 |

變數沒有 NEXT_PUBLIC 前綴。App 內部 consent service 沿用 App 已存在的 NEXT_PUBLIC_SUPABASE_URL／NEXT_PUBLIC_SUPABASE_ANON_KEY 來驗目前 session；這些也必須指向同一隔離測試庫。不能把 staging 專案的 token 送另一個正式專案。簽章密鑰可代表該測試專案任何使用者，因此必須隔離專案、限 server 存取，不能只靠 grant 當密鑰外洩後的保護。

## 主機、callback 與身分配對

AI_CONNECT_ALLOWED_HOSTS 必須只有本人核准的測試 host；proxy 要保留正確 request URL，不信任任意 X-Forwarded-Host。沒有開 CORS，帶 Origin 的外部請求直接拒絕，也沒有新增 OAuth callback。trusted clients 只由隔離管理程序登錄，不接受請求新增 client 或提供 client metadata。

目前提供的是 App 真 session → 人工 consent 服務 → opaque connection credential 的介面。尚未實作 OAuth authorize／token exchange／callback／refresh，也沒有真外部供應商 client ID、issuer、audience、PKCE、state、redirect allowlist 或身份配對。若接供應商 OAuth，必須使用供應商實際提供的 HTTPS callback，逐字登錄並驗 state／PKCE／client／audience；現階段 callback 清單為空，不提供猜測 URL。

外部 server adapter 必須依已驗平台使用者分開保管每條 credential，換帳號清空前人 credential；App UI 要顯示帳號、client、旅程、scope、期限與撤銷。這些接線完成前不能把本機 test driver 當真 OAuth 或直接交模型使用。此輪不打開真 App MCP，也不開外部寫入。

## 唯一推薦方案與本人要核准的變更

建議另建一個 Vercel Node staging project，接全新合成資料專用 Supabase 測試專案；不改目前 App deployment，不把本機 p 暴露到網路。使用 Node pg 連線／pool，平台與資料庫區域由本人選定。這是一條待核准的方案，沒有建立專案。

費用只提供預算假設，並非已查核報價：若當時方案允許免費測試且未超額，預估每月 US$0；若需付費 hosting／DB，先暫抓合計 US$50–100／月供本人設定上限，實際費率、方案資格、流量、儲存、備份與稅需在購買前核價。本人未同意費用前不選付費方案；這輪沒有支出。

本人需逐項核准：建立獨立 hosting／Supabase 測試專案及預算上限；選資料區域、測試 host 和 TLS／網路 allowlist；將這輪獨立 migration 僅安裝到測試庫；新建最小 broker LOGIN role；保管測試專案 JWT secret 與 broker credential；登錄唯一可信 client；實接 App consent／revoke 與外部逐使用者 credential store；確認供應商 OAuth 參數／callback；最後明確核准開啟該 staging 的 AI_CONNECT_READ_ENABLED。此清單沒有授權部署、日常 C 升級、正式庫 migration 或外部模型呼叫。

## 停用與清理

先將 staging 的 AI_CONNECT_READ_ENABLED 設為未啟用並重啟服務；以 App session 撤銷每條測試 grant，停外部 credential adapter 並刪除其保存的 token。關閉所有 handler／DB pool，撤銷並刪除本輪另建 LOGIN role。核對 owner／ACL 與依賴後，執行這輪精確 rollback，不使用 CASCADE，不改 App 原 policy／privileges。移除 staging-only 設定與憑證；若秘密有外洩，依測試專案標準流程輪替。最後僅在本人授權下刪除此輪專用測試資源，保留去識別驗收證據，不保存 token／session／DB URL。
