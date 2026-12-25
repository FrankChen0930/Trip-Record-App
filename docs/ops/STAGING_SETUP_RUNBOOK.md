# Staging 建置與驗收操作手冊

> **2026-12-25 更新（Plan B）：** 雲端 Trip Record Staging（原方案 A）已取消。整合驗收改用 WSL Docker + Supabase CLI 本機環境，見 [LOCAL_SUPABASE_RUNBOOK](LOCAL_SUPABASE_RUNBOOK.md)。本文其餘雲端 staging 內容保留作為歷史參考，不再是待辦。

查核日期：**2026-12-25（Asia/Taipei）**。狀態：**規劃＋本機工具準備完成；雲端資源、部署及真服務驗收均未執行**。本文雲端步驟供 owner 後續另行授權操作，並非本次 agent 的執行授權。只使用合成業務資料，不匯入 production dump、Auth users、媒體或憑證。例示 ref、UUID、網域、名稱均為虛構，不能直接用來建立真實連線。

Production 結構證據僅以 [SCHEMA](../database/SCHEMA.md) 的 owner fingerprints 為準；八表 reconciliation 是本機 RC8 形狀校正。所有表的 defaults／constraints／indexes、Phase 1/2/3 新表與欄位、extension ACL 超出 fingerprint 的細節均為 **production UNVERIFIED**。
## 1. 目標、邊界與方案選擇

目標是在獨立 Supabase＋受保護的 Vercel Preview，驗證真正 Auth JWT、PostgREST/RPC/RLS、私人媒體及登入回跳，並留下可重現、無敏感資料的證據。依據 authoritative [產品規格](../spec/Trip_Record_Phase_1_2_Spec.md) §0.1–0.3、§1.1–1.3、§2.1、§10、§11.1；不重新決定已定案的產品權限。

非目標：建立任何雲端資源、修改正式服務、開啟正式 Data API、讀取真實 `.env*`／憑證、購買方案、推送／合併 Git、promotion、重新設計 UI。本次不跑 build 或 e2e。保留繁中、`components/ui`、CSS tokens、三主題與手機 BottomTabs（規格 §8）。Production Data API 目前由 owner 停用，維持現況；Auth、Storage、R2、Realtime 是獨立服務，Data API OFF 不代表其他面關閉。

**Owner 已決定方案 A：先 pause 無關的 PersonalOS（不刪除），騰出 Free active slot，再建 `Trip Record Staging`（Free、ap-southeast-1）**。不用 production branching／真資料複本，不升級付費。Production 維持 Vercel＋Supabase＋R2，本機 Docker 保留作離線演練。新增組織不增加個人 active Free project 限額，production 絕不 pause。[Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase)

| Free 項目 | 2026-12-25 官方文件 | 對 staging 的影響 |
|---|---|---|
| Active projects | 2，跨 owner/admin 所屬組織 | production＋staging；PersonalOS 先 pause，owner 核對實際平台狀態 |
| 閒置暫停 | 1 週無活動後暫停 | 測試前人工確認／恢復，不設持續喚醒任務 |
| DB | 每 project 500 MB | 僅小量 fixture；不是媒體容量 |
| Auth | 50,000 MAU | 少量 owner 測試帳號；不複製正式帳號 |
| Storage | 1 GB | 小型合成圖片足夠，與 R2 分開計算 |
| Egress | 每月 5 GB uncached，另有 5 GB cached | 不是合成一個可任意互用的 10 GB 配額 |

數值來源：[Supabase pricing](https://supabase.com/pricing)、[egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress)。DB 額度按 project；billing 文件將 MAU、Storage、egress 等配額按組織彙總，同 Free 組織的 staging 可能消耗 production 可用額度。**獨立 project 隔離資料，不保證組織用量隔離**；可考慮另一 Free organization，但 active project 限制仍跨組織計算。實際可用額度以 owner 當日 Dashboard 為準。[Billing 配額範圍](https://supabase.com/docs/guides/platform/billing-on-supabase)

若 pause／create 仍受平台限制，先維持 local synthetic 驗收並標 Blocked；不購買升級、不刪 PersonalOS、不改用正式 DB／bucket。名額切換見 [reset/recovery](STAGING_RESET_AND_RECOVERY.md)。

## 2. 建立、初始化與分階段套用

### 2.1 建立前的停損點

1. Owner 記錄候選 SHA、branch、工作目錄差異，只使用 coordinator 核准候選；目前 worktree 的 reconcile／backup 既有修改須保留。本次無 commit／push／merge；若 branch 尚未上遠端，由 coordinator 另行處理。
2. 在私有操作表標示 production ref（禁止目標）、新 staging ref（允許目標）、所屬組織與 region；不在公開證據貼真實 ref／URL／憑證。資源名稱不足以辨識環境，每次 SQL／設定前核對 project ref。
3. 檢閱 [SCHEMA](../database/SCHEMA.md)：13 表僅 fingerprints／aggregates 已有 owner 回報，8 張 DIFF；欄位、defaults、FK、grants 等未逐欄驗證。**所有依賴這些欄位的 staging 結果均為 INFERRED／production compatibility UNVERIFIED**。通過不代表可直接升 production。
4. Owner 在 Supabase Dashboard 建立 `staging`，確認 Free、全新 DB 密碼、獨立 keys、無付費 add-ons；在放入 fixture 或部署前先停用 **staging** Data API。Storage 維持 private。不要碰 production 的開關。新 project 的 Auth／Storage 仍須分別配置。

### 2.2 空白 staging 的 SQL 順序

以 [supabase/staging manifests](../../supabase/staging/README.md) 為執行來源，Snapshots 由本 checkout 的目前 reconciled baseline／RC8 SQL 產生；來源 HEAD `fb1af820c2a9ae201789b075bc8d04bab2074006` **含未提交 reconciliation**，完整內容用 provenance／各檔 SHA256 識別，不能把 HEAD 當最終 candidate。hotfix 驗收須 coordinator 核准的 hotfix branch SHA，不是 phase-1 integration branch。

| Stage | 累積 manifest／順序 | Gate |
|---|---|---|
| S0／A legacy_baseline | extensions adapter → reconciled 13 表＋六 anon policies → legacy grants／itinerary publication →既有 Storage baseline | STAGING-ONLY，故意重現 insecure ACL；只可隔離 project，Data API OFF |
| S1／B hotfix_baseline | A → urgent itinerary drop → 00100 →00500 →00600 →（optional 00400）→00200 | RC8 runbook 順序；00400 為 optional（00600 後、00200 前，預設 init 排除）；00200 外包 transaction，保留 lockdown；00300 caller-dependent cleanup 不自動納入 |
| S2／Phase 1 | B＋seed → membership＋00500–00900 operations drafts | 舊 admin 不自動升 Owner、snapshot 不推成歷史同行；media pending 保留 |
| S3／Phase 2 | currency →travel bookings draft | 按各自 rollback／資料 gates 驗收，不改文字 payer/participants |
| S4／Phase 3 | `supabase/phase3/20261226000400_import_batches.sql` | C 已納入 ledger draft；交易／idempotency／安全撤銷本機驗證，真 staging 未驗 |

八表 81 欄／18 constraints／10 indexes 已依 owner metadata reconciliation；其餘五表僅 fingerprint，defaults／完整約束仍 UNVERIFIED。Production extension schema／ACL、完整 services 尚待 owner gate。不得套本目錄到 production；不得套舊 p2b。真 Supabase 使用 managed auth/storage，不能套 PGlite stubs。

由 operator 私有 runtime 注入 STAGING_DATABASE_URL、STAGING_PROJECT_REF 與正式 ref denylist；不讀 .env、不把 URL 放 flags。先用 dry-run 確認完整 SQL file list：

```sh
node scripts/staging/staging-init.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --layer hotfix_baseline --dry-run
node scripts/staging/staging-init.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --layer hotfix_baseline
node scripts/staging/staging-seed.mjs --target staging --project-ref "$STAGING_PROJECT_REF"
node scripts/staging/staging-health.mjs --target staging --project-ref "$STAGING_PROJECT_REF"
```

Guard 拒絕 target/ref/host/user 不符、正式 forbidden ref、VERCEL_ENV=production、缺 denylist；每次先驗 guard 再 spawn psql。每檔獨立 commit，失敗停在已套前綴，不保證整批原子性；不得為求重跑而略過 fingerprint。reset/reseed、B rollback→reapply、C rebuild 見 [復原手冊](STAGING_RESET_AND_RECOVERY.md)。本機 PGlite 已有 A→B→safe rollback→B→C 與 reset→B 演練，真 staging 尚未執行。

### 2.3 重用合成資料與 Google 測試帳號政策

已找到的來源：

| 來源 | 可重用內容 | 限制 |
|---|---|---|
| `supabase/seed.sql`、[SEED_DATA](../dev/SEED_DATA.md) | 固定 demo UUID、Alpha/Beta、13 表 fixture、`example.test`、假媒體索引 | 原始 seed 不直接貼 hosted；generated staging seed 的兩列是合成 Auth rows，無密碼／Google identity／可用 session |
| `scripts/db/seed-local.mjs`、`scripts/db/local-command.mjs` | guarded local seed loader | 僅 localhost；保留拒絕遠端的 guard，不能改成 staging uploader |
| `tests/db/bootstrap.mjs`、`tests/db/*` | PGlite／角色／各 phase 合成案例、固定 ID helper | SQL 自建 auth/storage stubs 與 set-role 不是真 Supabase JWT 測試，不在 hosted 執行 bootstrap |
| `scripts/drill/runner.mjs` 的 synthetic 路徑 | 本機還原演練重用 baseline＋seed | 不是雲端 seed generator；本任務不跑 drill |
| `lib/domain/fixtures/import/*`、`docs/ai-import/EXAMPLE_KOREA_TRIP.json` | 合成旅遊／匯入契約正反例 | 搭配現有 ImportService／Phase 3 ledger 的受限新增範圍，不當真實訂單 |

新增 `scripts/staging/generate-seed.mjs` 由既有 `supabase/seed.sql` 產生 `supabase/staging/seed.sql`，保存來源 hash；loader 是 `staging-seed.mjs`，不改 local-only seed guard。保留 demo 成員 UUID 與文字帳務，PIN 清空、空封面改 NULL，兩位 unbound 補 example.test email。合成 Auth rows 僅為 FK fixture，不代表真 Google 身份；真登入後 owner 以私有 SQL／核准管理程序，將已核對的真 staging UID 綁到相應合成 member，公開只留角色代號。Seed 要在 Phase 1 snapshot 前；已有 C 時拒絕 reseed，改 reset→B→seed→C。

在 S1 caller-role gate 前，先依 §4 選定 Preview host、依 §5 配置 staging Google provider（Auth 登入不需要開啟 Data API），讓 owner 測試帳號取得真正 staging Auth 身份，再由 owner 私有 SQL session 核對 UID 並完成一次性合成成員綁定。若 Preview build gate 尚未就緒，先停在初始化，不提前宣稱 caller smoke 完成。

準備角色：admin、A 組 member、B 組 member、authenticated unbound；Phase 1 再加 owner、A 組非同行 admin、無群組 trip-only participant、群組旁觀者／後入群者。至少 A/B 各一旅程、NULL-group 歷史旅程、本人／他人／無主 wishes、cover／legacy photo／R2 原圖與縮圖合成物件。不要用同一 admin 代表跨組普通成員測試。

真 Google 測試只用 **owner 自己持有的額外 Google 帳號**，不借朋友帳號，不發朋友邀請，不匯入正式名冊；需要多 actor 時使用分開瀏覽器 profile 或依序登入登出。`example.test` 不是真 Google 帳號。真 OAuth 必然產生 owner 測試帳號的 provider email／UID，此為唯一真身份例外，僅存 staging Auth／必要綁定的私有設定，業務資料與公開證據仍全為虛構與角色代號。不公開這些 email、頭像、UID、JWT 或邀請連結。

### 2.4 Phase drafts 各自一個驗收階段

1. **S2／Phase 1**：S1 完成且留證後，另開 staging 維護窗，審查 `supabase/phase1/20261226000100_phase1_membership.sql` 及 rollback；`supabase/drafts/phase1/001_permission_model.sql` 是其他草稿，不能與它疊套。再按檔名順序審查／套用 Phase 1 的 00500–00900 operations 與各 rollback（不套 maintenance_unlock）。先通過 `tests/db/phase1-membership.test.mjs`、`tests/db/phase1-operations.test.mjs` 對應案例，再用真 JWT 重驗。Owner platform role 不由 hotfix admin 自動推定；私有 bootstrap 明確設定。Phase 1 的 Storage 仍可能 relock pending batch B，不能直接承諾 media 全開。
2. **S3／Phase 2**：在 S2 結果保存後，分別審查 `supabase/phase2/20261226000200_multi_currency.sql`、`20261226000300_travel_bookings.sql` 及各 rollback；依編號逐份套用與驗收，不能混成單一成功標記。Phase 2 column／新表對 production 仍 UNVERIFIED。舊金額不可暗自解讀 KRW，私人票券不因 admin／owner 身分開放（規格 §1.2、§4、§5）。
3. **S4／Phase 3**：現有 `supabase/phase3/20261226000400_import_batches.sql` ledger draft 已納入 C；`tests/db/import-batches.test.mjs` 與分層測試驗交易、idempotency 及安全撤銷。只支援 actor-owned memo 的 note／guide／checklist 新增；fill 因 field-state metadata 未核實而拒絕，其餘種類不開放。Phase 3 不再因缺 SQL 阻擋本機分層；真 staging、完整契約範圍與端到端仍未驗證。規格 §0.3、§6–7、§9 的分階段邊界維持不變。

## 3. Production／Staging／Local 環境隔離

名稱來源限於 [lib/env](../../lib/env/index.ts) 及 `.env.example` 名稱目錄；本次未讀任何真實 `.env*`。值由 owner 在私有平台輸入，不複製 production credentials。下表不提供真值。

| 名稱 | Production | Staging Preview | Local |
|---|---|---|---|
| `APP_ENV` | `production` | **`production`**（Next 最佳化 build mode；不是正式服務授權） | `development`／`test` |
| `NODE_ENV` | 平台管理 | 平台管理，不手動覆寫 | runner 管理 |
| `NEXT_PUBLIC_SUPABASE_URL` | 正式 project | 獨立 staging project HTTPS host | localhost API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 正式 anon／相容 public key | **staging** public key，不能 service-role／secret key | local 合成 public key |
| `R2_ACCOUNT_ID` | 原設定 | 可同 Cloudflare account，但 token 僅授 staging bucket | 合成／mock |
| `R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` | 原設定 | 新建、僅 staging bucket 的 server token | 合成／mock |
| `R2_BUCKET` | 原 bucket | `trip-photos-staging` | local stub |
| `NEXT_PUBLIC_R2_PUBLIC_URL` | 不重開 public URL | 留空，維持私人媒體簽名流程 | 留空／mock |
| `ALLOWED_ORIGINS` | 保持既有 | 只有所選 Preview 精確 origin，無 path／尾斜線 | loopback 測試 origins |
| `NEXT_PUBLIC_GOOGLE_MAPS_KEY`、`NEXT_PUBLIC_GOOGLE_MAP_ID` | 原設定 | staging 專用且限制 Preview HTTP referrer／API；map ID 可另配 | 合成／mock |
| `GOOGLE_PLACES_API_KEY` | 原設定 | staging 專用 server key＋用量警示；驗收前預設不呼叫付費功能 | 合成／mock |
| `STAGING_DATABASE_URL` | 不設定到 app | 僅 operator 私有初始化設定，不進 app Preview | localhost DB |
| `ALLOW_REMOTE_TEST_DB_HOSTS` | 不用 | 不加入 Preview、不改 local-only guards | 不啟用遠端例外 |
| `SUPABASE_SERVICE_ROLE_KEY`、`BACKUP_SUPABASE_URL` | backup 專用原設定 | app 不需要；若管理作業必要僅 staging 專用私有設定 | 合成 fixture；不接正式備份 |
| `MOCK_EXTERNAL_SERVICES`、`NEXT_PUBLIC_MOCK_EXTERNAL_SERVICES` | 不用 | 不當成已實作的隔離開關 | 保留旗標；產品未保證 mock |
| `NEXT_TELEMETRY_DISABLED`、`SUPABASE_TELEMETRY_DISABLED` | 不變 | 可啟用 | 隔離工具啟用 |

Google OAuth client ID／secret 放 **staging Supabase 的 Google provider**，不是 Vercel `NEXT_PUBLIC_*`。**永不重用 production service-role key**；測 RLS 一律用 staging public key＋actor JWT，不能以 service-role／SQL Editor postgres 成功取代。

### 3.1 Deploy-environment guard

完整名稱、scope、secret 分類與公用 repo/fork 安全規則見 [環境矩陣](STAGING_ENVIRONMENT_MATRIX.md)。`lib/env` 保留原 validateEnv 行為，新增純 validateDeployEnv／assertDeployEnv；CLI `npm run verify:deploy-env` 只讀 operator 注入的 process env，不找 dotenv、不連服務，只印 PASS/FAIL＋變數名稱。

新增 TRIP_RECORD_EXPECTED_ENV（production/staging/development）、TRIP_RECORD_ALLOWED_SUPABASE_REFS（本 deployment 精確 ref）、TRIP_RECORD_FORBIDDEN_SUPABASE_REFS（正式 refs inventory）。Preview 拒正式 ref／trip-photos，Production 必須 production expectation／正式 bucket／正式 inventory ref；Development 拒正式 ref／bucket。Owner 需在 Vercel Build Command 設 `npm run verify:deploy-env && npm run build`；**本次未改平台，也未執行 build**。Next runtime／next.config 不直接接入，以維持既有 isolation；不能在平台尚未設定前聲稱有自動攔截。

既有 `scripts/dev/staging-env-check.mjs` 私有檔案 helper 保留並擴充：拒正式 bucket／VERCEL_ENV=production；提供 EXPECTED_ENV 時套新 guard。主流程用無檔案 verifier，不讀真 .env。舊 helper 的 key 格式分類不證明 key 有效或 caller 已通過。所有 staging SQL 工具另有獨立 database target/ref guard，不能用 app public URL 代替 DB host/user 核對。

## 4. Vercel Preview 配置（owner 後續操作）

1. 使用**已有 deployment 的既有 Vercel project**，選一條非 Production Branch（例如協調後指定的 `staging-validation`）；先核對 Settings 的 Production Branch，不能將 staging branch 設為 Production Branch。不要新建 Vercel project 後誤認首個 deploy 是 Preview：官方文件說首個 deployment 會用 Production 環境。[Deployment environments](https://vercel.com/docs/deployments)
2. Settings → Environment Variables：逐項新增 **Preview scope＋指定該 Git branch** 的 staging 值；不要勾 Production／Development，不改任何既有 Production 值，也不使用「複製全部正式變數」。Branch-specific 值覆蓋同名通用 Preview 值，因此 §3 的每項外部連線都要核對，不能從一般 Preview 繼承正式 target。其他 branch 不是本次 staging 範圍。[Branch-specific env](https://vercel.com/docs/environment-variables/manage-across-environments)
3. Settings → Deployment Protection：核對 Preview 已受 Vercel Authentication 保護，保留既有 Production protection 設定。使用可涵蓋 Preview 的 scope；若無法在不影響既有 Production 的情況下調整，先停止另提配置方案。不要為 OAuth 或測試取消 project-wide protection。無權限的私密視窗應先到 Vercel gate；owner 通過 gate 後再 Google 登入，回跳同一 hostname。[Protection](https://vercel.com/docs/deployment-protection)、[Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication)
4. 先確認 §3.1 gate／§2 SQL 基線，再由 owner 以已核准 SHA 建立 **Preview**。環境變數改動需要新的部署才能進入 bundle；`NEXT_PUBLIC_*` 在 build 時固化。保存 deployment ID、SHA、Preview hostname 代號、build UTC、scope 清單及 helper 結果；不貼 build 環境值。
5. 建議只用該 branch 的固定 alias 做驗收；若改用某次 deployment URL，§5／§6 的精確 allowlist 都需同步。先記實際 URL，再設定 OAuth，未配置完成前不做登入功能驗收。
6. 不用 `--prod`、不 Promote to Production、不指派正式 domain、不 merge main；確認 Git branch 沒有額外 deploy hook／CI 強制 production target。既有 main 的自動部署設定保持原狀。將「Production domain 仍指原 deployment、staging branch deployment 的 Environment=Preview」列為人工檢查，不靠 branch 名稱猜測。

本次不執行 Vercel CLI／pull env／deploy。平台建置所需網路、npm install 及其他 lockfile 來源由後續 owner 授權；本次沒有因此取得安裝或雲端建置權限。

## 5. Google OAuth：兩段回跳不可混淆

| 設定位置 | 要填的項目（虛構 placeholder） | 比對規則 |
|---|---|---|
| Google Cloud → OAuth Web client → Authorized redirect URIs | `https://demo-staging.supabase.co/auth/v1/callback` | Google 回 **staging Supabase**；scheme／host／path／大小寫／尾斜線必須完全相符，照 staging provider 顯示的 callback，不額外補 `/` |
| Staging Supabase → Auth → URL Configuration → Site URL | `https://demo-preview.example.test/` | 本例代指 owner 選定的**真實 Preview HTTPS URL**；尾斜線要保留 |
| 同頁 Redirect URLs | 同一個 `https://demo-preview.example.test/` | 精確列出；若需要另一個 Preview，逐筆加入／測試後刪除 |
| Vercel `ALLOWED_ORIGINS`／R2 CORS | `https://demo-preview.example.test` | origin 只有 scheme＋host（＋必要 port），**沒有尾斜線或 path** |

現有 `features/auth/api.ts` 使用 `window.location.origin + '/'`，所以 Supabase allowlist 須與目前打開的 Preview host 精確吻合。[Supabase Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)、[Google redirect 規則](https://developers.google.com/identity/protocols/oauth2/web-server)

Supabase 技術上支援 glob；`*` 不跨 `.`／`/`，`**` 可跨 separator。**本計畫不用 `*.vercel.app`、`**` 或廣域 Preview wildcard**，即使官方有 wildcard 示例也不採用。Site URL 不等於 Google callback；不要把 Preview `/` 當 Google 的 Supabase callback，也不要把正式 Site URL 填進 staging。[Supabase redirect URL rules](https://supabase.com/docs/guides/auth/redirect-urls)

| OAuth client 選擇 | 優點 | 維護／正式影響 |
|---|---|---|
| 現有 Google client 新增 staging callback（本方案不選） | 保留風險說明 | **會變更共用 client 的 redirect allowlist**。只追加 callback，保留正式 URI、secret、publishing status；功能 production impact=none expected，但配置有共用變更，需 owner 核對前後差異 |
| 新 staging OAuth Web client（採用） | 獨立 client secret／callback，刪除及輪替較易 | 若在同 Cloud project，新 client **仍共用** consent screen／publishing status／配額；不可為 staging 改動正式 consent。要連 consent 也隔離需另一 Google Cloud project，由 owner 另建 |

本方案使用獨立 staging test client，新 client ID／secret 僅設到 staging Supabase Google provider，production provider 不變。共用 client 僅為舊草稿風險說明，不採用、不追加正式 allowlist、不輪替共用 secret。

Google Authorized JavaScript origins 是瀏覽器 Google Identity Services 流程的來源，不是 callback URI。現有 Supabase server redirect flow 不因新增 staging callback 就必須新增 JS origin；若日後真的使用瀏覽器 GIS／One Tap，才加入精確 Preview origin（HTTPS、無 path、query、fragment、wildcard／尾斜線），不能填 `/auth/v1/callback`。[Google JS origin／redirect 設定](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid)

Testing status 通常限制 test users（最多 100），其他 scope 的授權通常 7 日失效；但 **只請求 `openid`／email／profile（userinfo 對應 scopes）時有官方例外：無須在 test-user list、不顯示該測試警告、授權不因 Testing 在 7 日到期**。這不取消 Supabase JWT 自身過期／refresh 規則，不表示可以公開入會，也不是索取 Drive／Calendar 權限的授權。仍以 owner 額外帳號作唯一測試名單；只要求登入 scopes，不修改共用 production publishing status。若實際 scope 超出這三者，停止並重核 consent／verification／7 日規則。Workspace／Advanced Protection 可能另擋第三方登入。[Google Audience 官方說明](https://support.google.com/cloud/answer/15549945?hl=en)

人工驗證：Preview gate → Google → staging callback → **同一精確 Preview `/`**；未綁定只見通用狀態、綁定帳號權限正確、取消登入／登出／重新登入／session refresh。只保存步驟與角色 PASS/FAIL，不保存完整 URL hash、HAR、code、JWT、signed URLs。

## 6. 合成測試媒體

首選：owner 新建 private **R2 Standard** bucket `trip-photos-staging`，新 token 僅此 bucket 的必要 Object Read/Write。Public development URL OFF、不綁 production custom domain；app 使用現有 user-scoped route＋短效簽名流程。可同 Cloudflare account，但用量／free tier 是 account 層級，不能假設每個新 bucket 都多一份免費額度。不要讀 production bucket／inventory 或複製正式圖片。

合成圖片由本機繪製色塊／測試卡製作，去除 EXIF／位置等 metadata，使用 demo trip IDs 與既有 path grammar；小樣本即可。原圖、縮圖、影片若需測試都必須合成；不要用真票券或真旅遊相片。

R2 → staging bucket → Settings → CORS：只允許選定 Preview origin；範例中的 `.example.test` 要由 owner 換成所選 Preview 的精確 origin：

```json
[{"AllowedOrigins":["https://demo-preview.example.test"],"AllowedMethods":["GET","HEAD","PUT"],"AllowedHeaders":["Content-Type"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":600}]
```

按瀏覽器真實 preflight 所需 header 逐項補足，不直接改 `*`；OPTIONS 由 CORS preflight 處理，不列成 R2 AllowedMethods。Server DELETE 不需要 browser CORS 授權。CORS 是瀏覽器限制，不能取代 JWT、物件歸屬及 RLS；signed URL 仍為持有者可用，截圖／logs 不可外流。[Cloudflare CORS](https://developers.cloudflare.com/r2/buckets/cors/)

替代：只用**staging Supabase** 的 private `trip-covers`／`trip-photos` buckets，小量合成物件，按 hotfix Storage guards 驗證（bucket 名稱可相同，project 不同即隔離）。額外任意 bucket 沒有自動授權；不套 `supabase/local-storage.sql` 重開 public。這只能驗 Supabase Storage 支線；現有 R2 presign／delete API 仍需 R2，**不能把 Storage 替代當成 R2 全流程已驗**。Supabase hosted Storage 的 CORS 不套用 R2 JSON；用精確 Preview 驗 SDK 行為與 RLS，無 bucket 級精確 CORS 控制時如實記限制，不宣稱已配置。需要嚴格 bucket CORS 的媒體驗收選 R2。

## 7. 真 Supabase RLS 整合驗收矩陣

依據 [API_SECURITY_MATRIX](../hotfix/API_SECURITY_MATRIX.md)、`tests/db/{hotfix-rls,storage-media,realtime-publication,phase1-membership,multi-currency,travel-bookings,baseline}.test.mjs`。這些現有測試是 PGlite／mock 證據；本文矩陣是**待 owner 執行的 real Supabase 驗收計畫**，沒有任何真 JWT PASS 宣稱。未核實的五表 default／約束、extension ACL／完整 services 仍帶 §2 的 UNVERIFIED 標籤。16 項真 staging 狀態與證據欄見 [驗收矩陣](STAGING_ACCEPTANCE_MATRIX.md)，本節保留較細的 actor 操作對照。

符號：`D`=拒絕（DB privilege 通常 SQLSTATE 42501；HTTP 依 route）；`0`=SELECT／UPDATE／DELETE 無可見列，不應誤判為 exception；`S`=只本人；`A/B`=只該組、其旅程與允許名冊；`ALL`=hotfix admin 的全範圍（含 NULL-group trips），仍不准 PIN；`C`=合成 fixture CRUD 成功；`R`=read；`M`=管理 RPC。每格必須展開到每張表、每種操作與 own／other／NULL-group，不能用一張表的成功代表整組。

### 7.1 S1 hotfix：actors 為列、表操作為欄

目標資料分屬 A、B 兩組，actor 沒有額外 shared 關係。`trip-only` 在 S1 定義為「已綁定、無群組」，尚無 Phase 1 participant 模型；owner 在 S1 **只按實際 hotfix admin 綁定**測，沒有獨立 owner bypass。

| Actor | T01 groups R/I/U/D | T02 group_members R/I/U/D | T03 trip_members R/I/U/D | T04 trips R/I/U/D | T05–T12 每表 R/I/U/D | T13 wish_places R/I/U/D |
|---|---|---|---|---|---|---|
| anon | D | D | D | D | D | D |
| invalid JWT | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 |
| expired JWT（不自動 refresh） | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 |
| authenticated unbound | 0/D/0/0 | 0/D/0/0 | 0/D/欄位限制/0 | 0/D/0/0 | 0/D/0/0 | 0/D/0/0 |
| member A | A/D/0/0 | A/D/0/0 | 可見名冊／僅本人安全欄位更新；I/D 禁止 | A/C/C/C；他組0、跨組I／搬移D | A/C/C/C；他組0、跨組I／搬移D | S/C/C/C；他人／NULL owner不可見 |
| member B | B/D/0/0 | B/D/0/0 | 同 A、換成 B | 同 A、換成 B | 同 A、換成 B | S/C/C/C |
| trip-only（Phase 1 前） | 0/D/0/0 | 0/D/0/0 | 本人安全欄位；無 A/B 名冊 | 0/D/0/0 | 0/D/0/0 | S/C/C/C |
| admin（有效且恰一綁定） | ALL/C/C/C | ALL/C/C/C | ALL 安全讀；安全寫／管理 M；PIN D | ALL/C/C/C | ALL/C/C/C | ALL/C/C/C（含 NULL owner） |
| owner | 與該帳號 S1 實際 role 相同；指定 admin fixture 時同上 | 同左 | 同左 | 同左 | 同左 | 同左 |

T05–T12 必須各開一欄／case 留證：`trip_itinerary`、`trip_accommodations`、`trip_photos`、`trip_member_ticket_status`（由 itinerary join 判斷）、`trip_expenses`、`trip_bucket_list`、`trip_memos`、`trip_journals`。`trip_photos` 另測合法 path／跨 trip key／legacy 保留／外部 URL；不能任意 retarget。`trip_members` 合法讀不要 `select *`；PIN/email 直接讀 D，role/user_id/email/PIN 直接更新 D，即使 admin 亦以核准 RPC 管理，不靠廣欄位 UPDATE。刪 trips 必須用無 child 的 disposable fixture，避免 FK error 混淆 RLS。

展開後的 child 表矩陣如下，每格順序均為 R/I/U/D：`AC`＝A 範圍 R/C/C/C、B 範圍 0/D/0/0、將 A 搬至 B 為 D；`BC` 反向；`Z`＝0/D/0/0；`JC`＝JWT 拒絕；`FULL`＝ALL/C/C/C。合法 CRUD 仍須符合欄位、FK、unique、media reference 等限制。

| Actor | T05 trip_itinerary | T06 trip_accommodations | T07 trip_photos | T08 trip_member_ticket_status | T09 trip_expenses | T10 trip_bucket_list | T11 trip_memos | T12 trip_journals |
|---|---|---|---|---|---|---|---|---|
| anon | D | D | D | D | D | D | D | D |
| invalid JWT | JC | JC | JC | JC | JC | JC | JC | JC |
| expired JWT | JC | JC | JC | JC | JC | JC | JC | JC |
| authenticated unbound | Z | Z | Z | Z | Z | Z | Z | Z |
| member A | AC | AC | AC | AC | AC | AC | AC | AC |
| member B | BC | BC | BC | BC | BC | BC | BC | BC |
| trip-only（S1） | Z | Z | Z | Z | Z | Z | Z | Z |
| admin | FULL | FULL | FULL | FULL | FULL | FULL | FULL | FULL |
| owner（S1 admin fixture） | FULL | FULL | FULL | FULL | FULL | FULL | FULL | FULL |

### 7.2 S1 RPC／Storage 欄位（每個 RPC 各一 case）

| Actor | H01–H07 read helpers | H08 app_claim_member_by_verified_email | H09 app_admin_update_member | H10 app_storage_media_allowed＋Storage SDK |
|---|---|---|---|---|
| anon | D | D | D | helper D；private objects 不可讀寫 |
| invalid／expired JWT（各自一列證據） | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕，不簽新 URL |
| unbound | false／NULL／空名冊 | 只有真正 verified Google＋唯一精確 email 才 CLAIMED；其餘回原因、不得綁定 | D | false／空清單；寫入拒絕 |
| member A | self／A；B 與 NULL trip=false | ALREADY_BOUND | D | 只 A 合法物件；cover destructive write 須物件 owner；legacy photos 禁 INSERT/UPDATE，DELETE 限 admin |
| member B | self／B；A 與 NULL trip=false | ALREADY_BOUND | D | 同上、換 B |
| trip-only（S1） | active=true，無 A/B trip access | ALREADY_BOUND | D | A/B objects=false／不可讀寫 |
| admin | active/admin=true；全範圍，名冊仍不回 PIN | ALREADY_BOUND | M；unique binding 衝突不得改壞資料 | 合法物件範圍；不能繞過 path／reference guards |
| owner | 按 S1 實際 role | 同上 | 僅 hotfix admin 可 M | 按實際 role |

H01–H07：`app_current_member_id`、`app_is_active_member`、`app_is_admin`、`app_member_group_ids`、`app_can_access_trip`、`app_can_read_member`、`app_list_members`。另獨立列 `app_photo_object_shared`：只接受 caller 有權的存在 photo，回是否共享的 boolean，不洩漏隱藏 photo rows；用合成跨 trip 共用 key 驗不誤刪。Trigger functions 不列為可直接呼叫 RPC，驗證無公開 EXECUTE／未知 SECURITY DEFINER bypass。

Read helpers 展開如下；H05 查 A/B/NULL-group 三個存在的合成 trip；H06 查本人／A／B 可見性；名冊用限欄 projection 檢查 email 遮蔽。H11 的 T/F 由 fixture 是否有其他原圖／縮圖別名引用決定。

| Actor | H01 current_member_id | H02 is_active_member | H03 is_admin | H04 member_group_ids | H05 can_access_trip A/B/NULL | H06 can_read_member | H07 list_members | H11 photo_object_shared（A photo） |
|---|---|---|---|---|---|---|---|---|
| anon | D | D | D | D | D | D | D | D |
| invalid JWT | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 |
| expired JWT | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 |
| unbound | NULL | false | false | 空 | F/F/F | 全 false | 空 | D |
| member A | 本人 demo ID | true | false | A | T/F/F | 本人／A true、B false | A 限欄 | fixture T/F |
| member B | 本人 demo ID | true | false | B | F/T/F | 本人／B true、A false | B 限欄 | D |
| trip-only（S1） | 本人 demo ID | true | false | 空 | F/F/F | 本人 true、其他 false | 本人限欄 | D |
| admin | 本人 demo ID | true | true | 實際所屬組（不自動全組） | T/T/T | 全 true | ALL 限欄 | fixture T/F |
| owner（S1 admin fixture） | 本人 demo ID | true | true | 實際所屬組 | T/T/T | 全 true | ALL 限欄 | fixture T/F |

Storage 按 `tests/db/storage-media.test.mjs` 展開 SELECT／upload／update／remove／createSignedUrl：A/B 正反、owner/non-owner、NULL owner legacy、跨組 ref、搬移、非 media buckets。**lockdown 未解除時包括 admin 都讀不到受保護物件**；解除後再按矩陣驗。Owner SQL catalog read 要核對 RLS、ACL、12 guards、reference triggers、default grants、sequence 不可 SELECT/UPDATE；這是人工 SQL 證據，不是 service-role API 代跑。

### 7.3 S1 八個 API handler（目標為 A trip）

| Actor | POST places/search | POST places/nearby | POST places/details | POST places/hours | POST places/import-list | POST photos/presign | POST photos/urls | DELETE photos/object |
|---|---|---|---|---|---|---|---|---|
| anon | 401 | 401 | 401 | 401 | 401 | 401 | 401 | 401 |
| invalid JWT | 401 | 401 | 401 | 401 | 401 | 401 | 401 | 401 |
| expired JWT | 401 | 401 | 401 | 401 | 401 | 401 | 401 | 401 |
| authenticated unbound | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 403 |
| member A | 200* | 200* | 200* | 200* | 200* | 200 | 200 | 200（disposable） |
| member B | 200* | 200* | 200* | 200* | 200* | 403 | 403 | 403 |
| trip-only（S1 已綁無群組） | 200* | 200* | 200* | 200* | 200* | 403 | 403 | 403 |
| admin | 200* | 200* | 200* | 200* | 200* | 200 | 200 | 200（disposable） |
| owner | 按 S1 實際 role | 同左 | 同左 | 同左 | 同左 | 同左 | 同左 | 同左 |

`*` 正常 body／同源／外部服務正常時的契約值；真 Google／公開 Maps 成功請求涉及額外網路／配額，**本次不執行**。後續要另得 owner 授權，未核准填 MANUAL PENDING／未執行，不用 mock 200 偽裝 real integration。拒絕路徑可 scripted，應在外部呼叫前停止；需 server 端合成計數證據，僅看 browser network 不足以證明 server 無 egress。Places 沒有 private trip scope，B 回 200 是預期。所有路由補 Origin／Referer 拒絕 403、缺／格式錯 token 401、合法 body 和不同組目標。照片 urls 要證明 foreign/missing rows 不回 key；刪除需共用引用保留與錯誤保留 row；presign 成功本身不證明 PUT 大小／MIME 真正被 SDK 接受。

### 7.4 S2／S3 權限必須換用 Phase 預期

Hotfix admin 的 ALL **不能帶入 Phase 1**。以下目標為 A 組「新建群組分享旅程」，member A 另設同行／非同行兩個 fixture，admin 是 A 組管理員且非同行，owner 未同行也未進維護模式。

| Actor | P1 groups／group_members／安全名冊 | P1 trips／T05–T12／trip_participants | P1 invitations／invite_applications／invitation_receipts／audit_logs／legacy_trip_access | P1 typed read／管理 RPC | P2 currency／travel 表與 view |
|---|---|---|---|---|---|
| anon | D | D | D | D | D |
| invalid／expired（分開測） | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 | JWT 拒絕 |
| authenticated unbound | 無名冊 | 不可見 | 只本人申請狀態 | 只核准的本人／邀請流程；不能自行入會 | 不可見 |
| member A 同行 | 只 A 安全名冊 | 受邀 trip 協作；主辦權限另測 | 不可直接讀 invitation digest／receipt；本人申請 | 只授權範圍，不能任命 admin | trip 帳務／行程按權限；票夾／私密只本人或明確受授權 |
| member A 非同行 | 只 A 安全名冊 | 只摘要／明確 share projection；不可共同帳務／私人票券／寫入 | 本人申請 | summaries/shared-content 限欄 | 不可 private；不可改同行資料 |
| member B 未受邀 | 只 B 名冊 | A trip 不可見 | 本人申請，不能審 A | A summary/content 不可見 | A 全拒絕 |
| trip-only participant | 無 A 群組名冊／其他 trip | 只受邀 trip 協作；不能建群組 trip | 本人申請／接受；不授群組權 | 僅自己 trip 允許介面 | 同行可讀寫範圍；私人仍本人／明確授權 |
| A group admin 非同行 | 只 A 管理 | 可按 visibility 看分享，私人 trip 不可見 | A 群組申請審核；不能全站列出，audit RPC 仍限 Owner | 可審 A、移普通成員；不能跨組／任命 admin | 無私人票券 bypass |
| owner 非同行 | 平台管理能力不等於名冊／旅程全讀 | 依本人關係；私人 trip 不可見 | 僅核准管理／稽核介面 | 可建群組／任命／停權；普通讀仍按關係 | 無私人票券 bypass；維護另驗 |

逐項來源與展開要求：

- **Phase 1 RPC**：`app_current_membership`、`app_trip_summaries`、`app_trip_shared_content`、`app_list_trip_participants`、`app_my_applications`、`app_list_invitations`、`app_list_invite_applications`、`app_list_audit_logs` 逐個驗只回允許欄位。寫入 RPC `app_create/preview/accept_invitation`（preview 雖不耗席仍須正確 caller）、approve/reject/batch/withdraw/revoke、group-admin/member-status/remove、participant add/remove、publish／visibility／legacy-group-edit 全部對應 `tests/db/phase1-membership.test.mjs` 的 A02–A11／R6／R7。內部 routines、raw tokens／email／audit 寫入不可外洩。`app_claim_member_by_verified_email` 在 Phase 1 應回 `INVITATION_REQUIRED`，不用 hotfix 自動 claim 預期。
- **Phase 1 情境**：規格 §1.2 甲乙丙丁戊己庚、私人／有限公開／群組分享、後入群、退出群組保留獨立同行、停權覆蓋、邀請三目標×三模式、最後一席競態與 group+trip 原子性、既有 UUID 綁定。Legacy co-edit 只限 migration snapshot，不能用來擴大新旅程權限；Owner 不可任意重開 legacy。這些對應測試逐 case 留證，不以 hotfix CRUD 代替。
- **Phase 2 每表操作欄**：`trip_fx_rates`、`trip_category_budgets` 及 `trips`／`trip_expenses` 新幣別欄位；`flight_segments`、`flight_segment_passengers`、`lodging_stays`、`lodging_stay_members`、`transport_segments`、`wallet_items`、`wallet_item_holders`、`booking_private_details`；`travel_preparation_status` view；`travel_can_read`／`travel_can_edit`／`travel_can_read_private`／`travel_ref_trip` helpers。依兩個 phase2 test files 逐表 CRUD、跨組參照、版本衝突、生命週期鎖寫；flight 明確 sharing 不擴大 wallet／ticket rows 或寫入權。Owner 一詞若指 booking 資料擁有者，不等於平台 Owner。
- **媒體／API stage gap**：S2 重新檢查所有八 route 是否使用 Phase 1 授權；未完成 uploader-only／organizer audit、trip-only caller、群組旁觀者媒體投影或 Storage batch B 時填 **BLOCKED**，不直接沿用 S1 HTTP 200 矩陣放寬權限。維護模式另驗人類重驗證、單目標、限時、預設唯讀、稽核；不讓 API／自動化繼承（規格 §2.2）。

### 7.5 如何 scripted、如何人工、證據格式

後續 owner 準備私有 acceptance runner，使用現有 `@supabase/supabase-js`，不修改既有 tests 的 local-only guard。本次僅提供下列 runner 核心示意，**尚未新增／執行遠端 runner**。每個 actor 的 staging 登入由 owner 在私有 profile 完成；JWT 僅由秘密注入／記憶體傳遞，不放 CLI argv、repo、公開 logs。invalid 用固定無效合成 token；expired 用 owner staging 真正到期 access token，關 auto-refresh，不能竄改 JWT 假裝真 expired。

```js
import { createClient } from '@supabase/supabase-js';

// Operator runner calls this with explicit private inputs, never process.env fallback.
// cases: one per table/RPC/actor; run() returns { error, count } only.
async function collectReadEvidence({ url, publicKey, jwt, expectedHost, forbiddenHosts, actor, cases }) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.hostname !== expectedHost
      || forbiddenHosts.includes(target.hostname) || target.username || target.password
      || target.port || target.pathname !== '/' || target.search || target.hash) throw new Error('TARGET_FAIL');
  const client = createClient(url, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: jwt ? { Authorization: `Bearer ${jwt}` } : {} },
  });
  for (const entry of cases) {
    try {
      // entry.run allowlist contains only HEAD/count SELECT or reviewed read RPCs.
      const { error, count } = await entry.run(client);
      const pass = entry.matches({ code: error?.code ?? null, count });
      console.log(JSON.stringify({ actor, operation: entry.name, result: pass ? 'PASS' : 'FAIL',
        count: count ?? null, code: error?.code ?? null }));
    } catch { console.log(JSON.stringify({ actor, operation: entry.name, result: 'FAIL' })); }
  }
}
// Example case.run: c => c.from('trips').select('id', { count: 'exact', head: true })
// Read RPCs: use reviewed function + allowed projections; never console.log(data/error).
```

Owner 後續先跑 helper 與固定 staging host allowlist，再以獨立 `node /operator-private/staging-acceptance.mjs` 啟動受審 runner；不使用 `npm run test:db` 指向雲端。案例 IDs 是合成 fixture；runner 的 actor／operation labels 必須固定，不帶 email／UID。HTTP route 可用同一 actor 的 Bearer token、精確 Origin、合成 body 呼叫指定 Preview host，禁止任意 URL。無 Deployment Protection cookie 時可能先到 Vercel gate，不能把該 401/403 誤當 app 拒絕；先 owner 授權存取，採有 gate session 的 browser 或平台正式支援的私有 automation access，不能公開 bypass token。

| 驗收類型 | 執行方式 | 留證／限制 |
|---|---|---|
| 表／read RPC、private Storage list、photos/urls、拒絕路徑 | **可 scripted**，supabase-js＋每 actor JWT；read-only 預設，HEAD/count 或限欄結果只在記憶體比對 | 每格 actor、table/RPC/route、操作、預期、HTTP／SQLSTATE、count、PASS/FAIL；不印 rows、messages、signed URLs |
| CRUD／claim／邀請／管理 RPC／照片 DELETE／PUT | **可 scripted 但會寫 staging**；另開 disposable 合成 fixture 模式，逐 case 對照預期，finally 清理＋重驗 counts | Supabase REST 每次請求獨立交易，不能承諾用 client rollback 包住；真 DB SQL savepoint 探針由 owner 按原 runbook 執行並 ROLLBACK。只回傳摘要，不代表操作唯讀 |
| Google OAuth／Vercel protection／scope／session refresh | **人工必做**；owner 額外帳號、多 browser profiles／手機 | 回跳 hostname 代號、角色、時間與結果；不附真帳號、URL hash、HAR |
| Realtime 既存／重連與跨組拒絕 | 後續可 scripted websocket＋人工 catalog 核對 | 僅事件數／操作代號；PGlite 不能替代真 WAL delivery |
| Google Places／公開 Maps 成功、R2 真 PUT／GET／DELETE、CORS／大小／MIME | 後續獲 owner 網路／費用授權後 scripted＋browser | 外部 request counts、size／type 是否符合；拒絕時未觸外部服務的證據；未執行標 PENDING |
| 無法由角色 JWT 核對的 grants／publication／storage metadata ACL | Owner 私有 SQL Editor 唯讀 inventory／rollback probes | aggregates、policy／function 名稱及 PASS/FAIL；不以 postgres 成功取代 caller 驗收 |

每批保存：日期／UTC、操作者代號、candidate SHA、SQL checksums／順序、S1/S2/S3/S4 stage、host allowlist／denylist PASS、fixture 版本、矩陣 case IDs、預期與實得、失敗與清理結果。公開報告只含角色代號、counts、SQLSTATE、PASS/FAIL/PENDING/BLOCKED，私有證據同樣不留 token。所有正例先確定 fixture 存在且可讀，再測負例；`200 []` 不足以單獨證明隔離。任何負例取得資料或正例失敗就停止該 stage、staging API OFF、媒體先 relock，不改測試求綠。

## 8. 資源與可能費用

以下為 **2026-12-25 官網查核、USD／未含稅與匯率**，非報價；owner 帳號方案、剩餘額度、Google SKU／用量未知，不操作 billing。小量 synthetic 計畫目標增量 $0，但不能保證同帳號／組織共用額度下零成本。

| 平台 | 需求／已核價格 | 不確定／費用風險 |
|---|---|---|
| Supabase Free | 1 額外 project；§1 額度內 $0；會閒置暫停 | 同組織資源競用可能影響可用量；Free 不作 production SLA 承諾 |
| Supabase 升級備案 | Pro 從 $25/月；第一 project included，額外從 $10/月 | 組織級升級會涵蓋該組織所有 project；compute／add-ons／超額另計，若 production 同組織則不能稱無 billing 影響，須另案 |
| Cloudflare R2 Standard | 每月 10 GB-month、Class A 100 萬、Class B 1,000 萬 free；Internet egress $0 | free tier 不適用 Infrequent Access、不是每 bucket 重新給。Class A 超額 $4.50/百萬、B $0.36/百萬；account 原有用量未知 |
| R2 儲存單價 | 2026-12-25 既有 PAYG Standard $0.015/GB-month；官網已公告新訂／重訂自 2027-01-01 起 $0.0185，既有訂閱自 2027-03-15 調至該價 | 實際 subscription 生效日、合約價以 Dashboard 為準；不要只引用價格表的未來數字當今天價格。此計畫不用 IA，避免最低保存期／retrieval 費 |
| Vercel Preview | 既有 project 的 Preview，Hobby 若符合資格及額度可 $0；Vercel Authentication 各方案無額外費 | 既有 plan 未查；build／函式／傳輸用量、其他 Protection 類型可能計費，不為 staging 升級 |
| Google OAuth／Maps | 僅登入 scopes，不新增 Places 成功呼叫作本次必要條件 | OAuth 設定與 Maps 計費分開；Places／Maps 使用專用 key、警示，由 owner 另核 SKU／預算，不承諾 $0 |
| 本機 | 現有 Node＋相依套件；小型 fixture／純函式測試 | 不安裝套件、不啟動 Docker／build／e2e，避免共享機器負荷 |

來源：[Supabase pricing](https://supabase.com/pricing)、[billing](https://supabase.com/docs/guides/platform/billing-on-supabase)、[R2 pricing／調價公告](https://developers.cloudflare.com/r2/pricing/)、[Vercel pricing](https://vercel.com/pricing)、[Hobby features](https://vercel.com/docs/plans/hobby)、[Vercel access control](https://vercel.com/docs/security/access-control)。費用警示不改為產品每人／每趟硬配額（規格 §2.2）。

## 9. 暫停、刪除及清理

1. Owner 先停止 staging 測試、排程／deploy hooks，保存無敏感矩陣摘要；如需日後重建保留合成 fixture 版本及 SQL 順序即可。確認操作表 target 是 staging，不以名稱單獨判斷。
2. Vercel：停止該 branch 的後續 Preview 建置；刪除**該 Preview branch scope** 的 staging env vars、aliases／相關 deployments（依平台支援），保留 Production／其他 branch 設定。只刪變數不會改變舊 bundle／部署，必須撤下仍可連線的 staging deployments。撤除私有 automation access／分享權限，刪本機暫存輸入，關閉所有 test profiles sessions。
3. Staging Supabase：移除 Preview Redirect URLs／Site URL 的 staging 關聯；刪除或停用 staging provider／sessions。若暫停，先撤外部入口並保存重新配置清單；不能指望 pause 自動撤回已簽 URL／已下載副本。
4. Google：共用 client **只移除新增的 staging callback／JS origin**，保留正式 URI、client secret、publishing status。獨立 staging client 可刪除；同 Cloud project 不可刪共用 consent 或整個 production Cloud project。若有 staging 額外 scope grants，owner 於測試帳號撤銷它們。
5. R2：停用 staging token；只清空 staging bucket 的合成 objects、縮圖與未完成 multipart uploads，核對為零後刪 `trip-photos-staging` 與其 CORS。勿刪共用 account／正式 bucket。Supabase Storage 替代則清空 staging project 的 buckets；刪整個 staging project 會連同該 project 資源銷毀。
6. **Pause**：Free 可人工 pause；不計 active project 限額，可供短期保留。2026-12-25 查核的官方文件說 paused project 可在 **1 年內恢復**（不是沿用舊版 90 日說法）；超過期限不保證原地恢復，因此 pause 不是永久備份。重啟前重驗 keys、SQL stage、精確 redirect、private buckets 和 actor 矩陣，不為喚醒建立自動流量。[Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)、[Free pause FAQ](https://supabase.com/pricing)
7. **Delete**：不再需要時由 owner 在 staging Project Settings 的刪除流程再次核對 ref，確認無真資料、無其他環境使用後才刪；不可逆，不當成本次 agent 的授權。刪 project 不等於取消組織 subscription，若曾付費須另核 billing／add-ons。[Delete project](https://supabase.com/docs/guides/platform/delete-project)

殘留計費：Free project 暫停本身無 subscription fee，但同組織其他服務、R2 未刪物件／先前累計 GB-month／requests、Vercel 既有 subscription／已用量、Maps 先前請求仍可能計費。**付費組織中的 project 目前不能直接 pause**；官方路徑是先移至 Free 組織再暫停，受 transfer checks／Free 名額限制且會移除部分 add-ons／設定，屬另一個需審查的操作，不在本次計畫自動執行。轉出／刪 staging 不取消原組織訂閱，原組織仍付 plan fee；以當日帳單確認。[付費 project 暫停／計費規則](https://supabase.com/docs/guides/platform/project-transfer/pause-project) Pause／delete 不退款既有用量，不刪本機已下載副本。清理驗證：Preview 舊 URL 不再提供 staging app、staging token 已撤、staging bucket 空／不存在、Google 無 staging callback、Production 設定與 domain 指向保持原狀；公開只記 PASS/FAIL。

## 10. Owner 行動清單

本表皆為**後續尚未執行**；「production impact=none expected」指預期不改正式資料／流量，仍須注意共用設定與額度，不是已證實零風險。

| 狀態 | 平台 | 目的 | 步驟 | 費用 | Production impact | 驗證 |
|---|---|---|---|---|---|---|
| 待辦 | Supabase account | 確認 A 可行 | 私下核對跨組織 active Free project 名額、組織額度 | $0 查核 | none expected | production 1＋staging 可新增；不 pause production |
| 待辦 | Supabase staging | 建隔離服務 | pause PersonalOS 後新建 Trip Record Staging／Free／ap-southeast-1、新密碼／keys、API OFF、private buckets | 額度內 $0 | none expected；共用組織額度須確認 | ref 與正式不同、無正式資料／key |
| 待辦 | 本機／coordinator | 防止 target 混用 | 配置各 scope inventory，Vercel Build Command 加 verify:deploy-env | $0 | none expected | names-only PASS、denylist／allowlist 負例拒絕；gate 未接通不能宣稱完成 |
| 待辦 | Staging SQL | 初始化安全基線 | §2.2 manifest A→B→seed→health→caller smoke；00300 cleanup 獨立決定 | Free 額度內 | none expected | checksums、caller gates、矩陣無越權、schema UNVERIFIED 標籤保留 |
| 待辦 | Google Cloud／Supabase Auth | 獨立登入 | 獨立 staging test client；URL allowlist 精確；僅 login scopes | 不新增付費 API | none expected；共用 client 有 allowlist 配置變更 | 舊正式 URI 保留；staging 回跳同 Preview；owner 額外帳號 |
| 待辦 | Vercel | 受保護 Preview | 選非 Production Branch，Preview＋該 branch env，保留 Production，先 gate 再候選部署 | 依既有方案／額度，未定 | none expected | Environment=Preview、SHA、Protection、Production domain 未變 |
| 待辦 | R2 或 staging Storage | 合成媒體 | 私有獨立 bucket／token、精確 CORS、小量合成物件 | free tier 餘額內目標 $0 | none expected；account 額度共用 | 原圖／縮圖／歸屬與 CORS，未碰正式 bucket |
| 待辦 | Staging Auth／API | 真服務驗收 | §7 逐 actor／table／RPC／route；OAuth 人工；write disposable 模式另核准 | 用量可能計費 | none expected | 無敏感結果、正反案例、cleanup counts；未跑填 PENDING |
| 待辦 | Staging Phase drafts | 後續功能 | S1 留證→S2→S3，S4 ledger draft；逐批 SQL／測試與 rollback | 額度／用量待核 | none expected | 不混用 hotfix ALL 權限；Phase 3 受限 draft／真 staging 未驗如實保留 |
| 待辦 | 全平台 staging | 收尾 | §9 撤 Preview／redirect／client／tokens、清 bucket、pause 或 delete | 已用量仍可出帳 | none expected | 各入口關閉、正式設定未動、帳單與殘留資源核對 |

## 11. 本次交付界線與待辦

新增 layered manifests／generated snapshots、staging init/reset/seed/health scripts、deployment guard 與三份操作矩陣；延伸既有 runbook 與 staging-env-check，保留其他 worker reconcile／backup 修改。檢查結果記於 [本機交付報告](STAGING_IMPLEMENTATION_REPORT.md)，所有雲端狀態仍 Not Tested／Blocked。

Owner 後續：pause PersonalOS、建立指定 Free project、私下注入 refs／keys、設定 branch-scoped Preview vars／Protection／Build Command、獨立 test OAuth client、staging R2 bucket/token、在 hotfix branch 核准 SHA 做 S1 驗收，再獨立驗 Phase drafts。尚未完成：真服務 caller／UUID ACL／Realtime／Storage gates、Phase 1 media batch B、Phase 3 真服務／完整匯入範圍。這些不能被本機 PGlite PASS 取代。
