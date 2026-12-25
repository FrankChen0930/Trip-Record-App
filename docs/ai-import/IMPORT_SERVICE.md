# 共用 ImportService — Phase 3 本機交付

狀態：**IMPLEMENTED / LOCALLY TESTED；NOT integration tested**。合成資料、記憶體 adapter、PGlite 與離線 MOCK 瀏覽器驗證分開記錄；不代表正式 Supabase、R2、Google 或 MCP 已串接。Data API 維持關閉，未對運行中服務套用 SQL、部署或更動 production。功能旗標 `NEXT_PUBLIC_FEATURE_AI_IMPORT` 預設為 off。

## 2026-12-26：本機合成資料庫 adapter

本節優先於下方原型 SQL／MOCK 歷史紀錄。新增 `SupabaseImportRepository`／`SupabaseImportAuthorizer`，仍由既有 ImportService 規劃、分類及確認。只有 `NEXT_PUBLIC_FEATURE_AI_IMPORT=1` **且** `localAuthEnabled` 的 loopback／非部署 guard 通過時使用真 adapter；其餘保留 MOCK，旗標 off 則無入口。本機模式驗證失敗會拒絕，不會退回 MOCK。頁面明列「本機合成資料庫」或「模擬模式」。

server actions 由瀏覽器 session 傳入 access token，透過 `requireMember` 的 `getUser(token)` 驗證，再建立既有 request context、執行 `authorizeTripAction(...,'ai_add')`。RPC client 只帶使用者 JWT 與 anon key；不使用 service role，不記錄 token。JSON 檔案不能指定 actor。預覽內的 actor 綁定僅供比對；寫入、來源作者及批次擁有者一律由資料庫 `auth.uid()`／`app_current_member_id()` 決定。

| 支援種類 | 本機映射 |
|---|---|
| candidate／place | `trip_bucket_list` 候選；同批 place_ref 映射到同一候選，保留逐項 committed ID |
| FILL_BLANKS | 可靠地圖／官方識別配對；只補 NULL，完整 snapshot CAS；已清空、零、false、N/A、既有差異保留並呈現衝突 |
| note／guide／checklist | 作者的 `trip_memos`；原契約 payload 保存於 import_data，done 映射 is_checked |
| plan_draft | `trip_plans`，保留 description 等原 payload，受三方案上限約束 |
| itinerary | 明確的非 active 方案，或自動建立非 active 草稿；不切換 active_plan_id，不改正式行程 |
| 其他全部 kinds | `REJECTED`，UI 顯示「尚未支援此種類（not supported yet）」；不悄悄略過 |

候選 legacy 欄位對應 title／address／note／link／lat／lng／place_id／price；其他契約欄位保存在 import_data。分類 `lodging`／`emergency_medical` 對應本機 `accommodation`／`medical`。外幣預估保留幣別，不把數字當旅程本位幣價格。來源獨立保存至 `import_sources`，RLS 限 active 同行者，personal 來源只有作者可讀，group 來源限作者或旅程所屬群組成員；不將私人來源嵌入共享候選。收據與候選詳情均顯示來源。清單／participants 容器尚未開放匯入 scope，非空 ID 會明確拒絕；原 payload 仍保存，沒有執行這些關係的副作用。

### SQL、停用開關與交易

新增 `supabase/phase3/20261226000500_import_adapter.sql`，接在 `20261226000400_import_batches.sql` 後。新 SQL 撤銷舊 `app_apply_import`／`app_undo_import` 的 authenticated 執行權限，關閉原型旁路。既有 Phase 1／2／3 已審查 forward SQL 未修改。`staging/reset.sql` 另補新私有 schema／角色的合成測試重建清理。

`app_import.state.enabled` 預設 **false**，沒有公開 setter；一般 caller／adapter writer 都不能修改。只有 `scripts/local/local-start.mjs` 在 layer C 完整套用 manifest 與本機媒體 SQL 後啟用。直接套 upgrade manifest 仍保持關閉，包含 production 誤套情境。既有 local ready plan 與新 manifest 不符時仍會拒絕 resume，依 runbook 由 owner 明確重建；本輪沒有執行 start／reset。

公開 RPC：`app_import_access`、`app_import_read`、`app_import_prepare`、`app_import_preview`、`app_import_apply`、`app_import_history`、`app_import_undo`。每次都先鎖 trip row，再重驗 active member、同行角色、可寫 lifecycle、legacy_eligible fence、Phase 1 全域開關、maintenance lock 與 import kill switch；replay、history、undo 也相同。成員／同行資格與停用 state 加共享鎖，配合 parent lock 序列化交易。所有公開 RPC 使用空 search_path、撤銷 public／anon 執行權，專用 NOLOGIN／NOSUPERUSER／NOBYPASSRLS writer 不繼承 authenticated；專用 RLS policy 不擴大一般客戶端的權限。

預覽 hash 與完整 snapshot 先保存於私有 previews，一小時有效；每 actor／trip 最多 32 個，過期可清除。apply 核對原預覽與 CAS snapshot，並在同一交易寫入 business rows、逐項 committed、來源、before／written 快照及收據。唯一 `(auth.uid(),trip,request_id)` 配合 trip lock 序列化 retry，完整 JSONB request 必須相等。成功 hash 重播回傳保存收據；零寫入計畫不封死後續確認。新預覽只確認尚未成功項目（重新開啟頁面後，貼上同一份 request_id／原 JSON 即可繼續）；跨程序重新建立 repository 仍可讀 history／undo。業務列版本包含 edit-and-restore，避免相同值掩蓋 stale preview。

候選 field-state trigger 記錄 non-null → NULL 的 cleared，既有列沒有 metadata 的 NULL 視為 unknown，需確認才能補。新列的 NULL 標為 missing；直接客戶端不能改 metadata。undo 還原原值及原 field state，仍推進版本。trigger 排在既有 lifecycle guard 之後，保留封存後取消公開的原有行為。

undo 先移除可撤銷子項，再處理候選與方案；只有仍等於 written snapshot 的列能刪除／還原。後續修改、投票、清單、他人私註、行程安排、心得／參與引用、active 方案與方案快照都會保護並回報原因；保護子項也保護其父列。專用 writer 與一般 authenticated 使用不同 RLS 路徑，因此可撤銷自己的候選而不放寬既有 candidate delete guard。重複 undo 回 noop；已撤銷項目不重新套用。

rollback 檔將 kill switch 關閉並撤銷新 RPC 權限，保留 business rows、來源、ledger 與 metadata，不重新開啟原型 RPC。generator 已將 forward／rollback 與 SHA256 納入 upgrade manifest；local policy fingerprints 由離線 PGlite generator 更新。

### UI 與驗證層級

上傳／貼上 → 六類預覽與逐欄差異 → 確認 → 收據與來源 → 歷史查看收據 → 撤銷，沿用既有元件、tokens 與手機單欄。部分匯入後可「重新預覽待處理項目」，需新確認；舊 hash 重播不補選其他項目。MOCK 原有 e2e 的文字與 action 名稱保留。本輪依指示跳過 e2e，由 coordinator 執行，未宣稱手機實機／瀏覽器驗收。

離線測試新增 fake-client adapter 案例及 `tests/db/import-adapter.test.mjs`，覆蓋預設停用、anon／outsider／foreign trip、身份撤銷、archived／legacy／maintenance／全域開關、交易 rollback、replay／內容衝突、部分確認、來源 RLS、NULL metadata、CAS、非 active 草稿與方案上限、撤銷保護及 fail-closed rollback。PGlite 是單連線的 PostgreSQL 引擎測試，不能證明真 Postgres 的兩連線競態或 Supabase 服務行為。

新增整合腳本：

```bash
node --experimental-strip-types scripts/local/verify-import.mjs --layer c
```

只供**已啟動並 seed 的本機 C**。重用 common 的精確 loopback status／request、seed-data 的合成帳號與 0600 credentials helper，以真 GoTrue login／getUser 與使用者 JWT PostgREST 驗證 apply、並行 replay、內容衝突、stale preview、revoke、history、undo。建立唯一名稱的合成旅程，保留該次收據供重啟檢查，只登出自身 sessions，不啟動 Docker、不套 SQL、不操作遠端服務。本輪 Docker 不可用，**此腳本未執行**；實際 PostgREST schema cache、GoTrue、權限角色安裝、兩連線 retry 及重啟持久化仍待驗收。

### 本輪最終驗證結果（2026-12-26）

| 命令 | 實際結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx eslint .` | exit 0；0 errors／5 個既有 no-img-element warnings |
| `npm test` | exit 0；76 個測試檔通過，0 failed／0 skipped |
| `npm run test:db` | exit 0；202 passed，0 failed／0 skipped；含新增 adapter 14 項分組案例 |
| `npm run test:scripts` | exit 0；161 passed，0 failed／0 skipped |
| `git diff --check` | exit 0 |
| upgrade forward／rollback SHA256、local B/C policy generator | 全部通過；23 個 forward／4 個 rollback hashes 已核對 |
| E2E | 依指示跳過，交由 coordinator |
| `scripts/local/verify-import.mjs` | 未執行；本輪 Docker 不可用 |

scripts 首輪在沙箱遇到 `spawnSync EPERM`，另有新增 manifest 項目的舊計數斷言未同步；修正計數並在允許本機子程序的環境重跑上述完整命令後通過。曾由新增 revision trigger 造成的封存取消公開相容問題已在新 SQL 調整 trigger 順序，完整既有資料庫矩陣亦通過；未修改既有 Phase 1／2 forward SQL。沒有啟動 Docker、執行真服務 SQL、接觸遠端服務、讀取真實環境／憑證／備份或提交推送。MOCK e2e selector 保留不等於本輪已執行 e2e。

### 本輪檔案範圍

手寫實作／測試／文件：

```text
lib/import/supabase.ts
lib/import/supabase.test.ts
lib/import/service.ts
lib/import/service.test.ts
lib/domain/import-contract.ts
lib/featureFlags.ts
app/trip/[id]/import/actions.ts
app/trip/[id]/import/page.tsx
features/import/ImportPage.tsx
features/import/CandidateSources.tsx
features/plan/PretripPanel.tsx
supabase/phase3/20261226000500_import_adapter.sql
supabase/phase3/20261226000500_import_adapter.rollback.sql
supabase/staging/reset.sql （僅新增 app_import schema／role 重建清理）
scripts/local/local-start.mjs
scripts/local/seed-data.mjs
scripts/local/local.test.mjs
scripts/local/verify-import.mjs
scripts/staging/generate-layers.mjs
scripts/staging/staging.test.ts
tests/db/import-adapter.test.mjs
tests/db/staging-layers.test.mjs
docs/ai-import/IMPORT_SERVICE.md
docs/ops/LOCAL_SUPABASE_RUNBOOK.md
```

generator 輸出為 `supabase/staging/{upgrade,hotfix_baseline,legacy_baseline,provenance}.json`、`supabase/staging/snapshots/hotfix/storage_media_relock.sql` 與 `scripts/local/policies-c.json`。快照／既有 baseline hashes 依工作樹中另有的 Storage 修正產生，沒有手改舊 forward SQL。執行期間外部出現的 Storage／Playwright／local verification 變更保留，沒有歸入本次手寫匯入實作，也未 commit／push。

## 架構及入口

`lib/import/service.ts` 是與框架無關的 orchestration；直接呼叫既有 `lib/domain/import-contract.ts` 的 `parseImport`／`planImport`／`planMerge`／`makePreview`。不另造 Schema、敏感欄位表、空白定義或正式種類清單。CLI `scripts/import/validate-import.mjs` 維持使用同一驗證器；後續 MCP／CSV／Excel adapter 應先轉成同一 1.0 契約，再呼叫本服務。尚未把既有 CSV／Excel 寫入入口換成此服務，亦未開放 MCP。

契約 JSON 的 `mode: "preview"` 對應產品的 **preview_then_apply**；保留既有名稱與相容性，不增第二種 wire value。契約目前實際列出 **17** 個 kinds（以 `importKinds` 為準）。`atomic` 是可信呼叫端的服務選項，不從檔案取得。來源、操作身分與執行權限分開；檔案沒有 actor 欄位。

| Port | 責任與必要保證 |
|---|---|
| ImportAuthorizer | 從已驗證工作階段取得 actor，重新解析旅程資格、狀態、欄位及 nested scopes；讀取、preview、apply、history、undo、replay 都必須重驗。禁止把檔案角色、Owner 身分或維護模式當額外權限 |
| ImportRepository.read | 取得目前版本、可靠的地點識別及 FieldCell 狀態；只給有權比對的資料，records 可提供相同種類／內容／來源的獨立項目作 no-op 比對 |
| ImportRepository.apply | 單一交易內 CAS 預覽版本、檢查 `(actor,target,request_id)` 唯一及內容相等、按 client_ref 寫入並保存收據。並行 retry 回傳同一 receipt；任何失敗整批 rollback |
| ImportRepository.undo | 鎖住本批異動與目前引用，保護已編輯／排程／引用／心得／付款的內容；只撤銷尚等於本批寫入值的新增與補空 |
| Clock / IdGenerator | 可替換時間與唯一批次 ID，測試固定且不需真服務 |

`InMemoryImportRepository`、`MockImportAuthorizer` **僅是 MOCK**。頁面透過 server actions 使用同一服務，HttpOnly 隨機 cookie 隔離 MOCK workspace；該 cookie **不是正式驗證身分**。每旅程一個 volatile repository，最多 50 個工作區；滿額拒絕新工作區。cookie 一小時到期，伺服器另有不可滑動的一小時 TTL；每次存取及每分鐘清理過期工作區，重啟／到期即失去歷史。沒有宣稱真實持久化。正式 adapter 必須改由 verified session resolver 供應 actor；目前 UI 的任何結果都不得接上正式資料。

## 分類與規格對照

| 類別 | 行為 | 規格 |
|---|---|---|
| NEW | 明確目標的安全新增；獨立關聯不因同地點在別清單存在就消失 | §6.1 自主權 B、§6.3 |
| FILL_BLANKS | 可靠 map ID／官方分店識別配對，只補允許空欄，保存來源；零、false、已清空、N/A、locked 都保護 | §6.1 重複 B、§6.3、C03 |
| DUPLICATE | 同地點相同欄位，或獨立項目的同 kind／payload／sources，no-op；batch-local ref 文字不當跨批身分 | §6.4、C04 |
| CONFLICT | 既有非空差異、同名／相近地址、歧義／不同分店；即使確認也不自動覆寫，保留待人工處理 | §6.1 重複 B、§6.3 |
| REQUIRES_CONFIRMATION | 正式行程、航班、住宿、預約、交通、預估費用、分類預算、旅程設定；或模式／相依群要求等待 | §6.3 表、現行 1.0 planner |
| REJECTED | 越權 nested scope、非獨立授權個人偏好等。未知 kind、刪除、權限／成員／維護、實支、造訪、敏感欄位由既有 validator 在 parse 階段拒絕，回傳 JSON path，整份不進 planner | §6.3 禁止操作、§6.4 |

`writeNowRefs` 與 `confirmableRefs` 都由同一 planner 產出，不由 UI 猜測；相依群不能部分成功。穩定存在的拒絕列不會讓獨立合法列永遠無法確認；權限變更仍由 preview 的 resolved targets 及重新驗權阻擋。整批 atomic 在確認前零寫入；確認後仍有 pending／rejected 或少選項目就零寫入並回錯誤。

direct／mixed 的 `apply` 未附確認時只寫安全 operations；preview 模式等待確認。頁面為方便使用者審查，三模式都先呈現預覽與確認對話框；不會在按「驗證並預覽」時寫入。確認限 actor、target、內容、舊資料版本、逐項差異、atomic、可寫清單形成的 SHA-256 plan hash；每次 apply 都重算。失效必須重新預覽，hash 不提供後續無限授權。選項屬本次提交範圍；已執行的 plan hash 重送只回傳已儲存的最新收據，不再寫入。

receipt 保存批次、輸入分類計數（合計等於輸入）、實際 created／updated IDs、pending、時間與警告。分類是預覽統計，實際寫入另列；例如待確認項經確認新增後，其預覽分類仍是待確認。相同 request_id 不同內容拒絕。收據逐項保存 `committed`（client_ref → target ID）及成功的 `appliedHashes`；同 plan 重播只回傳既有收據。原 request_id 的 pending／可重試項目可重新預覽，以新的 hash 明確確認；只執行尚未成功的列，同一交易更新累計 created／updated IDs、pending 及撤銷快照。零寫入 preview 收據不會封鎖之後的確認。已成功或已 undo 的列不再建立；未選取的相依項若已成功，引用其已儲存 ID。不得把舊 hash 當後續確認。

## 來源與撤銷

每項 sources 原樣帶到 operation／repository，包含 obtained_on、last_verified_on、checked_on、visibility、field、status 及引用；UI 顯示「未知」而不把 checked_on 當商家公告或成功查證日。未查證／AI 推估顯示警告。備註及來源中的指令只存成文字，不能改 mode／actor／target／scope（§6.2–6.4）。

撤銷沿用 `planUndo`，保護後續編輯、排程、心得、引用與付款。MOCK 可用 `edit`／`markUsage` 模擬後續工作；保護整列而非強行回復部分欄，重複撤銷 no-op。補空保留原 FieldCell metadata，撤銷還原原值及狀態。真正 repository 必須在交易內重讀所有引用，不能信任 UI 提供的旗標（§6.1 復原 C、§6.5、C06）。

## 原型 DRAFT 交易 SQL 歷史紀錄：由上方 adapter 取代

`supabase/phase3/20261226000400_import_batches.sql` **DRAFT，禁止直接部署**。先依 hotfix security baseline，再依 phase-1 membership helpers；不能把本機 baseline 當正式 verified schema。`trips`、`trip_members`、候選池、正式行程等皆有 production fingerprint **DIFF**，見 `docs/database/SCHEMA.md`。尚無真 PostgreSQL／Supabase integration 測試。

apply／undo 為 `SECURITY DEFINER SET search_path=''`，由專用 `app_import_writer`（NOLOGIN／NOSUPERUSER／NOBYPASSRLS）持有；此角色繼承 authenticated，只有 ledger 額外 INSERT／UPDATE 權限，不擁有 target tables。一般 authenticated 對 ledger 僅 SELECT，INSERT／UPDATE／DELETE 均撤銷，不能修改 content／receipt／before_row／written_row／undone。目標資料仍經 authenticated 的 table grants 與 RLS；RPC 明確重查 auth.uid()、active mapped member、旅程 organizer／participant。undo 額外核對 batch actor、trip 及 memo member。advisory transaction lock＋unique(actor,target,request_id) 序列化並行 retry；保存完整 JSONB operations 比對，異動與 item receipt 同交易。`(batch_id,client_ref)` 防同批重複。receipt 的 actor 預設 auth.uid 並由 RLS 約束，非同行者即使 Owner 也拒絕。undo RPC 重新比較完整 row，已修改列回報 not_undone。完整 operations 連 sources 留在不可由客戶端修改的 batch content。`p_selection` 僅挑本次執行列，`p_plan` 標識本次計畫；三參數舊呼叫仍支援完整直接新增。部分提交時 content 維持完整、不變，`(batch_id,client_ref)` 保存成功狀態；新計畫僅補未成功列，累計收據同交易更新。零寫入計畫使用固定長度 last_plan，成功計畫列表只隨新增成功列成長，重播不寫目標。這是 memo subset 的分次選取測試，不代表正式 settings 已可由 SQL 寫入。

**目前 SQL executable subset 僅 note／guide／checklist → 本人 trip_memos 的新增**，不放寬 phase-1 本人 memo policy，也不聲稱這些是共享筆記。`trip_memos` 欄位 fingerprint MATCH，但其 trip/member FK 依然依賴 DIFF 表。SQL 只寫文字，checklist done 不帶入；完整 UI MOCK 支援完整契約，兩者並未接通。

以下仍是 integration gaps，不能透過任意 JSON／table RPC 繞過：

- 正式 DB repository 與 verified actor/session authorizer 尚未接通；DRAFT RPC 不是完整契約的通用 writer。
- 既有 memos 沒有明確 missing／cleared／locked metadata，因此 SQL **所有 fill 都拒絕**（FIELD_STATE_UNVERIFIED_FILL_DISABLED）；記憶體 adapter 有完整 FieldCell 可測補空／撤銷。
- 航班／住宿／交通、預算／settings、地點／候選／收藏／方案等都待各自 schema reconciliation、版本鎖、授權與欄位映射。SQL 不接收這些種類。
- 跨資料表引用、重要欄位版本、正式方案快照、共享 place 的寫入資格、撤銷前引用檢查與 APP 人類確認的持久儲存仍待正式 adapter；RPC 目前只接受低影響 memo operations。
- ledger 直接 DML 已收斂至專用受控 writer；正式 exposure 前仍需驗證託管環境角色授權、API schema、真 JWT／RLS 與多 session 行為。此 DRAFT 不適合直接公開為 MCP／Data API。
- 既有 CSV／Excel 入口尚未導向此服務。MCP 應只包這些 ports，不另寫 validator 或任意 SQL 工具。

rollback 移除 RPC／batch tables／專用 writer role 及其 grants，不刪目標 memo；應先依當前權限安全 undo，另保存必要歷史後才審查 rollback。

## 本機驗證

測試使用 node test runner、PGlite、離線 Playwright snapshot；合成韓國範例逐筆通過服務（fixture 明確指定 demo target，不推測目標）。涵蓋分類、空白語意、同 ID 異內容、並行重試、撤權重試、預覽失效、選項相依、atomic、注入文字、來源保留、50 筆只撤銷安全 45 筆，以及 SQL 非同行者拒絕／原子 rollback／重送／安全撤銷。

E2E 新 project：`ai-import-mobile`，390×844。`TRIP_E2E_PROJECTS=desktop-chromium,ai-import-mobile` 僅啟動這兩個隔離 server；既有預設完整執行方式不變。執行紀錄見下方，瀏覽器只執行一次，之後清理。

補充：同批完全相同項目只寫一次；相依項可引用其 duplicate alias。MOCK apply 會在 staged snapshot 再比對補空；同批互相衝突的兩個補空整批 rollback。撤銷保留同批已修改子項所引用的父項，且同一目標的多次填補合併成一組 earliest-before／latest-written。server actions 只以已儲存 plan hash 套用（每工作區最多八個預覽），避免把完整 preview 反傳造成 body 膨脹；驗證錯誤以結構化結果回傳，保留 JSON path。

## Phase completion report（依 PHASE_TEMPLATE）

- 日期：2026-12-25；branch `feat/korea-upgrade-phase-1`，基準 `fb1af82`；單一 implementation writer，所有變更保留未提交。
- Status：**Partial**（共用服務與 MOCK UI 已實作；正式 DB adapter／session authorizer 與真實 integration 仍受阻）。本次使用者明確核准 Phase 3 工作，不重訂 §6 的六項產品決策。
- Goal／Scope：韓國行優先的版本化 JSON 解析、差異預覽、有限確認、交易 port、去重、收據與安全撤銷；DRAFT SQL、合成單元／DB／瀏覽器驗證。
- Out of Scope：production、正式 credentials／資料、SQL 套用、MCP、既有 CSV／Excel 入口接通、其他 worker 所有的 server／authz／management／phase1 路徑。
- Acceptance：C02／C03／C04／C06／C09 的本機契約與 MOCK 路徑；K01 韓國合成資料匯入部分。C05 正式多方案切換、K01 全部產品串接及實機不在完成宣稱內。
- Known Risks：上節 integration gaps；記憶體不是持久儲存、DRAFT subset 不是正式通用 writer、production DIFF 尚未 reconciliation。
- Rollback Plan：旗標保持 off 即不開入口；程式可逐檔回復本批 diff，保留協調者／使用者其他工作。SQL 尚未套用；未來先安全 undo／保留歷史再審查 `.rollback.sql`，不可自動執行遠端 rollback。
- Completion：服務、MOCK 畫面、測試與 DRAFT SQL 可本機 review；正式 adapter／多資料表交易／schema／session integration 未完成，不能上線。下一期 scope 由協調者另定，不自動開始 MCP 或 deployment。
- 同步：[Progress](../phases/PROGRESS.md)、[Known issues](../KNOWN_ISSUES.md)、[Decision log](../decisions/HUMAN_DECISION_LOG.md)。

實際檢查命令（沒有執行 build）：

```bash
npm run typecheck
npx --no-install eslint lib/import/*.ts lib/domain/import-contract.ts 'app/trip/[id]/import/'*.ts 'app/trip/[id]/import/'*.tsx features/import/*.tsx lib/featureFlags.ts features/itinerary/components/TripHero.tsx scripts/dev/e2e-servers.mjs scripts/dev/e2e-ports.test.ts scripts/dev/e2e-servers.test.ts playwright.config.ts tests/db/import-batches.test.mjs tests/e2e/ai-import*.spec.ts
npm test
npm run test:db
npm run test:scripts
node --experimental-strip-types --test --test-isolation=none lib/domain/import-contract.test.ts lib/import/service.test.ts
TRIP_E2E_PROJECTS=desktop-chromium,ai-import-mobile LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npx --no-install playwright test --project=ai-import-mobile --project=desktop-chromium
npm run test:e2e:clean
```

| 檢查 | 實際結果 | 邊界 |
|---|---|---|
| typecheck | exit 0 | `tsconfig.check.json`，無 build |
| 指定 ESLint | exit 0；0 errors、1 既有 TripHero img warning | 不刪既有圖片以消警告 |
| npm test | exit 0；58/58 test files PASS | 修改後另補查下面 49 個相關案例 |
| import-contract＋service 最後定向回歸 | exit 0；49/49 PASS（service 17、既有 contract 32） | 覆蓋最後的矛盾分店識別與混合確認補強 |
| test:db | exit 0；87/87 PASS，本批 6 | in-memory PGlite，不是真 Supabase／並行 PostgreSQL sessions |
| test:scripts | exit 0；114/114 PASS | 原受限沙箱遇 EPERM／loopback listen 失敗，較寬鬆本機重跑通過，未放寬任何測試 |
| E2E | exit 0；57 passed、2 既有 mobile-only skipped、0 failed，4.0 分鐘 | 唯一一次執行；desktop-chromium 56 passed＋2 skipped，ai-import-mobile 1 passed（6.6 秒）；新流程與 flag-off 均通過 |
| E2E cleanup | exit 0 | 已移除本 checkout allowlist artifacts／snapshots |

規格補強仍在同一 planner：同一請求出現一個相符 map ID、另一平台或官方分店 ID 卻矛盾時，分類 CONFLICT，保留原值，不因其中一個 ID 相符就合併。服務最後定向回歸 49/49 包含此案例。

## 本批變更檔案

```text
lib/import/service.ts
lib/import/memory.ts
lib/import/service.test.ts
lib/domain/import-contract.ts
lib/featureFlags.ts
app/trip/[id]/import/page.tsx
app/trip/[id]/import/actions.ts
features/import/ImportPage.tsx
features/import/import.css
features/itinerary/components/TripHero.tsx
supabase/phase3/20261226000400_import_batches.sql
supabase/phase3/20261226000400_import_batches.rollback.sql
tests/db/import-batches.test.mjs
tests/e2e/ai-import.spec.ts
tests/e2e/ai-import-off.spec.ts
scripts/dev/e2e-servers.mjs
scripts/dev/e2e-servers.test.ts
scripts/dev/e2e-ports.test.ts
playwright.config.ts
docs/ai-import/IMPORT_SERVICE.md
docs/phases/PROGRESS.md
docs/KNOWN_ISSUES.md
docs/decisions/HUMAN_DECISION_LOG.md
```

既有未追蹤使用者工具檔／另一 worker 的唯讀範圍均未修改；沒有 commit、push、merge、production、真實環境檔或 build 操作。測試只用合成資料，沒有新增套件或連線正式服務。

## R10 修正（2026-12-25）

以 [REVIEW_R10](../phases/phase-1/REVIEW_R10.md) 的最終驗證為準；上方原批次的驗證表屬歷史紀錄。R10 四項均先建立失敗回歸，未放寬既有斷言。

MOCK 的資源安全預設如下；與 §2.2 正式產品的用量警告分開，不是正式儲存配額。

| 資源 | 每工作區 | 同一程序全域 |
|---|---:|---:|
| rows | 1,000 | 5,000 |
| places | 500 | 2,500 |
| receipts | 100 | 500 |
| changes | 2,000 | 10,000 |
| 序列化位元組（含 previews、snapshots、ledger） | 8 MiB | 32 MiB |

工作區最多 50 個；每區預覽最多 8 個、history 回傳最近 20 批、每分鐘最多 60 次 action。伺服器 TTL 為建立後一小時，活動不延長，到期時釋放所有 Map。超額 apply／undo 先檢查 staged 狀態再拒絕，資料與收據不部分發布；不靠刪除成功收據騰空間。history 截斷不影響依 ID 驗權後撤銷舊批次。位元組是序列化預算，非 V8 heap 的精確量測；複製的暫時成本仍受上述上限約束。限制可注入小額度與 fake clock 測試；所有 action 保留伺服器旗標檢查與 MOCK 標示。

R10 最後驗證：typecheck exit 0；全 repo ESLint 0 errors／5 既有 warnings；npm test 63/63 測試檔；PGlite 99/99；服務／容量／adapter 定向 38/38。scripts 104/114（10 fail，含 sandbox EPERM 與子程序空輸出），未調整測試。唯一一次 ai-import-mobile E2E 1 passed、0 failed（22.0 秒），沒有重跑或執行其他 project；詳細命令與清理結果見 REVIEW_R10。
