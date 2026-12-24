> 來源：Codex read-only research worker（live web search），2026-12-25。外部產品敘述以文中官方連結與讀取日期為準；標示 UNVERIFIED 者尚未確認。本文件為可行性研究，不構成實作或部署核准。

# Trip Record Remote MCP 可行性研究

**查閱日期：2026-12-25。** 下列官方連結均於此日查閱；「建議」為本次設計提案，**UNVERIFIED** 表示尚無足夠證據確認。

本次全程唯讀，未讀取 `.env*`、未修改檔案、未操作正式服務、未執行 SQL／migration／部署，也未進行真實帳號互通測試。

## 1. 可行性結論

**架構可行；正式接線仍有授權前置條件。** 建議將 Remote MCP 放在現有 Next.js 的 `app/api/mcp/route.ts`，公開 endpoint 為 `https://<app-domain>/api/mcp`，使用 Node.js runtime、stateless Streamable HTTP。Vercel 官方已有此種 Next.js 整合方式，現行 `mcp-handler` v2 不需要 Redis 或獨立 `/sse` route。[Vercel Next.js MCP guide，2026-12-25](https://vercel.com/docs/mcp/build/nextjs)

本案由 ChatGPT 產生結構化資料，Trip Record 只負責驗證、授權、預覽與寫入，因此**本次提案不需要額外 LLM API、個人電腦或自管常駐主機**。

但目前不能把既有 browser CRUD 直接包成公開 tools：

- Repo 的 [import contract](../../lib/domain/import-contract.ts) 與 [authz types](../../lib/authz/types.ts) 都標示為 **DRAFT，尚未與 production schema reconciled**。
- [現有 policy](../../lib/authz/policy.ts) 的 `apply_import` 要求 `confirmedInApp`。
- RLS 尚未完成、Data API 暫停，是本次提供的專案現況；本研究未遠端驗證。
- Owner 的 ChatGPT 是否能建立並使用 write-capable custom MCP：**UNVERIFIED**。
- Supabase hosted OAuth 是否完整符合 MCP resource／audience binding：**UNVERIFIED**，見第 3 節。

本機 `package.json` 宣告 Next.js `16.5.3`，符合本次背景；舊 AGENTS 的 `16.1.6` 不應作為現行版本依據。

## 2. Transport 與 runtime

### 最新規格與舊版相容

官方 `latest` 目前指向 **MCP 2026-07-28**。[MCP latest，2026-12-25](https://modelcontextprotocol.io/specification/latest)

| 項目 | 最新規格與本案選擇 |
|---|---|
| Endpoint | 單一 POST `/api/mcp` |
| Response | JSON，或限定該次 request 的 SSE |
| 舊 HTTP+SSE | 不作為新實作基礎 |
| GET stream | 最新版已移除舊 GET stream endpoint |
| Transport session | 最新版已移除 protocol-level sessions |
| Preview state | 用顯式 `preview_id`，保存於 DB |

Streamable HTTP 並非完全不用 SSE；它允許單次請求回傳 SSE stream，與舊版長駐 HTTP+SSE transport 不同。[MCP Streamable HTTP，2026-12-25](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)

2025 系列協定曾允許 `Mcp-Session-Id`；不要把其 session 設計套到最新版。本案應讓 adapter 處理版本相容；Vercel 官方表示 `mcp-handler` v2 同時支援 2026-07-28 與 2025 clients。[Vercel MCP，2026-12-25](https://vercel.com/docs/mcp)

官方 TypeScript SDK 的 stable v2 使用 `@modelcontextprotocol/server`／`@modelcontextprotocol/client`；舊 `@modelcontextprotocol/sdk` 為 v1 維護線。`@vercel/mcp-adapter` 已更名為 `mcp-handler`。實作前再確認 npm 發布版本、peer dependencies 並鎖定 lockfile。[官方 TypeScript SDK，2026-12-25](https://github.com/modelcontextprotocol/typescript-sdk)、[Vercel 更名說明，2026-12-25](https://vercel.com/blog/building-efficient-mcp-servers)

### Vercel 執行限制

- **Fluid compute 下 Hobby duration 預設與上限均為 300 秒**；本案實際是否啟用 Fluid：**UNVERIFIED**。[Functions limits，2026-12-25](https://vercel.com/docs/functions/limitations)
- Streaming 不會延長 function maximum duration。[Streaming functions，2026-12-25](https://vercel.com/docs/functions/streaming-functions)
- Fluid compute 可讓多次 invocation 共用 instance，並提供 cold-start optimizations；不能據此假設永遠 warm，亦不能把 actor、token 或 preview 放在可變 global state。[Fluid compute，2026-12-25](https://vercel.com/docs/fluid-compute)
- Hobby 僅供個人或非商業用途；私人旅遊紀錄與未來商業化應分別評估。[Vercel Terms §4，2026-12-25](https://vercel.com/legal/terms)

**建議設定：**一般 query 目標 5 秒內、preview／apply 目標 15 秒內、application deadline 30 秒；這些是產品目標，不是平台保證。ChatGPT 端實際 timeout、retry 次數：**UNVERIFIED**。

不要在 invocation 內等待人類確認；preview 回傳後結束請求，確認與 apply 各自發起新請求。

## 3. Authorization 選項比較

### 共通要求

MCP endpoint 是 **resource server**；發 token 的服務是 **authorization server（AS）**。MCP 授權規格要求 OAuth 2.1 相關流程、RFC 9728 Protected Resource Metadata，以及 resource-bound token 驗證。Client registration 可用預先註冊、CIMD 或 DCR；最新版已將 DCR 標為 deprecated，但仍保留相容。[MCP Authorization，2026-12-25](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)、[Client Registration，2026-12-25](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration)

### 選項比較

| 選項 | 評估 | 本案建議 |
|---|---|---|
| **a. Supabase Auth OAuth Server** | 官方功能已存在，能沿用既有使用者；audience binding 仍有待驗證項 | **首選，但設互通驗收門檻** |
| **b. Next.js 內建小型 OAuth AS** | 可沿用 Supabase Google session 與自訂 grants；完整 OAuth 責任由專案承擔 | 備選，不列首版預設 |
| **c. 每 Owner 靜態 bearer token** | ChatGPT custom MCP 不接受自訂 API key | 排除 |
| **d. 第三方 AS／broker** | 可減少 OAuth 自建工作，但新增依賴、帳務及 identity mapping | a 不通過時再決策 |

### a. Supabase Auth 作為 OAuth 2.1 AS

**官方支援確實存在。** 文件提供 authorization code、PKCE、refresh token、可選 DCR，並要求應用程式建立 authorization／consent UI。[Supabase OAuth getting started，2026-12-25](https://supabase.com/docs/guides/auth/oauth-server/getting-started)

需要的工作：

1. 啟用 OAuth Server，設定 authorization path。
2. 在 APP 建立 consent 頁；未登入時走既有 Google login。
3. 顯示 client、旅程、可讀欄位、可新增種類與到期時間。
4. 只允許 Owner 選取／建立已有明確範圍的 `McpGrant`。
5. 建立 ChatGPT OAuth client；首版可採 **pre-registration**，不必開放匿名 DCR。
6. MCP 每次查詢有效 grant，不能只在 consent 時檢查。

Supabase 的 MCP authentication 沒有獨立費用，沿用 distinct-user MAU 計算。[Supabase MCP authentication，2026-12-25](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)

**關鍵限制：scope 與 audience。**

Supabase 文件明確說明 `openid/email/profile/phone` 控制 OIDC 資料，不控制資料表存取；示範 access token 仍為 `aud: "authenticated"`，以 `client_id` 搭配 RLS 限權。[Token security and RLS，2026-12-25](https://supabase.com/docs/guides/auth/oauth-server/token-security)

另一方面，官方 getting-started 文件允許透過 Custom Access Token Hook 設定 `aud` 與 client-specific claims；但這不能單獨證明 hosted OAuth 已完整驗證、保存及綁定 `resource`。官方 repo 的 RFC 8707 支援 [issue #2610](https://github.com/supabase/auth/issues/2610) 與 [PR #2894](https://github.com/supabase/auth/pull/2894) 查閱時仍為 Open。[Token customization，2026-12-25](https://supabase.com/docs/guides/auth/oauth-server/getting-started)

因此：

- `McpScope` 先維持 APP grant 權限；不要假設可直接註冊同名 OAuth custom scopes。
- 首版固定單一 MCP resource，避免泛用多 resource AS 設計。
- 必須驗證 initial token、refresh token 都有預期 audience，且錯誤 resource 會被拒絕。
- 必須驗證變更 audience 後，user-scoped Data API／RLS 仍可正常工作。
- 上述 hosted 行為目前均為 **UNVERIFIED**；不得以接受通用 `authenticated` audience 作為補救。

### b. Next.js 內的小型 OAuth AS

建議僅作備選。可將 authorize、token、revoke、metadata endpoints 放在同一 app，OAuth state 存於 Supabase。

必要設計包括：預先註冊 ChatGPT client、精確 redirect allowlist、PKCE S256、一次性短效 code、issuer／resource binding、refresh rotation、撤銷、consent CSRF 保護與稽核。這些責任來自 OAuth／MCP 授權流程，不能由 `McpGrant` type 或 `withMcpAuth` wrapper 代替。[MCP Authorization，2026-12-25](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)

另有重要落差：自訂 AS 發的 MCP token **不能假定直接被 Supabase Data API 接受**。Supabase 現有 third-party auth 支援 Auth0、WorkOS、Custom OIDC 等整合，但仍需明確設定與 identity mapping。[Supabase third-party auth，2026-12-25](https://supabase.com/docs/guides/auth/third-party/overview)

本案自建 AS 如何取得可用且受限的 DB user JWT：**UNVERIFIED**。不建議為趕進度改用 service role。

### c. 靜態 per-owner bearer token

排除。OpenAI 文件明列 ChatGPT 不能提供 custom API keys，亦不支援 client-credentials／service-account 等 M2M grants。介面中的 static OAuth credentials 指 OAuth client registration credentials，不是貼上 PAT。[OpenAI authentication，2026-12-25](https://developers.openai.com/plugins/build/auth)

### d. 第三方服務

| 服務 | 已確認能力／價格 | 尚未確認 |
|---|---|---|
| Auth0 | Free：最多 25,000 MAU；官方 MCP guide 說明 resource compatibility 與 issuer 設定。[Pricing](https://auth0.com/pricing)、[MCP guide](https://auth0.com/docs/quickstart/mcp/mcp-sdk-python)，2026-12-25 | 與現有 Supabase account 完整串接、所需功能是否全部落在 Free：**UNVERIFIED** |
| Stytch Connected Apps | 支援既有 auth system；官方列前 10,000 active users／AI agents 免費，另有 CIMD 支援。[既有 auth 整合](https://stytch.com/blog/connected-apps-standalone/)、[Pricing](https://stytch.com/pricing)、[CIMD](https://changelog.stytch.com/announcements/ann_GHvSTD0OuUM8T)，2026-12-25 | Stytch token 如何安全銜接本案 Supabase RLS user identity：**UNVERIFIED** |
| WorkOS Connect | 有 OAuth／OIDC 與 Standalone Connect；AuthKit 價格列最多 100 萬 users 免費。[Connect](https://workos.com/docs/authkit/connect)、[Standalone](https://workos.com/docs/authkit/connect/standalone)、[Pricing](https://workos.com/pricing)，2026-12-25 | 不應將 AuthKit 免費額度直接等同本案 Connect 全部功能免費；實際 entitlement：**UNVERIFIED** |

**推薦 a：Supabase OAuth Server＋預先註冊 ChatGPT client＋APP grants。** 最符合沿用現有帳號、RLS 與零新增服務的要求。但它是「優先驗證方案」，不是已驗收的 production 方案；若 audience／refresh／RLS gate 未通過，先交付 UI import，暫緩 MCP。若願意新增 provider，再優先評估 Stytch 的 existing-auth 模式。

### ChatGPT 端精確要求

實作時須具備：

- 可達的 HTTPS MCP URL。
- RFC 9728 resource metadata 與 `401 WWW-Authenticate` discovery。
- AS discovery metadata，包含 endpoints、issuer、PKCE `S256`、支援的 token authentication methods。
- CIMD、DCR 或 predefined OAuth client 其中一種。
- authorization-code flow；token 驗證 issuer、audience、expiry 與授權範圍。
- refresh token 設定，以及實際 refresh 驗收。[OpenAI authentication，2026-12-25](https://developers.openai.com/plugins/build/auth)、[OAuth 連線要求，2026-12-25](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

**Redirect URI 以該 connection 管理頁顯示的完整值為準：**

- 符合 issuer identification 條件時：`https://chatgpt.com/connector_platform_oauth_redirect`
- 否則可能為：`https://chatgpt.com/connector/oauth/{callback_id}`

CIMD 亦有 stable 與 callback-specific document URL；不要硬編碼錯誤版本。OAuth client redirects 必須 exact match，不使用 wildcard。[OpenAI callback 文件，2026-12-25](https://developers.openai.com/plugins/build/auth)、[Supabase redirect 規則，2026-12-25](https://supabase.com/docs/guides/auth/oauth-server/getting-started)

## 4. Tool contract 提案

以下均為**提案**，沿用現有 `ImportRequest`／`ImportResponse`，不建立第二套 payload 規則。

### 首版工具與權限

| Tool | Input 摘要 | Output 摘要 | Grant scope | `readOnlyHint`／`destructiveHint` |
|---|---|---|---|---|
| `list_trips` | cursor、limit | 可存取旅程摘要、next cursor | 各旅程 `read_summary` | `true / false` |
| `get_trip` | trip_id | 最小旅程摘要、version | `read_summary` | `true / false` |
| `list_places` | trip_id、cursor、limit | 該旅程地點 DTO | `read_planning` | `true / false` |
| `get_itinerary` | trip_id、date range、cursor、limit | 有權讀取的行程 DTO | `read_planning` | `true / false` |
| `preview_trip_import` | ImportRequest，mode=preview | preview_id、逐列計畫、確認連結 | `preview_import` | `false / false` |
| `apply_trip_import` | preview_id、request_id、confirmation | ImportResponse | `apply_import` | `false / false` |
| `add_places` | preview／apply discriminated input | 同上 | 依階段 | `false / false` |
| `add_itinerary_items` | 同上，限制 itinerary kinds | 同上 | 依階段 | `false / false` |

Preview 會建立持久化 preview 紀錄，所以此提案保守標為非 read-only；它不寫正式旅遊資料。所有 tools 設 `openWorldHint:false`，首版不執行 URL fetch、訂位或外部搜尋。

Annotations 是行為描述，不能取代 server authorization；`readOnlyHint`、`destructiveHint`、`openWorldHint` 的語意應依官方 descriptor 文件設定。[OpenAI tool annotations，2026-12-25](https://developers.openai.com/plugins/reference)

首版建議僅開放 `place`、`candidate`、`itinerary`；住宿／航班／預算等在共用服務與 schema 完成後才加入。**僅新增／連結／略過重複，不更新既有正式項目；首版亦暫停自動補共享 Place 空值。**

### Read shapes

```json
{
  "trip_id": "trip_demo",
  "limit": 50,
  "cursor": null
}
```

```json
{
  "schema_version": "1.0",
  "trip_id": "trip_demo",
  "items": [
    {
      "id": "place_demo",
      "name_zh": "示範地點",
      "timezone": "Asia/Taipei"
    }
  ],
  "next_cursor": null
}
```

其他 read outputs：

- `list_trips`：`{items:[{id,name,start_date,end_date,timezone,version}],next_cursor}`
- `get_trip`：`{trip:{id,name,start_date,end_date,timezone,lifecycle,version}}`
- `get_itinerary`：`{trip_id,version,items:[{id,date,name,start,end,place_id}],next_cursor}`

`start/end` 沿用 `{date,time,timezone}`。DTO 欄位仍需通過 field policy；未授權旅程回傳統一 `NOT_FOUND_OR_FORBIDDEN`，避免洩漏存在性。

### Preview input

```json
{
  "schema_version": "1.0",
  "request_id": "req_demo_001",
  "mode": "preview",
  "target": {"type": "trip", "id": "trip_demo"},
  "items": [
    {
      "client_ref": "p1",
      "kind": "place",
      "payload": {"name_zh": "示範景點", "timezone": "Asia/Taipei"},
      "sources": [],
      "depends_on": []
    },
    {
      "client_ref": "i1",
      "kind": "itinerary",
      "payload": {
        "name": "參觀示範景點",
        "date": "2027-01-10",
        "place_ref": "p1"
      },
      "sources": [],
      "depends_on": ["p1"]
    }
  ]
}
```

`sources:[]` 應產生 `SOURCE_UNVERIFIED` warning；有來源時沿用既有 `platform/url/obtained_on/field/visibility/status`，不能虛構 verified 日期。

### Preview output

```json
{
  "preview_id": "pv_demo",
  "expires_at": "2026-12-25T10:15:00Z",
  "expected_version": "42",
  "confirmation_required": true,
  "confirmation_url": "https://example.com/imports/pv_demo",
  "plan": [
    {"client_ref": "p1", "action": "add", "warnings": ["SOURCE_UNVERIFIED"]},
    {"client_ref": "i1", "action": "add", "warnings": []}
  ],
  "response": {
    "schema_version": "1.0",
    "batch_id": "batch_demo",
    "source": "json",
    "status": "planned",
    "at": "2026-12-25T10:00:00Z",
    "phase": "preview",
    "items": [
      {
        "client_ref": "p1",
        "result": "added",
        "warnings": ["SOURCE_UNVERIFIED"],
        "conflict_reasons": [],
        "retryable": false,
        "undo_eligible": false
      },
      {
        "client_ref": "i1",
        "result": "added",
        "warnings": [],
        "conflict_reasons": [],
        "retryable": false,
        "undo_eligible": false
      }
    ],
    "totals": {
      "added": 2,
      "filled": 0,
      "skipped": 0,
      "pending_review": 0,
      "rejected": 0,
      "failed": 0
    },
    "input_count": 2,
    "planned_write_count": 2,
    "applied_count": 0
  }
}
```

此處 `added` 是**預計結果**，必須配合 `phase:"preview"`、`applied_count:0` 解讀。`source:"json"` 保持現有 contract；另在 audit 記 `channel:"mcp"`。

### Apply input 與確認

```json
{
  "preview_id": "pv_demo",
  "request_id": "req_demo_001",
  "confirmation": {
    "approval_id": "approval_demo"
  }
}
```

`approval_id` 必須指向 server 保存的本人確認紀錄，綁定 actor、grant、trip、content digest、version、expiry；**不能把模型送來的 `confirmed:true` 當人類確認證據**。

沿用目前 policy，首版流程為：

**ChatGPT preview → Owner 開 APP 看差異並確認 → ChatGPT apply。**

若希望完全在 ChatGPT 內完成確認，需另核准可由 server 信任的確認機制及 policy 變更。ChatGPT 本身是否顯示確認會依 app permissions 與情境而變，不能假設每次 write 都必然有 prompt。[OpenAI write confirmation 行為，2026-12-25](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

Apply 回傳同一 `ImportResponse`；成功為 `committed`，同請求重送為 `replayed`。`add_*` wrappers 僅負責轉換參數與 kind allowlist，不能自行略過 preview／approval。

### Idempotency、錯誤與限制

建議 DB unique key 為 `(actor,target,request_id)`，另存 digest；同 key 不同內容回 `IDEMPOTENCY_CONFLICT`。現有 hash helper 已包含 digest，但仍需持久化 unique constraint、transaction 與競態處理。

錯誤 payload：

```json
{
  "code": "PREVIEW_STALE",
  "message": "旅程已變更，請重新預覽。",
  "retryable": false,
  "request_id": "req_demo_001",
  "issues": [{"path": "expected_version", "reason": "version_changed"}]
}
```

- HTTP：401 authentication、403 authorization、413 size、429 rate limit。
- JSON-RPC：method／schema 等 protocol errors。
- Tool 執行錯誤：`isError:true` 加上述 structured error。
- 逐列衝突沿用既有 `pending_review/rejected/failed`，不把整批部分成功誤報全成功。[MCP Tools error model，2026-12-25](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)

**提案限制：**

| 項目 | 首版 |
|---|---:|
| MCP 每批 | 100 items |
| ImportRequest JSON | 256 KiB |
| 整個 HTTP body | 384 KiB |
| Read page | 預設 50、最多 100 |
| 單次結果 | 256 KiB；超過則分頁 |
| Preview expiry | 15 分鐘 |
| 同 Owner 同時 apply | 1 |

共用 contract 原有上限為 500 rows、1 MiB、文字 10,000、depth 12；MCP 可採更嚴限制。Vercel 一般 request body 上限為 4.5 MB，本提案保留足夠餘裕。[Vercel payload limits，2026-12-25](https://vercel.com/docs/functions/limitations)

## 5. 共用 service layer

建議資料流：

```text
APP UI / Server Actions ─┐
                        ├─ ImportService ─ Authz / Validation / Planning
MCP Route Handler ──────┘               └─ user-scoped Repository ─ RLS
```

- `app/` 負責 route／adapter。
- `features/imports/server/` 放共用 `ImportService`。
- `lib/domain/import-contract.ts` 保持純驗證與規劃。
- `lib/authz` 接受 server 建立的可信 actor、membership、grant snapshots。
- UI 與 MCP 都不得自行建立第二套去重、授權或 apply 規則。

### 使用 user-scoped JWT

推薦以該使用者的 JWT 呼叫 Supabase，讓 RLS 保持資料隔離防線；OAuth token 的 `client_id` 可用來區分 MCP 與一般 APP session。[Supabase OAuth RLS，2026-12-25](https://supabase.com/docs/guides/auth/oauth-server/token-security)

**只做到 `auth.uid()` 還不夠。** 建議 RLS／受控寫入入口也檢查 MCP client、有效 trip grant、允許操作與 approval；否則 bearer token 若直接呼叫 Data API，可能繞過 MCP service 的工具限制。

原則：

- 每次 read、preview、apply、retry 都重新檢查 grant 與一般旅程權限。
- 撤銷／過期後停止資料存取，即使 access token 尚未過期。
- `McpGrant.expiresAt` 現為 optional；首版 grant 建立流程應強制填寫。
- Owner 建立 grant 不代表 Owner 能讀取未參與私人旅程。
- MCP 不繼承 maintenance mode。
- service role 不作一般旅遊資料讀寫 client。
- RLS 上線並驗收後才重新開 Data API。

建議使用 asymmetric JWT signing keys 與 JWKS verification；Supabase 官方提供 `/auth/v1/.well-known/jwks.json`，並說明 key caching／rotation 行為。[JWT signing keys，2026-12-25](https://supabase.com/docs/guides/auth/signing-keys)

### 持久化與稽核

建議最少新增概念：

- `mcp_grants`：Owner、account、trip、scopes、client binding、expiry、revoked_at。
- `import_previews`：canonical request、digest、version、逐列 plan、expiry。
- `import_approvals`：確認人、preview binding、確認時間。
- `import_requests`：request_id、狀態、receipt、重試資訊。
- `mcp_audit_events`：actor、client、grant、trip、tool、結果、筆數與 correlation ID。

正式資料寫入、receipt、必要 audit 應在同一 transaction 完成；不要先回成功再背景執行。

Audit 不存 token／secret，亦不無限制複製完整 payload。建議 90 天保留摘要、preview 過期清理。

**免費 rate limiting 提案：**先用現有 Postgres 的固定受控函式實作原子計數，按 account／grant／tool 限制；例如 reads 60/min、preview 10/min、apply 5/min。這會消耗既有 DB 資源，但不必新增 Redis。資料庫不可用時 apply 應 fail closed。

## 6. 成本與配額

| 項目 | 官方已確認額度 | 本案狀態 |
|---|---|---|
| Vercel Hobby | 每月 100 萬 Function Invocations、100 GB Fast Data Transfer、10 GB Fast Origin Transfer、4 CPU-hours、360 GB-hours provisioned memory。[Hobby，2026-12-25](https://vercel.com/docs/plans/hobby) | 實際 plan、已用量、Fluid 設定：**UNVERIFIED** |
| Supabase Free | 500 MB DB、50,000 MAU、5 GB egress、另 5 GB cached egress、1 GB file storage；API requests 無固定次數計費上限。[Pricing，2026-12-25](https://supabase.com/pricing) | Free 為本次提供背景；剩餘額度：**UNVERIFIED** |
| Supabase OAuth | MCP authentication 無獨立費用，沿用 MAU。[MCP auth，2026-12-25](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication) | 不代表所有互通要求已滿足 |
| R2 Standard | 每月 10 GB-month、100 萬 Class A、1,000 萬 Class B 免費；egress 免費。[R2 pricing，2026-12-25](https://developers.cloudflare.com/r2/pricing/) | 首版不處理媒體，預期無新增 object operations |
| 新 AS／Redis／LLM API | 推薦方案未新增 | 第三方 OAuth 僅為備選 |
| ChatGPT | 需要帳號本身具備 custom MCP 權限 | plan、用量與升級需求：**UNVERIFIED** |

Hobby 超額可能暫停功能，不能視為自動付費擴容；Supabase Free 專案可能在一週無活動後暫停。[Vercel plans，2026-12-25](https://vercel.com/docs/plans)、[Supabase pricing，2026-12-25](https://supabase.com/pricing)

**容量估算例，非實測：**每月 100 次匯入，每次約 8 次 MCP requests，即約 800 次 requests；另加 OAuth、discovery、重試與 UI。應以 audit 實測 DB egress、CPU 與 preview 儲存，不只看 invocation 數量。

## 7. Owner 需確認的 ChatGPT 項目

**目前不能保證 Plus／Pro 帳號可新建本案所需連線。** 最新 Help Center 明確列 Business、Enterprise／Edu 的 custom MCP full support；本次未取得足以保證特定 Plus／Pro 帳號可用的官方依據，故列 **UNVERIFIED**。[官方 availability，2026-12-25](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

Owner 應確認：

1. 實際 plan、Personal／Business／Enterprise／Edu workspace。
2. Plugins → `+` 是否有 **Add custom MCP server**。
3. Workspace 的 **Create plugins with MCPs** 權限及 admin／RBAC 限制。
4. 是否可連 OAuth、完成 tool discovery 並執行 write tool。
5. connection 顯示的 redirect URI、client registration mode。
6. app permissions 下的確認行為。

最新 Plugins 流程已不要求先開 Developer Mode；舊 account 仍可能看到 Legacy Apps 路徑。不要把 Browser 的 CDP Developer Mode 當成 MCP 設定。[官方現行連線流程，2026-12-25](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

一般 custom MCP 已不強制 `search`／`fetch`；company knowledge 有額外 search／fetch 要求，deep research 使用 custom app 僅限 read／fetch。故本案可保留 `list_trips` 等業務工具，寫入安排在一般對話。[官方 FAQ，2026-12-25](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

首版不需要 interactive widget。官方允許純工具 server；若未來加入 UI，現行文件建議 MCP Apps UI，舊 Apps SDK reference 已轉為 legacy API 說明。[連線概覽，2026-12-25](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)、[UI reference，2026-12-25](https://developers.openai.com/plugins/reference)

## 8. 風險與待決問題

| 項目 | 必須解決的問題 |
|---|---|
| OAuth audience | Supabase hosted／hook 是否正確綁 resource，refresh 後是否保持；**UNVERIFIED** |
| DB audience 相容 | MCP audience token 是否仍可 user-scoped 存取 Data API；**UNVERIFIED** |
| 人類確認 | 現行 `confirmedInApp` 是否保留？若改成 ChatGPT 內確認，可信證據如何取得？ |
| Grant 撤銷 | 不只在 MCP handler，Data API／RLS 亦需防止直接使用舊 token 越權 |
| Idempotency | response 遺失、並行重試、相同 request_id 不同內容均不能重複新增 |
| Preview stale | 任一相關版本／配對資料改變後重新預覽，不套用舊差異 |
| Prompt injection | 網頁、sources、備註一律當資料；不得擴充 grant、選擇 actor 或生成 SQL |
| 隱私 | 排除朋友個資、私人文件、訂位碼、相簿及詳細帳務 |
| Contract 與 schema | draft domain model 不等於已存在的正式 DB schema |
| 平台可用性 | ChatGPT plan、Vercel Hobby、Supabase Free 暫停與剩餘 quota 均待帳號驗證 |

Origin guard 也需獨立處理：MCP 規格要求對**存在但無效的 Origin**拒絕；不能直接沿用「缺 Origin／Referer 一律拒絕」的 browser guard，阻擋合法 server client。[MCP transport security，2026-12-25](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)

## 9. Phase 順序建議

以下是建議排序，不構成實作或部署核准。

| 順序 | 交付物 | 通過條件 |
|---|---|---|
| **0. 帳號 gate** | 確認 ChatGPT custom MCP／write 權限 | Owner 帳號實際可建立連線 |
| **1. Server data layer＋RLS** | Actor resolution、user-scoped repository、最小 DTO、RLS | 跨使用者／群組／旅程負面測試通過 |
| **2. 共用 ImportService** | UI JSON import、preview／approval／apply、transaction、idempotency | 重試不重複、stale preview 不寫入 |
| **3. Grants 持久化** | Owner UI、trip scope、強制 expiry、revocation、audit | 撤銷及過期後 read／preview／apply／retry 全拒絕 |
| **4. OAuth 隔離驗證** | Supabase AS、pre-registered ChatGPT client、consent、metadata | issuer／resource／audience／refresh／RLS 全通過 |
| **5. Read-only MCP** | list/get tools、stateless transport、限流 | 只回有效 grants 與一般權限交集 |
| **6. MCP preview／apply** | 共用 ImportService、APP approval、thin wrappers | 無 approval 不寫入；重送回 receipt；無任意更新 |
| **7. 擴充種類** | 航班、住宿、預算或 ChatGPT 內確認 UI | 各自 schema、授權、確認與驗收完成 |

第 4 步的 OAuth 小型研究可提早進行，但正式 MCP 資料工具應等待第 1–3 步完成。**目前最有價值的工程起點是共用 server data layer 與 UI ImportService；MCP 是其另一個入口。**