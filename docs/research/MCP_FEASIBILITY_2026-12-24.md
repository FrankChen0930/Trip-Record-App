# Trip Record App：Remote MCP 整合可行性研究

**研究日期：2026-12-24**

**結論：可以把 Remote MCP endpoint 放進現有 Next.js app，沿用 Vercel 與 Supabase；一般旅程查詢、JSON 匯入不需要 Redis、常駐主機或額外 LLM API。主要工程量在服務端授權與可靠的匯入服務。**

目前不宜直接將瀏覽器 CRUD 包成公開 MCP tools。專案尚缺服務端業務層，且依最新本機紀錄，RLS 仍關閉。另有兩項必須先確認：

- 使用者的 ChatGPT 帳號是否能新增自訂 Remote MCP server，並使用寫入 tools。
- Supabase hosted OAuth Server 是否已滿足 MCP 的 resource／audience binding；官方指南與尚未合併的修補存在落差。

建議先建立 **UI 與 MCP 共用的 JSON Import Service**，以 UI 人工審核匯入提供立即價值，再接 MCP。

## 研究範圍與證據

已唯讀閱讀 `AGENTS.md`、`STATUS.md`、相關 source、架構與 Auth runbook，以及指定稽核第 9、13 節和 `E_H_api_mcp.md`。未修改檔案、未讀取 `.env*`、未安裝套件、未執行 migration、部署或正式服務測試。

以下標示：

- **已確認**：目前官方文件或本機程式明確支持。
- **建議／推論**：針對本專案的工程判斷。
- **待確認**：需要帳號、實際 hosted project 或整合測試才能成立。

官方網站是持續更新文件；沒有明示發布日期者，以 **2026-12-24 查閱版本**為準，不把搜尋引擎爬取日期當發布日期。

## 1. 在既有 Next.js app 承載 MCP

### 建議套件與版本

最新 MCP 規格為 **2026-07-28**。TypeScript SDK v2 已取代單一 `@modelcontextprotocol/sdk` package；v1 屬維護線，主要對應 2025 規格。[SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/api/%40modelcontextprotocol/server/)、[SDK v1](https://ts.sdk.modelcontextprotocol.io/server)

| 用途 | 本案建議 | 查核結果 |
|---|---|---|
| HTTP adapter | `mcp-handler@^2` | Vercel 現行官方方案 |
| MCP server SDK | `@modelcontextprotocol/server@^2` | SDK v2 server package |
| Runtime validation | `zod@^4.2.0` 或相容更新版 | adapter README 指定 v4 |
| Node runtime | Node.js 22 或後續受 Vercel 支援的 LTS | 官方 Next.js MCP guide 使用 Node 22+ |
| JWT verification | Supabase `getClaims()` 或 `jose` | 依 token issuer 選擇 |

查閱時，兩個官方 repo 的 `main/package.json` 都標示 **2.6.0**；這證明原始碼版本，**不等於已獨立確認 npm `latest` dist-tag**。實作時應確認 registry、鎖定 patch version 與 lockfile。[mcp-handler package](https://raw.githubusercontent.com/vercel-labs/mcp-handler/main/package.json)、[SDK server package](https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/main/packages/server/package.json)

`@vercel/mcp-adapter` 已更名為 `mcp-handler`；新整合不應從舊名稱開始。[Vercel 官方說明](https://vercel.com/blog/building-efficient-mcp-servers)

### Route 配置

**推薦 `app/api/mcp/route.ts`，公開 URL 為 `/api/mcp`。** 現行 v2 不需要 `[transport]` 或另外的 `/sse` route。若保留 `app/api/mcp/[transport]/route.ts`，實際 URL 會多一段，且必須限制接受的 path；對本案沒有明顯好處。

Vercel 已明確支持把 MCP Route Handler 加入既有 Next.js app；Next.js Route Handlers 使用 Web `Request`／`Response`，可直接承接 adapter。[Vercel Next.js MCP guide](https://vercel.com/docs/mcp/build/nextjs)、[Next.js Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route)

以下只是**不接觸私人資料的 transport 示意**：

```ts
// app/api/mcp/route.ts
import { createMcpHandler } from 'mcp-handler';
import { z } from 'zod';

export const runtime = 'nodejs';
export const maxDuration = 60;

const handler = createMcpHandler((server) => {
  server.registerTool(
    'describe_import_contract',
    {
      description: '取得旅遊 JSON 匯入契約版本。',
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async () => ({
      content: [
        { type: 'text', text: JSON.stringify({ schemaVersion: '1' }) },
      ],
    }),
  );
});

export { handler as GET, handler as POST };
```

正式私人 tools 必須再加 token verification 與 trip authorization。`withMcpAuth` 可作入口 wrapper，設定 `required: true`；它不會自動替專案建立完整 OAuth Server，也不會自動判斷旅程權限。

## 2. Vercel runtime、duration、streaming 與 cold starts

| 項目 | 已確認事實 | 對本案的影響 |
|---|---|---|
| Runtime | Node.js 有完整 API coverage | 建議明示 `runtime = 'nodejs'` |
| Hobby + Fluid duration | 預設與上限均為 **300 秒** | 不應沿用舊的 10／60 秒說法 |
| Hobby memory | **2 GB／1 vCPU** | 小批文字 JSON 足以作為候選 workload |
| Request body | Hobby 一般上限 **4.5 MB** | 應自行設定更小 batch 上限 |
| Response body | 一般 4.5 MB；streamed response 例外 | tools 仍應回傳精簡、可分頁結果 |

這些是平台上限，**不是 ChatGPT 保證等待時間**。本案應讓每次 tool call 在數秒至短時間內完成，而非以五分鐘作正常目標。[Vercel Functions limits](https://vercel.com/docs/functions/limitations)

Vercel 支援 streaming；streaming 不會解除 function duration 限制。[Streaming responses](https://vercel.com/docs/functions/streaming-functions)

Fluid compute 透過 instance reuse、同 instance 並行與 bytecode caching 減少 cold starts，仍不能保證完全沒有 cold start。既有部署是否開啟 Fluid 必須查 Dashboard，不能由新專案預設推定。[Fluid compute](https://vercel.com/docs/fluid-compute)

**本案不需要長連線 SSE 或 MCP session store。** 只有短請求的查詢、preview、commit，適合 serverless。也不能把使用者 token、授權決策或 batch 狀態放在全域 mutable singleton：同 instance 可能服務不同使用者，下一次請求也可能落到另一個 instance。

## 3. Streamable HTTP 與 serverless 的關係

必須區分兩個世代：

| 特性 | 2026-07-28 | 2025-11-25 相容模式 |
|---|---|---|
| 請求模型 | 每次 POST 自帶協定 metadata | 先 `initialize`，再送後續請求 |
| Session | 無核心 transport session | 可選 `Mcp-Session-Id` |
| 回覆 | JSON 或 request-scoped SSE | JSON 或 SSE |
| 獨立通知串流 | `subscriptions/listen` POST | 可使用 GET SSE |
| `Last-Event-ID` replay | 最新 binding 不支援 | 舊版可選支援 |

最新規格要求單一 MCP POST endpoint；client 接受 `application/json` 與 `text/event-stream`。新版另要求 `MCP-Protocol-Version`、`Mcp-Method`，以及適用時的 `Mcp-Name` headers。應交由 SDK／adapter 處理協定差異。[最新 Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)、[2025 transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

`mcp-handler` v2 同時提供新版原生協定與舊 client 的 stateless Streamable HTTP compatibility，適合尚未確認 ChatGPT 實際協定版本的情況。[Vercel 2026-07-30 公告](https://vercel.com/changelog/latest-mcp-spec-now-supported-in-mcp-handler)

安全與部署上還需注意：

- 有 `Origin` 時驗證它；不能用 Origin 取代 OAuth。
- 現有 `checkOrigin()` 在沒有 Origin／Referer 時拒絕，不能原樣視為 Remote MCP guard。
- 私人回應避免共享快取，且不得快取跨使用者授權結果。
- client timeout／斷線後，DB 交易可能已完成；必須靠 idempotency 查明結果，不能假設「沒收到回覆＝沒寫入」。

## 4. Stateless MCP 是否可行？

**可行，而且是本案首選。** SDK v2 預設每個 HTTP request 建立獨立 server，無須 session affinity 或 Redis。[SDK sessions、state、scaling](https://ts.sdk.modelcontextprotocol.io/v2/serving/sessions-state-scaling)

| 功能 | 是否需要持久狀態 |
|---|---|
| 列出／讀取有權旅程 | 不需 MCP session；查既有 DB |
| 純 validation／不落地 preview | 可完全 request-scoped |
| OAuth consent、refresh、revocation | 需要，由 provider 或 Postgres 保存 |
| Pending review batch | 需要，放 Postgres |
| Idempotency、操作紀錄 | 需要，放 Postgres |
| 跨 instance 即時通知 | 通常需 shared event bus／pub-sub |
| 舊版 session 與 SSE replay | 需相應 session／event storage |
| 長工作與重啟恢復 | 需持久 job state／queue |

**Stateless endpoint 不代表整個產品完全無狀態。** 本案可以不用 Redis，但可靠匯入與撤銷仍會使用既有 Postgres。

## 5. Auth：Supabase 與 MCP OAuth 2.1

### 共通要求

既有 Google OAuth 的用途是讓使用者登入 app；它沒有自動授予 ChatGPT 操作旅程的權限。

MCP endpoint 是 **resource server**，OAuth provider 是 **authorization server**。需要：

1. MCP 端提供 Protected Resource Metadata，並在未授權時回傳適當的 `401`／`WWW-Authenticate`。
2. Authorization Server 提供 discovery metadata。
3. Authorization Code + PKCE `S256`。
4. client registration／identification。
5. 把 `resource` 綁定到 token audience，MCP 每次驗證 token 與權限。

最新規格偏好 **CIMD**；DCR 已標為 deprecated，但仍保留相容。DCR **不是唯一必要方式**，也可以預先註冊 client。[MCP Authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)、[Client Registration](https://modelcontextprotocol.org/specification/2026-07-28/basic/authorization/client-registration)

### 選項 A：Supabase Auth OAuth 2.1 Server

**已存在。** 官方支持 authorization code、PKCE、refresh tokens、可選 DCR，以及由 app 製作 consent UI。MCP authentication 不另外收費，沿用 MAU 計算。[Supabase OAuth Server](https://supabase.com/docs/guides/auth/oauth-server)、[MCP authentication](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)

但有兩項關鍵限制：

- **沒有 custom scopes。** 現行 `openid/email/profile/phone` 控制身分資料；不能直接當成 `trips:read`、`imports:commit`。官方說明 OAuth access token 原則上具有一般使用者 token 的資料能力，另附 `client_id`，需額外資料授權。[OAuth flows，更新 2026-11-18](https://supabase.com/docs/guides/auth/oauth-server/oauth-flows)
- **Resource audience binding 尚不能直接認定完成。** 官方 repo 的 issue #2610 與 PR #2894 查閱時仍開啟；PR 要修正已接受 `resource` 卻仍簽發 `aud: "authenticated"` 的行為。這是官方 repo 上的問題與提案，不能當成已部署功能。[Issue #2610](https://github.com/supabase/auth/issues/2610)、[PR #2894，2026-10-30](https://github.com/supabase/auth/pull/2894)

**判定：優先做互通性驗證，但目前不承諾可直接用於嚴格 MCP audience 檢查。** 若 hosted project 尚未修正，應換成熟 provider／broker；不應放寬 audience 驗證來通過測試。

### 選項 B：App 自建 OAuth proxy／authorization server

可保留 Supabase＋Google 登入，讓 app 在驗證登入與 consent 後，簽發專供 MCP 使用的 token。

這需要自行負責 client metadata、authorization codes、PKCE、redirect URI、resource binding、refresh rotation、撤銷與 discovery。這些狀態可放 Postgres，不必 Redis。

**技術可行，但本案維護負擔最高，不建議作第一選擇。** 單純把 Supabase 或 Google token 轉送出去，並不是完整 MCP OAuth proxy。

### 選項 C：第三方 OAuth provider／broker

| 方案 | 本案適用性 | 官方公開成本基準 |
|---|---|---|
| **WorkOS Standalone Connect** | 可保留現有登入；app 驗證後交回 WorkOS 完成 OAuth。支持 MCP CIMD、resource indicators | AuthKit 前 100 萬 active users 免費；Standalone／Connect 正式使用權益仍需確認 |
| **Auth0** | 有 MCP、CIMD／DCR 與 API 授權文件；既有 Supabase 使用者需明確 linking／federation | Free 25,000 MAU；B2C Essentials 月繳起價 US$35 |
| **Stytch Connected Apps** | 明確支持 MCP，可接既有 auth stack，管理 token 與撤銷 | 前 10,000 MAU 免費，Connected Apps 無獨立費目 |
| **Clerk OAuth applications** | 支持 CIMD、DCR、PKCE；仍需驗證現有身分映射與 resource contract | Hobby 50,000 MRU 免費；MRU 與 MAU 不同，OAuth 特定權益需確認 |

來源：[WorkOS Standalone](https://workos.com/docs/authkit/connect/standalone)、[WorkOS MCP](https://workos.com/docs/authkit/mcp)、[WorkOS pricing](https://workos.com/pricing)、[Auth0 MCP](https://auth0.com/blog/registering-mcp-clients-with-cimd-in-auth0/)、[Auth0 pricing](https://auth0.com/pricing)、[Stytch Connected Apps](https://stytch.com/connected-apps)、[Clerk OAuth](https://clerk.com/docs/guides/configure/auth-strategies/oauth/how-clerk-implements-oauth)、[Clerk pricing](https://clerk.com/pricing)

**建議／推論：** 若 Supabase 原生方案卡住，WorkOS Standalone Connect 與 Stytch 最值得先驗證，因為可以保留 Supabase 使用者登入。第三方 provider 解決 OAuth 流程，**不會自動解決旅程權限**。

Supabase 的 **Third-party Auth** 是讓 Data API 接受另一 issuer 的 token；與「讓 Supabase 成為 OAuth provider」方向不同，也不會自動完成既有 `auth.users` 身分對應。[Supabase Third-party Auth](https://supabase.com/docs/guides/auth/third-party/overview)

### 選項 D：每人 PAT／static bearer token

可以替一般 API client 建立 PAT：保存 token hash、使用者、trip grants、到期與撤銷狀態。

**但不適合作為 ChatGPT 自訂 Remote MCP 的主要方案。** OpenAI 明列無法提供自訂 API key，亦不支持 M2M client-credentials／service-account grants。介面所稱 static OAuth credentials 是 `client_id/client_secret`，不是貼上一個 PAT。[OpenAI authentication](https://developers.openai.com/plugins/build/auth)

### 撤銷與限定旅程

建議每份 grant 保存：

`user_id、client_id／connection identity、allowed_trip_ids、allowed_operations、expires_at、revoked_at`

每次操作的有效權限應取交集：

> 目前使用者可存取旅程 ∩ 此連線獲准旅程 ∩ 此次 tool 所需操作權限。

更新／刪除還必須確認 row 實際屬於已授權 trip。現有 `Auth user → trip_members → group_members → trips.group_id` 可作判定起點；無群組旅程、admin 與外部工具的權限需要另行明定。

Supabase 已有 `revokeGrant()`，會撤銷 consent、刪除該 OAuth client sessions 並使 refresh tokens 失效。[revokeGrant](https://supabase.com/docs/reference/javascript/oauth-server-revokegrant)

本地驗 JWT 簽章不會自動得知 grant 剛被撤銷，因此要立即停止存取，仍應每次查有效 grant，並使用短效 access token。Supabase `getClaims()` 可驗證 JWT；非對稱金鑰可走 JWKS，對稱金鑰則向 Auth server 驗證。[getClaims](https://supabase.com/docs/reference/javascript/auth-getclaims)

## 6. ChatGPT 自訂 MCP：方案、認證、寫入與限制

### 帳號與 developer mode

**2026-12 最新官方文件已改成 Plugins 流程，不需先開 Developer Mode。** 舊的 Apps／Developer Mode 路徑可能仍在部分介面保留。

官方目前明確確認：

| 方案 | 自訂 MCP 建立權限 |
|---|---|
| Business | Admin／Owner 建立與發布 |
| Enterprise／Edu | Admin／Owner；可透過 RBAC 授權成員建立，發布仍由管理者處理 |
| Plus／Pro | 本次最新官方自訂 MCP 文章未明確保證，須以帳號實際入口／官方確認為準 |
| Free／Go | 未找到本案所需能力的明確保證 |

不能以「可安裝公開 plugin」推論「可新增自己的 MCP URL」，也不應根據舊教學承諾 Plus／Pro 可用。[OpenAI Help：Connecting custom MCP servers，查閱時顯示更新於 7 天前](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

### Transport 與認證

官方列出 SSE、streaming HTTP；本案選 Streamable HTTP。認證模式為 OAuth、No authentication、OAuth or no authentication。OAuth 可用預先註冊 credentials、CIMD 或 DCR。[Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server)

私人旅程應使用 OAuth。No authentication 僅適合公開 schema 等內容；不能用隱藏 URL 取代身分驗證。PKCE metadata 必須廣告 `S256`，callback URI 應直接複製連線管理頁所顯示的完整值。

### 寫入與 annotations

一般 ChatGPT 對話支持 write tools；Deep research 的自訂 app 使用限 read／fetch。寫入預設有確認機制，但實際提示受 app permissions、情境與已記住的授權影響，不能視為每次必定人工確認。[Custom MCP guide](https://developers.openai.com/api/docs/guides/custom-mcp-server)、[Help Center](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

建議明確設定：

| Tool | `readOnlyHint` | `destructiveHint` | `openWorldHint` |
|---|---:|---:|---:|
| `list_trips`／`get_trip` | true | false | false |
| 不落地 `preview_import` | true | false | false |
| `stage_import` | false | false | false |
| 只新增 `commit_import` | false | false | false |
| 覆寫／刪除 tool | false | true | false |

寫 staging table 也算寫入。`idempotentHint: true` 必須有服務端去重保證；annotations 只協助 host 呈現，不能代替授權。[Tool guidelines](https://developers.openai.com/plugins/plugin-guidelines)、[Reference](https://developers.openai.com/plugins/reference)

本案沒有互動式 ChatGPT widget 需求，因此不必先建立 MCP Apps UI。一般 custom tools 也不強制具有 `search`／`fetch`；Company Knowledge 才有其搜尋契約需求。

**未確認的限制：** 本次沒有找到可通用於所有方案的最新 tool 數上限、單次結果／參數 token 上限或保證 timeout；應用精簡 tools、分頁、小 batch，並以目標帳號實測。

## 7. 本專案直接整合的準備度

本機 source 與指定稽核一致：

- `features/*/api.ts` 主要綁定 browser Supabase client；部分 payload 是寬鬆 `Record`／`Partial`。
- `createServerSupabase()` 是無使用者 session 的 anon client。
- 現有 7 支 Route 是 Places／R2 輔助代理，Origin 檢查沒有形成使用者／旅程授權。
- 有 CSV／Excel 行程匯入，沒有通用 JSON import、RPC transaction、idempotency 或批次結果契約。
- RLS 關閉依據是最新本機紀錄，未遠端驗證。

證據：[既有稽核第 9 節](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_PROJECT_AUDIT.md:545)、[第 13 節](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_PROJECT_AUDIT.md:753)、[server client](/home/frank/projects/travel-record-project/my-trip-app/lib/supabase/server.ts:1)、[Origin guard](/home/frank/projects/travel-record-project/my-trip-app/lib/apiGuard.ts:1)。

**結論：同專案承載可行，共用業務層需要新增。** 可以重用型別、純日期 helper、欄位 mapping 與 server helpers；不應直接從 MCP import browser API singleton。

還需注意：即使 MCP endpoint 有 trip scope，只要瀏覽器可用公開 anon key 繞過它存取未受保護資料，就無法宣稱產品整體已做到旅程隔離。外部開放前需完成 RLS／資料庫權限，或封閉其他繞過服務層的存取路徑。這是後續工程前提；本次不變更 rollout。

## 8. 共用 JSON Import Service：可行性架構

建議結構如下，屬可行性方向，並非最終 schema：

```mermaid
flowchart TD
    UI[App JSON 匯入 UI] --> HTTP[Import Route Handler]
    GPT[ChatGPT] --> MCP[MCP Route Handler]
    HTTP --> AUTH[身分與旅程授權]
    MCP --> AUTH
    AUTH --> SERVICE[共用 JSON Import Service]
    SERVICE --> VALIDATE[Zod 驗證與正規化]
    SERVICE --> PREVIEW[預覽與重複比對]
    SERVICE --> STAGE[Postgres pending review]
    STAGE --> COMMIT[授權重驗與 transaction RPC]
    COMMIT --> DATA[旅程資料與批次結果]
```

可沿用專案結構：

- `features/import/schema.ts`：UI／server 共用純 schema。
- `features/import/server/service.ts`：server-only 驗證、授權、去重與匯入流程。
- `features/import/api.ts`、hooks：UI 呼叫。
- `app/api/import/...` 與 `app/api/mcp/route.ts`：薄入口，共用 service。

### 建議契約與流程

| 項目 | 可行性建議 |
|---|---|
| 輸入契約 | `schemaVersion`、`tripId`、`source`、`items[]`；以 item type 區分景點、住宿、每日行程、筆記 |
| Validation | 欄位白名單、字數／筆數、座標、URL、日期／Day 0、timezone、幣別；server 一律重驗 |
| Preview | 回傳新增、疑似重複、無效、衝突與 warnings；不要靜默修正未知交通種類 |
| Staging | `import_batches`／`import_items` 保存 normalized payload、來源、建立者、grant 與審核狀態 |
| Commit | 用 `batchId + expectedVersion` 指向已預覽內容；重驗目前權限與資料衝突 |
| 結果 | 每筆保存 `sourceItemId`、狀態、record ID、錯誤碼與警告 |

**Idempotency：** 為 `(user／grant, trip, operation, idempotencyKey)` 設唯一約束並保存 payload hash；相同 key＋相同 payload 回既有結果，不同 payload 回 conflict。鎖定 batch，避免兩個並行 commit 重複寫入。

**Dedupe：** 優先使用來源 external ID／place ID；名稱＋地址只當候選比對。韓中別名、同名分店、同景點不同日期不能一律合併。寫入時仍須 DB 約束或 transaction 保護，不能只靠 preview。

**Transaction：** Supabase 支持 Postgres functions／RPC。可將跨表新增、batch 狀態與結果一起提交；多次獨立 `supabase-js` HTTP calls 不會自動組成同一 transaction。[Database functions](https://supabase.com/docs/guides/database/functions)

第一版建議明確選擇「通過驗證的 batch 原子提交」；若要允許部分成功，必須另外定義逐筆 transaction／savepoint 與 retry 語意。RPC 也需限制 execute grants，避免匿名呼叫繞過 service。

**建議先讓 MCP 只建立 pending review，再由 UI 核准 commit。** 這能沿用同一服務，並讓 ChatGPT 的確認與產品內資料審核各自有明確作用。新增 staging table、constraints、RPC 都屬後續 migration，本次未執行。

## 9. 額外服務與執行成本

以下為美元公開基準，不含稅、既有用量與 ChatGPT 訂閱費。

| 項目 | 本案預期 |
|---|---|
| MCP endpoint | 沿用 Vercel，無獨立 MCP hosting 費 |
| Vercel Hobby | 月含 4 CPU-hours、360 GB-hours memory、100 萬 function invocations；與既有 app 共用 |
| Supabase Free | 50,000 MAU、500 MB DB、5 GB egress、1 GB Storage；staging／grants 會占 DB 空間 |
| Supabase OAuth Server | Free 包含；MCP authentication 無獨立費目 |
| Redis | 第一版 US$0，不需要 |
| 常駐主機 | 不需要 |
| LLM API | US$0，前提是 server 不呼叫模型，由 ChatGPT 推理 |
| R2／Google Places | 純文字 JSON import 不必新增呼叫；照片或自動定位另計 |
| 第三方 OAuth | 可能落在免費額度，正式權益與額外功能需確認 |

來源：[Vercel Hobby](https://vercel.com/docs/plans/hobby)、[Functions pricing](https://vercel.com/docs/functions/usage-and-pricing)、[Supabase pricing](https://supabase.com/pricing)。

Vercel Hobby 用量超限可能暫停，並非保證免費無限使用；Hobby 條款限個人或非商業用途。[Vercel Terms](https://vercel.com/legal/terms)

Supabase Free 在一週無活動後可能暫停，也不含自動備份。低頻個人旅行文字匯入**很可能**留在免費額度，但未讀取現有帳單與容量，因此不能保證增量成本為零。若需升級，Supabase Pro 公開起價 US$25／月。[Supabase pricing](https://supabase.com/pricing)

## 10. 使用者必須在 ChatGPT 帳號側確認

開發 OAuth 前，先確認這些條件：

1. **實際方案與 workspace**：個人 Plus／Pro，還是 Business／Enterprise／Edu。
2. **是否看得到新增入口**：ChatGPT web → Plugins → Add custom MCP server；若仍是舊介面，確認 Apps／Developer Mode 的能力。
3. **是否允許自訂 URL 與 write tools**：公開 plugin 安裝能力不足以證明此項。
4. **Workspace 權限**：Business 的 Admin／Owner，或 Enterprise／Edu 的建立權限；Lockdown／管理政策是否阻擋。
5. **OAuth client 模式**：連線介面可用 CIMD、DCR 或手動 client credentials 哪一種。
6. **完整 callback URI**：從該連線管理頁複製，供 provider allowlist 使用。
7. **確認設定**：寫入是否逐次確認、可否記住授權，以及使用者希望在哪一層核准正式匯入。
8. **使用模式**：研究可在 Deep research 完成；寫入須回到支持 write tools 的一般對話流程。

本次沒有檢查使用者帳號、建立 connector 或試寫旅程。

## 11. 推薦路線、替代方案與未確認事項

### 推薦順序

1. **先確認 ChatGPT 帳號資格**，避免完成 endpoint 後才發現無法添加。
2. **先做共用 JSON Import Service＋UI preview／review**。
3. **補齊服務端 trip authorization 與資料庫存取邊界**。
4. **驗證 OAuth**：先測 Supabase resource／audience；不成立時評估 WorkOS Standalone／Stytch。
5. **在同一 Next.js app 加 stateless MCP**：先提供旅程讀取與 staging，再考慮直接 commit。

### 替代方案

| 方案 | 適合情境 | 主要取捨 |
|---|---|---|
| **JSON file → app UI** | 目前主要需求是匯入 ChatGPT 研究結果 | 不依賴 ChatGPT MCP 資格與外部 OAuth；仍需做 import service |
| 現有 CSV／Excel | 近期先建立每日行程 | 已有功能；不涵蓋通用住宿／備選池、可靠去重與 JSON 契約 |
| **獨立小型 MCP deployment** | 希望獨立發布、限制依賴與故障範圍 | 多一個部署；仍需共用服務套件或安全內部 API |
| **Cloudflare Workers** | 願意維護獨立 runtime、使用 Web-standard SDK | 可 stateless，不必 Durable Objects；Node 相依與共用程式需驗證 |

Cloudflare 已提供新版 stateless MCP handler 與 OAuth provider 方向；它不會免除授權與匯入服務工作。[Cloudflare MCP v2](https://blog.cloudflare.com/mcp-v2)

### 尚不能宣稱完成的驗證

- ChatGPT 個人帳號與 workspace 的實際 entitlement。
- ChatGPT 目前採用的 MCP 協定版本及結果大小／timeout。
- Supabase hosted project 的 OAuth resource binding 修補狀態。
- 實際 RLS、table grants、成員綁定唯一性與 provider 設定。
- Vercel Fluid、Node version、Deployment Protection 與可用額度。
- OAuth refresh、撤銷後拒絕、跨旅程拒絕及重試不重複的端到端行為。
- 外部寫入後，現有 TanStack Query／Realtime 是否及時更新畫面。

**整體判定：同專案 Remote MCP 的部署可行性高；目前的安全寫入準備度不足。JSON Import Service 是值得先投入、且不依賴 MCP 成敗的共用基礎。**

## 12. 參考文件與日期

所有連結均於 **2026-12-24** 查閱；未標日期者為持續更新文件。

| 文件 | 日期／版本 |
|---|---|
| [MCP Authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) | 規格 2026-07-28 |
| [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) | 規格 2026-07-28 |
| [舊版 MCP Transports](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) | 規格 2025-11-25 |
| [TypeScript SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/api/%40modelcontextprotocol/server/) | v2 stable |
| [SDK Sessions、State、Scaling](https://ts.sdk.modelcontextprotocol.io/v2/serving/sessions-state-scaling) | v2 |
| [mcp-handler README](https://github.com/vercel-labs/mcp-handler/blob/main/README.md) | v2 現行文件 |
| [Vercel MCP v2 公告](https://vercel.com/changelog/latest-mcp-spec-now-supported-in-mcp-handler) | 2026-07-30 |
| [Vercel Next.js MCP guide](https://vercel.com/docs/mcp/build/nextjs) | 現行指南 |
| [Functions limits](https://vercel.com/docs/functions/limitations)／[Fluid](https://vercel.com/docs/fluid-compute)／[Streaming](https://vercel.com/docs/functions/streaming-functions) | 現行限制 |
| [Vercel duration 更新](https://vercel.com/changelog/higher-defaults-and-limits-for-vercel-functions-running-fluid-compute) | 2025-06-25 發布；2026-12-16 更新 |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby)／[Pricing](https://vercel.com/docs/functions/usage-and-pricing) | 現行額度 |
| [Next.js Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route) | latest 文件；本案版本仍是 16.1.6 |
| [Supabase OAuth Server](https://supabase.com/docs/guides/auth/oauth-server)／[Getting started](https://supabase.com/docs/guides/auth/oauth-server/getting-started) | 現行指南 |
| [Supabase OAuth flows](https://supabase.com/docs/guides/auth/oauth-server/oauth-flows) | 更新 2026-11-18 |
| [Supabase MCP authentication](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication) | 更新 2026-10-23 |
| [Supabase token security](https://supabase.com/docs/guides/auth/oauth-server/token-security) | 更新 2026-12-02 |
| [Supabase audience issue](https://github.com/supabase/auth/issues/2610)／[修補 PR](https://github.com/supabase/auth/pull/2894) | 2026-07-02／2026-10-30；查閱時未關閉／合併 |
| [Supabase Third-party Auth](https://supabase.com/docs/guides/auth/third-party/overview)／[getClaims](https://supabase.com/docs/reference/javascript/auth-getclaims)／[revokeGrant](https://supabase.com/docs/reference/javascript/oauth-server-revokegrant) | 現行文件 |
| [OpenAI 自訂 MCP Help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) | 查閱時顯示更新於 7 天前 |
| [OpenAI Custom MCP guide](https://developers.openai.com/api/docs/guides/custom-mcp-server)／[Authentication](https://developers.openai.com/plugins/build/auth) | 現行 Plugins 流程 |
| [OpenAI Connect／Test](https://developers.openai.com/plugins/deploy/connect-chatgpt)／[Tool guidelines](https://developers.openai.com/plugins/plugin-guidelines) | 原 Apps SDK 路徑已導向 Plugins |
| [WorkOS Standalone](https://workos.com/docs/authkit/connect/standalone)／[MCP](https://workos.com/docs/authkit/mcp)／[Pricing](https://workos.com/pricing) | 現行文件 |
| [Auth0 CIMD](https://auth0.com/blog/registering-mcp-clients-with-cimd-in-auth0/)／[Pricing](https://auth0.com/pricing) | CIMD 文章 2026-11-23 |
| [Stytch Connected Apps](https://stytch.com/connected-apps)／[MCP auth](https://stytch.com/docs/connected-apps/guides/mcp-auth-overview) | 現行文件 |
| [Clerk OAuth](https://clerk.com/docs/guides/configure/auth-strategies/oauth/how-clerk-implements-oauth)／[Pricing](https://clerk.com/pricing) | 現行文件 |
| [Supabase Database Functions](https://supabase.com/docs/guides/database/functions)／[Pricing](https://supabase.com/pricing) | 現行文件 |
| [Cloudflare 新版 MCP](https://blog.cloudflare.com/mcp-v2) | 2026 年新版說明 |