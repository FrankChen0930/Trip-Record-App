# Staging 環境變數與隔離矩陣

本次僅準備本機檔案，未連線任何平台。Owner 已決定暫停無關的 PersonalOS，建立 **Trip Record Staging／Free／ap-southeast-1**，採 Preview acceptance A；Production 維持 Vercel＋Supabase＋R2，不升級付費方案。本機 Docker 留作離線測試／復原演練。規格依 §0.3、§2.1、§2.2、§7.2。

Repository 公開：真 project ref、host、email、keys、password、JWT 與 connection URL 只由 operator 在平台或私有 runtime 注入。下表只列變數名稱；「非 secret」不表示應把部署識別值提交公開 repo。Forbidden list **表示正式 refs**，所有環境都由 owner 私下填；allowed list 是**該 deployment 的精確 allowlist**。

| 變數／設定 | Production scope | Preview scope（指定 branch） | Development scope | 用途 | Secret | 設定者 |
|---|---|---|---|---|---|---|
| `VERCEL_ENV` | production | preview | development／本機無值 | 平台環境，不能靠 APP_ENV 判斷正式 target | 否 | Vercel |
| `TRIP_RECORD_EXPECTED_ENV` | production | staging | development | 與平台環境交叉比對 | 否 | Owner |
| `APP_ENV` | production | production | development／test | 原有 app build 模式，與部署隔離分開 | 否 | Owner／local runner |
| `NODE_ENV` | 平台管理 | 平台管理 | runner 管理 | 不手動覆寫 | 否 | 平台 |
| `NEXT_PUBLIC_SUPABASE_URL` | 正式 HTTPS API URL | 獨立 staging API URL | loopback API；若用 staging ref 仍須 allowlist | Supabase target | 否，私有配置 | Owner |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 正式 public key | staging public key | local 合成 public key | 真 RLS caller；絕不用 service role | 否，仍不入 repo | Owner |
| `TRIP_RECORD_FORBIDDEN_SUPABASE_REFS` | 正式 refs 清單 | 同一正式 refs denylist | 同一正式 refs denylist | 防止非正式環境連正式 DB；逗號／空白分隔 | 否，私有配置 | Owner |
| `TRIP_RECORD_ALLOWED_SUPABASE_REFS` | 只正式 ref | 只 staging ref | local 不需 ref；remote 僅 staging ref | 每環境精確 allowlist | 否，私有配置 | Owner |
| `R2_BUCKET` | trip-photos | trip-photos-staging | mock bucket／空值 | guard 拒絕 Preview／Development 使用正式 bucket | 否 | Owner |
| `R2_ACCOUNT_ID` | 原配置 | 可同 account，仍獨立 token | synthetic/mock | account 定位 | 否，私有配置 | Owner |
| `R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` | 原 token | 新 bucket-scoped token，僅 staging bucket | synthetic/mock | 伺服器 R2 權限 | 是 | Owner |
| `NEXT_PUBLIC_R2_PUBLIC_URL` | 私人模式不啟用 | 留空，禁公開開發 URL／domain | 空值/mock | 不重新開公開媒體入口 | 否 | Owner |
| `ALLOWED_ORIGINS` | 原正式 origins | 唯一選定 Preview origin | loopback origins | API Origin/CORS 驗證，不能代替身份驗證 | 否，私有配置 | Owner |
| `NEXT_PUBLIC_GOOGLE_MAPS_KEY`、`NEXT_PUBLIC_GOOGLE_MAP_ID` | 原限制 | staging 專用 key、精確 Preview referrer／API | mock | 地圖功能 | key 可公開但受限制 | Owner |
| `GOOGLE_PLACES_API_KEY` | 原限制 | staging 專用；預設不進行付費成功呼叫 | synthetic/mock | server 地點 API | 是 | Owner |
| Google client ID／secret | 原 Supabase provider | 獨立 test Web client，只放 staging Supabase provider | local OAuth 另配，離線用 mock | Google OAuth | secret 是 | Owner |
| `STAGING_DATABASE_URL` | 不設定 | 不放 app；operator 私有 shell | operator 執行 staging scripts 才注入 | psql 管理連線，腳本不讀 .env | 是 | Operator |
| `SUPABASE_DB_URL`、`ALLOW_REMOTE_TEST_DB_HOSTS` | 不新增 app 配置 | 不加入 Preview，不改 local-only guard | 既有 localhost tests | DB test 隔離 | URL 是 | Local runner |
| `SUPABASE_SERVICE_ROLE_KEY` | 原受託服務配置 | app 不新增；管理工作另隔離 | synthetic/mock | 禁止拿 privileged key 測 RLS | 是 | Owner |
| `NEXT_TELEMETRY_DISABLED`、`SUPABASE_TELEMETRY_DISABLED` | 原配置 | 可停用 | 隔離 runner 停用 | telemetry | 否 | Operator |

## Guard 與建置

`lib/env` 新增 `validateDeployEnv`／`assertDeployEnv`，可由 build/runtime 呼叫，純函式不讀檔。`npm run verify:deploy-env` 只讀 operator 注入的 process env，輸出 PASS/FAIL＋變數名，沒有 dotenv 或網路。Preview 必須 staging expectation、精確 allowed ref、非 forbidden ref、staging bucket；Production 必須 production expectation、正式 bucket，ref 同時在 allowed 與正式 ref inventory；Development 禁正式 ref／bucket。missing inventory fail closed。

未直接接進 Next runtime／next.config，避免 Next 自動讀 checkout 的 `.env*`，並保留 verify:isolation 的既有流程。Owner 在 Vercel 該專案 **Build Command** 設定：

```sh
npm run verify:deploy-env && npm run build
```

本次沒有執行此 build，也沒有更動 Vercel 設定。平台設定尚未完成前，guard 是可執行的必要步驟，不能宣稱已有自動部署攔截。需要 runtime 再驗時，server startup 用明示白名單欄位呼叫 `assertDeployEnv`；不把完整 process env 或值送 browser。既有 staging-env-check 是明示私有檔案 helper，保留並增加正式 bucket／production environment 拒絕；有 expected-env 輸入時也套新 guard，但主流程改用無檔案 verifier。

## 公開 repo 的 Preview

Vercel Preview vars 必須選 **Preview＋指定 Git branch**；不能複製 Production vars，也不能從 general Preview 繼承正式外部 target。每次 env 改動重建，確認 Environment=Preview、候選 SHA 與 Production domain 仍指原 deployment。**絕不把使用 staging 配置的 Preview promote 到 Production**；正式版需以 Production scope 重新建置並通過相同 guard。

外部 PR／fork 的部署需 owner 審查批准；Vercel 不會在未批准的 fork 部署中自動提供專案環境變數。Owner 核對實際 fork approval 設定，不能按 approve 就把 staging secrets 當作安全：先審閱 PR 程式與 build scripts 是否可竊取 env。未信任 PR 只用無 secrets 的 local mock，禁止提供 DB URL／R2 token／OAuth secret。Preview 使用 Deployment Protection，陌生訪客應先被平台 gate 擋下；不為 OAuth 取消保護、不公開 bypass token。此處為操作要求，未在本次連線核驗平台設定。

## OAuth 精確 URI

Owner 私下確定 `STAGING_AUTH_ORIGIN`（staging Supabase HTTPS origin）與 `PREVIEW_ORIGIN`（選定 Preview HTTPS origin，兩者皆無尾斜線），按字串逐一展開：

| 位置 | 必須精確填入 |
|---|---|
| 獨立 Google test Web client Authorized redirect URI | `${STAGING_AUTH_ORIGIN}/auth/v1/callback` |
| staging Supabase Site URL | `${PREVIEW_ORIGIN}/` |
| staging Supabase Redirect URLs | `${PREVIEW_ORIGIN}/`，每個核准 host 分別列一筆 |
| API ALLOWED_ORIGINS／R2 CORS | `${PREVIEW_ORIGIN}`，無 path、無尾斜線 |

上表是字串模板，不是讓 Dashboard 自動插值。不要使用萬用字元、正式 callback、`*.vercel.app` 或把 Preview `/` 當 Google callback。現有登入流程回 `window.location.origin + '/'`。另建 test client，只用 openid/email/profile；client secret 僅放 staging provider。若同 Cloud project 共用 consent／配額，不改正式 publishing status；owner 額外測試帳號與真 email/UID 僅在私有 staging 操作，不公開。PGlite fake Auth users 不能完成真 OAuth 綁定。

## R2 與離線替代

建立 **trip-photos-staging**，private，public development URL／custom domain 關閉。新 token 只准該 bucket，不能拿 account-wide／production token。CORS 限精確 Preview origin、必要方法與 headers。只上傳程式產生的色塊圖／縮圖與無聲合成短片；每個檔案同時遵守現有路由的 MIME／大小限制（目前 presign 原檔 100 MiB、縮圖 5 MiB；演練另限合成圖片 ≤1 MiB、影片 ≤5 MiB，若程式限制更新以較嚴者為準），演練總量另由 owner 設小額警示。這是安全單檔 cap，不新增產品每人／每旅程 quota（規格 §2.2）。

SQL seed 只建立 `trips/<demo-id>/...` metadata，不上傳 bytes；R2 bucket 名由 runtime 配置，key 本身不包含正式 host。真 upload／signed GET／DELETE／CORS／大小驗收仍 Blocked，metadata PASS 不足以替代。離線可用現有 route mocks 與 PGlite；本機 Docker 保留給 operator 後續演練，不用 mock 宣稱 R2 實測 PASS。
