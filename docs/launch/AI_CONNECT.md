# AI 連線

後端在原 Next App；不另建服務。不修改 Sites plugin。所有旗標預設關閉。

## 設定

Vercel 僅在本人核准部署後設定；下表都不加 `NEXT_PUBLIC_`（最後一列除外）。秘密只放伺服器設定。

| 名稱 | 值／用途 |
| --- | --- |
| `AI_CONNECT_ENABLED` | `true` 才開 OAuth、HTTP、MCP |
| `AI_CONNECT_ORIGIN` | 原 App 的單一 HTTPS origin；不要路徑 |
| `AI_CONNECT_ALLOWED_REDIRECT_URIS` | 經本人核對的平台 callback 完整 URL，以逗號分隔；逐字比對，不接受萬用字元 |
| `AI_CONNECT_BROKER_DATABASE_URL` | 專用 LOGIN，只繼承 `ai_connect_broker`；遠端 URL 必須 `sslmode=verify-full`。用可驗證憑證的直連或 session pooler，不用 postgres／service_role |
| `AI_CONNECT_BROKER_DATABASE_CA` | 遠端 broker DB 必填的簽發 CA PEM 文字，支援字面 `\n` 換行；僅限 server，保留憑證鏈與主機名稱驗證 |
| `AI_CONNECT_SUPABASE_URL` | 原 Supabase HTTPS origin |
| `AI_CONNECT_SUPABASE_ANON_KEY` | 原專案 anon JWT 或 publishable key；不是 service_role／secret key |
| `AI_CONNECT_SUPABASE_JWT_SECRET` | 專案仍接受的 legacy HS256 JWT signing secret；不是 anon key，也不是 service_role key |
| `AI_CONNECT_WRITES_ENABLED` | `true` 才讓工具建立提案及 App 確認；關閉不影響基本讀取 |
| `AI_IMPORT_ENABLED` | `true` 才讓 App AI 匯入走真 DB adapter |
| `NEXT_PUBLIC_FEATURE_AI_IMPORT` | `1` 顯示 App 匯入；正式環境若缺上列 server flag，直接拒絕，不用 mock |

既有 `NEXT_PUBLIC_SUPABASE_URL`／`NEXT_PUBLIC_SUPABASE_ANON_KEY` 繼續供 App Google session 使用。舊 `AI_CONNECT_READ_ENABLED` 不再開正式入口。

舊旅程：凍結資格＋仍在原組＋active＋非 private＋legacy edit 開啟時，可讀候選／Day 1 正式活動，確認新增原 App 候選分類與撤銷本人批次。新版草案明確回 LEGACY_DRAFT_UNAVAILABLE；投票／新版私人訂位不開。非凍結名單的後補 participant 仍無舊旅程 AI 寫入權。候選以外的 raw import 寫入由 restrictive RLS 拒絕。

SQL：在產品 migration 完成後依序裝 `supabase/production/ai/01_ai_connect.sql`、`02_ai_confirmations.sql`、`03_ai_drafts.sql`。不用 reviewed A／query B 或本機 fixture。三份裝完再開旗標；App 匯入另須本人在維護操作中將 `app_import.state.enabled` 設為 true。不要把 `ai_connect` 加到 Data API exposed schemas；public RPC 已提供需要的介面。保持 authenticated 的 8 秒 timeout。專用 broker LOGIN 用 INHERIT、NOSUPERUSER、NOBYPASSRLS、NOCREATEDB、NOCREATEROLE，只授予 `ai_connect_broker`；不要授予 App 表權限。

60 秒使用者 JWT 由 server 簽發，資料仍以該使用者的 authenticated RLS 讀取。JWT secret 可簽發任何使用者，須視為高權限秘密。若已用非對稱 signing keys，先核對專案是否仍接受 legacy HS256；有接受才可設定本實作需要的 legacy secret。JWKS 公鑰不能拿來簽名，也不能拿 API key 代替。若 legacy 已撤銷，這個 issuer **不支援該設定**，AI 維持關閉；不能因此回復弱驗證或用 service_role 讀資料。需另實作並審查受 Supabase 信任的 issuer，不能宣稱已相容。[Supabase signing keys](https://supabase.com/docs/guides/auth/signing-keys)、[JWT](https://supabase.com/docs/guides/auth/jwts)。

Supabase 保留原 Google provider 與原 Google→Supabase callback；Auth Redirect URLs 另外允許原 App `/oauth/authorize`（保留查詢參數；依 Supabase 後台的精確／路徑規則設定）。先驗證登入會回同一授權頁，沒有遺失 state、PKCE。Vercel 不記錄 Authorization、token／code 或 request body；同意／確認頁有禁止嵌入與 no-referrer header。

## Claude 與 ChatGPT

Claude 新增 custom connector：URL 填 `https://APP_HOST_PLACEHOLDER/api/mcp`，OAuth 選 **Automatic registration / DCR**，public client 的 token auth method 是 `none`，不用 client secret。本實作未支援 CIMD，不選 published identity 模式。本人先從[Claude 當前說明](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)及實際設定頁核對 callback，再放進 allowlist；文件目前列 `https://claude.ai/api/mcp/auth_callback`，這只是待核對值，程式沒有預先信任它。

ChatGPT web 如有 custom MCP 權限，可在 Plugins → ＋ → Add custom MCP server 填相同 `/api/mcp`，選 OAuth；舊介面為 Settings／Workspace settings → Apps → Create。本 server 支援 DCR／PKCE S256／public client `none`，未支援 CIMD，平台是否接受須實接。authorization URL=`/oauth/authorize`，token URL=`/oauth/token`，registration URL=`/oauth/register`，revoke URL=`/oauth/revoke`；metadata 位於 `/.well-known/oauth-authorization-server` 及 `/.well-known/oauth-protected-resource`。resource 必須是完整 App `/api/mcp`，authorize/token 都要帶。依[OpenAI 當前說明](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)核對帳號／workspace 權限，從實際設定頁複製完整 callback 加入 allowlist；不要填範本。本 server 支援 response `iss`，會發 refresh token，但 ChatGPT 的 discovery／refresh 行為仍待實接。這是另建 custom MCP 連線，不會改既有 Sites plugin。

**既有 Sites plugin 尚有平台阻擋**：目前 Sites 接口用 connector ID／action 與逐訪客平台連線，不提供任意 App base URL／OAuth 欄位讓本工作設定。它自身的 Sign in with ChatGPT／`OAI-Sites-Authorization` 不能當作 App grant。未改 plugin，不能宣稱它已能操作原 App。若既有 adapter 本來支援外部 OAuth 與逐使用者 server credential store，應由管理者設定 base URL=`https://APP_HOST_PLACEHOLDER`、POST path=`/api/ai/v1/operations`，使用上述 OAuth 欄位；否則需要平台原本就有的轉接設定能力。共用萬用 Bearer、前端 token 或 JSON email/userId 都不能補這個差異。ChatGPT custom MCP 驗收不等於 Sites plugin 驗收。

HTTP 保留 `{operation,input}` → `{ok,data/error}` 與 `x-request-id`。五個既有唯讀操作不改欄位；另開 `list_activity`（只列自己的可撤銷匯入）、`add_candidates`／`create_plan_draft`／`undo_action` 提案。寫入 input 使用現有 `scope:{tripId,requestId,expectedVersion?}`；沒提供版本時 server 讀取新快照，再綁定確認。草案 placements 使用已授權 `candidateId,day,start,end`，`active:false`。每次確認仍驗版本與 undo 保護。輸入 `confirmed:true` 直接拒絕。

## 使用與停用

本人 Google 登入 → 核對連線名稱與 callback → 勾旅程、操作 → 同意。token 五分鐘；refresh 每次輪替，重用舊碼或舊 refresh 會撤銷整條連線。grant 最長 30 天。每次操作重查 grant、有效成員、旅程可見性和 caller RLS。

寫入只回 pending 與 App 確認連結；本人在連結核對候選、四站時間／撤銷範圍，再按「確認並執行」。在 `/settings/connections` 撤銷，兩種 transport 都拒絕；另一連線不受影響。換帳號須重新授權。

先關三個 AI server flags 與公開匯入旗標，保留 DB 及 ledger；一般故障不必拆 schema。真要 rollback：先備份 `ai_connect`、`ai_ops_p4b2`、`ai_ops_p4b3`、`app_import` 和 App 資料，再依 `03`→`02`→`01` 的 `.rollback.sql`；會失去連線／待確認資料，已寫入的候選、草案與匯入 ledger 保留。broker LOGIN 由本人另撤銷 membership；01 rollback 保留基礎 broker role 以免碰 LOGIN。

## 協調者命令（只限全新 disposable p）

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
DB_TEST_LAUNCH_AI=1 node scripts/local/test-db-real.mjs production-upgrade production-restore
node scripts/local/test-db-real.mjs ai-production
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
node --experimental-strip-types scripts/ai-connect/launch-demo.mjs --layer p
node scripts/local/perf-layer.mjs --layer p teardown
```

中途失敗仍執行 teardown；不要對已使用的 p 重跑 demo。demo 自行 seed 合成資料及三份正式 AI SQL，使用真 local Auth、真 caller RLS、官方 SDK，HTTP 驗 authorize preview→consent→token→韓國行→四站雨天草案→App confirm→讀草案→撤銷。它是 loopback route harness，未渲染 Next 瀏覽器頁；Google 返回頁、正式 HTTPS、供應商、PG17 競爭鎖與 production build 仍待整合驗收。本次整合者沒有執行上述 coordinator 命令；先前版本通過紀錄見 logs，最終 SHA 仍須重跑。單一上線順序與 ChatGPT 當前入口以 `LAUNCH_CHECKLIST.md` 為準。
