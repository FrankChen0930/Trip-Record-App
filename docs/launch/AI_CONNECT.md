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

須有 Docker daemon、Node 24、專案相依套件及 local stack 使用的 Supabase PostgreSQL 17 image。先啟動一次全新的 p，local CLI 會使用既有固定版本設定取得所需 images。保留目前 3000 與其他 layer；只使用 3200、55620–55629，DB suite 另使用 55661–55663。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-create
docker info
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
```

接著執行測試；`ai-create` 精確選取 `tests/db/ai-create*.test.mjs`。runner 自建並移除 memory-backed Docker PostgreSQL 17，沒有使用正式 DB 或讀取 dotenv。`ai-create` 若有 skip 或缺少雙 backend 證據標記，runner 會回傳失敗；不能將 PGlite 序列化當成競爭驗證。

```bash
node scripts/local/test-db-real.mjs ai-create
node scripts/local/test-db-real.mjs ai-production ai-ops-draft
node --experimental-strip-types scripts/ai-connect/create-demo.mjs --layer p
```

無論成功或失敗，都執行：

```bash
node scripts/local/perf-layer.mjs --layer p teardown
```

只能對全新 disposable p 跑一次 demo；若中途失敗，teardown 後重建，不能對既有 p、B/C 或正式環境重跑。create demo 自行套用 01–05、seed 合成資料與真 local Auth users；實際部署的 handlers 在 loopback HTTP 下驗證 DCR → authorize preview → 本人 consent → PKCE/token → create_trip（Day 1 台北出發、Day 5 返回、兩班機、一間暫定四晚住宿）→ 本人 App confirm API 選群組 → 自動納入 client 查得到、指定旅程 client 查不到 → 兩天的時間與 IANA 時區 → travelers 沒有新增成員 → 同內容重送有同一提案／收據、不同內容拒絕 → refresh 不擴權 → 單 client 撤銷不影響另一 client → 零旅程第二帳號可同意 create_trip，list_trips=[]。另驗證部分授權、跨帳號拒絕、改選群組與同時確認只建立一次、獨立 add_flight／add_lodging／add_expense（本人在 App 選付款人和自訂分帳），以及撤權後 pending 提案拒絕。demo 在安裝 01–05 前明確停用 AI Import 並斷言，且結尾再次確認 disabled。失敗輸出包含步驟標籤和去敏錯誤訊息，移除 PostgreSQL URL、token、code 與 URL 參數；不輸出 stack。真 PostgreSQL runner 一次僅啟動一個 disposable server。

2026-12-29 已執行這份本機 Docker 驗收與真 PostgreSQL 測試，詳見 [完整結果](AI_CREATE_DEMO_RESULT.md)。這不代表已驗證 Google 登入返回、Next 瀏覽器渲染、正式 HTTPS 或兩個真實平台連線。舊 `launch-demo.mjs` 是既有 import-backed 草案的歷史測試，Stage 2 請使用 `create-demo.mjs`。單一上線順序以 `LAUNCH_CHECKLIST.md` 為準。

## Stage 1：建立旅程與票夾提案

在本人裝置完成的流程：重新開啟原平台的授權設定 → 明確選擇「僅指定旅程」或包含未來旅程的兩種範圍 → 勾選中文標示的提案操作 → 在 App 開啟確認連結、核對日期與時區、選擇自己的群組 → 按一次「確認並執行」。重新整理確認頁會顯示收據和旅程連結。取消授權頁會保留舊連線；同一使用者與 client 同意成功才取代舊 grant，另一平台不受影響。

Stage 1 新增 `create_trip`、`add_flight`、`add_lodging`；Stage 2 另由 05 migration 提供 `add_expense`。discovery 的 `trip_record_proposals_supported` 受 `AI_CONNECT_WRITES_ENABLED` 控制；MCP 同時按授權和旗標過濾。五個讀取 scope 保留。refresh 不接受擴權，回傳實際已同意的 scopes。

部署前須由維護者使用原 migration owner，在 01–03 後套用 `supabase/production/ai/04_ai_create.sql`，再核對 manifest hash。04 新增 `ai_create` schema、低權限 `ai_create_writer`、提案與 baseline 表，以及授權模式欄位。`expected-columns.json` 是舊 production public baseline；04 未新增 public 欄位，因此不改該檔。沒有切換 AI Import 或任何旗標。

確認 RPC 鎖定 grant/client/proposal，核對本人、期限、scopes、hash、版本，再在同一交易建立旅程和票夾資料。Trip INSERT 讓原本 `app_phase1.trip_guard()` 同樣檢查低權限 writer，沿用 App 的 active membership + `app_member_group_ids()` 建立資格，並由 organizer trigger 建立本人參與關係。航班與住宿呼叫既有 `app_save_travel_booking`，保留固定行程 refs 與本人票夾；tentative/confirmed 對應既有 draft/reserved。付款與票號不由提案提供。住宿 schema 只有日期，既有 timestamp 欄位以當地午夜保存日期邊界，不代表實際入住退房時間。travelers、note 只保存在提案，不邀請、不入帳。

既有 grant 預設 `trips`；新模式 `created` / `accessible` 每個請求重新計算，另套用排除清單及逐旅程欄位權限。零旅程帳號可以授權並查回空清單。管理頁可調整指定清單、排除清單或撤銷；擴大操作範圍須重新同意。

回退先關 AI writes 並備份 `ai_create`、`ai_connect` 和業務資料，以相同 migration owner 執行 `04_ai_create.rollback.sql`，再依需要回退 03→02→01。04 回退會刪除不相容的 Stage 1 grants/tokens/待確認提案並撤銷未來模式，保留已建立旅程、航班、住宿與票夾；收據須由回退前備份留存。可重複回退與重新安裝。

本機 PGlite 的同時送出測試會經同一引擎序列化；它不能取代部署前 PostgreSQL 多 backend 鎖競爭、Google 登入返回頁及兩個真實 OAuth 平台的端到端驗收。未部署、未聲稱正式連通。

## Stage 2：費用、Sites 合約與能力檢查

01–04 完全不變；另套用 `supabase/production/ai/05_ai_expense.sql`。05 升級 `ai_create_proposal`（新增 App-only `p_expense_confirmation`），沿用 grant/client/proposal 鎖與 hash/version/idempotency，及原本 App `trip_expenses` 的 writable lifecycle + 自己的 created_by 規則。一次確認以同一交易建立一筆 expense 與 receipt；重送不再入帳。付款人與分帳對象只由本人在 App 選擇，初始皆空白；本人逐一填寫自訂分攤，必須精確合計總金額。沿用現有姓名欄位模型，所選姓名須唯一對應旅程參與者，重名須先在 App 處理。

支出日期必須落在旅程起訖日內（含首尾），prepare 與 confirm 都檢查；旅程沒有完整起訖日會拒絕。既有支出只有建立時間，05 新增 nullable `trip_expenses.expense_date` 保存提案的日曆日期，`created_at` 仍保留實際寫入時間，舊資料不回填。沿用五個已支援幣別：KRW／JPY 不得有小數；TWD／USD／EUR 最多兩位，正數且 minor units 不超過 JS safe integer，不猜匯率、不自動換匯；其他三碼幣別仍因模型尚未支援而拒絕。

Sites 和 MCP 的候選／草案輸入與附錄一致：`scope` 只有 tripId、requestId，server 讀取並綁定 snapshot；陣列上限 50，不接受外部 expectedVersion。重送先查原提案，保留原確認連結與 snapshot，已完成則回安全收據。原有確認、inactive draft、legacy refusals、receipt 與 undo 保護照舊。

Discovery 與 MCP 從 `ai_connect_proposals_supported()` 讀目前可用能力。writes 關閉不宣告寫入；缺少 05／DB 設定則 fail closed。四項新提案不依賴 AI Import。原有 add_candidates／create_plan_draft 使用既有 import-backed RPC；只有其獨立開關本來已啟用時才加入 supported 陣列，屆時共六項。05、Stage 2 demo 與本次交付都不會啟用 AI Import；Import disabled 的環境只宣告前四項，候選／草案繼續拒絕。五個唯讀 scopes 保留，MCP 還會依本人已授權 scopes 過濾。

回退先關 AI writes 並備份提案、收據與業務資料，再以相同 migration owner 執行 `05_ai_expense.rollback.sql`，需要時才接 04→03→02→01。05 回退撤銷含 expense 的 grant、移除其 pending／收據資料並還原 Stage 1 RPC；已入帳 expense 與 expense_date 保留，舊資料不受影響，可重複 rollback 與 reapply。新 public 欄位屬 05 的獨立 migration，不改舊 production baseline manifest。
