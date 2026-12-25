# Hotfix 1.0 — emergency security fix

## CHANGELOG — rc1 → rc7

以下由本機 tag／commit history 核對，全部為候選版本，非正式部署紀錄；操作入口為 [B5 owner runbook](HOTFIX_1_0_RUNBOOK.md)。規格 §0.1／§2.1／§11.1 的窄權限、實際 schema 驗證與證據界線不變。

| Tag／commit | 本版變更 |
|---|---|
| rc1 / `0c4ffa9` | R3後修R4：trips INSERT RETURNING、自訂Google verified精確檢查、default-referenced sequence、photo prefix、合法batch零列；既有13表RLS／claim／API bearer基線保留 |
| rc2 / `5521e00` | 納入 `df25f88` private signed media、Storage restrictive guards／owner lockdown switchover、reference integrity triggers；TypeScript noEmit 支援 node-testable imports |
| rc3 / `b26a77d` | 歷史安全R2 key可簽讀、thumbnail fallback；unchanged legacy path可編非媒體欄，新增／改media identity仍受prefix約束 |
| rc4 / `e6f65e1` | owner-reported exact 7 legacy＋lockdown baseline、drift preflight、optional exact-name legacy cleanup及專用rollback |
| rc5 / `e4f265e` | Google-only（移除Magic Link）、session/cache隔離、Auth Dashboard checklist與Preview A/B；真OAuth仍未驗 |
| rc6 / `262b617` | 8 routes×7 caller classes API matrix／Places輸入檢查；app Realtime OFF、visible20s／focus refetch、optional publication SQL；retained publication仍需owner risk acceptance |
| rc7 / `9b5789c` | R5 session-generation guard中止換帳號後await continuations、memo／photos／expenses／itinerary／trips／wishlist／journal／import；同user401一次retry＋deduplicated refresh；清除舊登入文案 |

B5 本輪只補文件：不改 app／SQL，不套正式服務。rc7 正式欄位、OAuth、Realtime retained publication接受與真手機 gates 仍見 acceptance，未升格為已驗證。


**R5-1 fixed locally**：media forward SQL 加入 `BEFORE INSERT OR UPDATE` reference integrity triggers，非 admin 新封面只允許 NULL 或 `covers/<NEW.id>/<uuid>.(jpg|jpeg|png|webp|gif)`；UPDATE 可保留原 legacy 值。照片不可新增／改指向 Storage URL／非空裸物件 path（含 `trip-photos/`），外部 HTTP(S) URL 與 R4-4 storage_path 限制保留。`tests/db/hotfix-rls.test.mjs` 的 `R5-1 reference integrity preserves legacy values, binds new covers and rejects Storage photo retargeting` 與 `tests/db/storage-media.test.mjs` 的 `R5-1 references cannot grant known cross-group Storage objects` 提供回歸證據；原跨組重現已先確認 RED。正式 owner caller-role／hostile-reference gate 仍必須通過，lockdown 不因本機測試解除。

狀態：本機實作／驗證；**未套用正式環境、未部署**。分支 `hotfix/1.0-security`；沿用 production c3c6686 + Phase 0，沒有導入 Phase 1–2 的資料模型或 UI 重構。相依套件另批已將 manifest／lockfile 同步至 Next 16.5.3；驗證紀錄見 acceptance。

## 威脅與界線

攻擊者可能是匿名訪客、首次 Google 登入但未受邀的帳號、另一群組的合法成員，或能修改 localStorage／直接呼叫 REST、RPC、API 的使用者。Origin、暱稱、PIN、前端篩選均不能授權。資料庫對每個請求依目前 Auth UID、唯一綁定、群組及旅程授權；管理員具有全站管理權，憑證或管理員帳號失陷不在本 hotfix 可阻止的範圍。

Owner 2026-12-24 確認：Supabase Free、PG 17.6、13 public 表、RLS 全關、anon/authenticated 均有四種 CRUD、沒有備份。trips 6、members 5、groups 3、itinerary 118、expenses 100、photos 543；其中 2 個成員已綁定、3 個尚未綁定。這些是口頭確認的數量，**不是 schema dump 或正式環境驗證證據**。

**OWNER DECISION 2026-12-25：Data API 目前 DISABLED。** 保持停用部署 app 與 SQL，owner 直接 SQL connection 用 caller roles 驗證後才重新啟用，再做真實 browser／API／Realtime smoke。API 停用時 app 無法完成 member authorization，Google Auth 登入成功不代表資料功能可用。任何恢復 unrestricted grants 的 rollback 都先停用 Data API。

## OAuth flow (as implemented)

瀏覽器 `lib/supabase/client.ts` 使用 supabase-js v2 `createClient` 預設 Auth 選項：**implicit flow**、`detectSessionInUrl: true`、`autoRefreshToken: true`、持久化 session。`features/auth/api.ts` 的 Google OAuth 使用 `redirectTo = window.location.origin + '/'` 與 `prompt=select_account`。Supabase 的 provider callback 完成後導回 app `/`，SDK 從 URL hash 取得 session；app 沒有 `/auth/callback` route，也沒有 `exchangeCodeForSession`，不是 PKCE code exchange。Google client 的 Supabase callback 與 app Redirect URL 是兩個不同位置。

產品為 Google-only：登入 UI 與 API 已移除 Magic Link，使用管理員預先指定信箱的 Google 帳號。首次 session 先執行 verified Google identity claim RPC，再查唯一已綁定 member；未綁定者只顯示「尚未獲得授權」。claim 保留既有 member UUID，不能靠 Auth account 建立或 localStorage 取得授權。

SDK 自動更新 token；同一 user id 的 `TOKEN_REFRESHED` 只更新 session，不清除 query／媒體快取、不重做 claim、不卸載頁面或閃現登入畫面。`SIGNED_OUT` 或 user id 改變時，在通知 React session 前使舊 async generation 失效、清除 signed-media cache、memo 待存佇列、成員 store、React Query cache、Realtime channels，以及 `my_member_id`、`plan-panel-sizes:v1`、`trip_*_dayZero`／`trip_*_photoDay`（包含照片偏好 memory fallback 與 masonry ratio map）。主題偏好不含帳號資料，可保留。Providers／QueryClient 以 user id 分開掛載，舊 mutation 的成功／失敗 callback 只能更新已卸載的 client，不能用樂觀更新 rollback 將舊資料放進新帳號。保護內容資格查詢完成前不渲染；舊請求回傳不能重填媒體快取，取得 API token 的途中換帳號會拒絕送出，已在途的 API fetch 與 memo update 會 abort；舊 memo queue 不在新 session 補送。已送出請求與已簽發 URL 的伺服器效力不會因前端清理撤銷，既有 URL 最長仍可有效 15 分鐘。

本機 event／route／DB tests 不代表真實 OAuth 整合已驗證。Owner Dashboard inspection **DONE**（2026-12-25）；**Real OAuth integration NOT VERIFIED**，阻擋「service restored」，不阻擋 Data API 停用期間套 SQL。設定與 Preview 驗收見 [部署 Auth checklist](HOTFIX_1_0_DEPLOYMENT.md#supabase-auth-設定-checklist重新啟用-api-前的必要-gate)。

## D1–D11 決策與實作

| 決策 | 本次實作 |
|---|---|
| D1 Auth 身分 | 恰有一列 `trip_members.user_id=auth.uid()` 才是 active member。重複綁定直接失效，包括 admin。所有查詢 helper 為 postgres 擁有、STABLE、SECURITY DEFINER、空 search_path、完整 schema 名稱。只向 authenticated 授 EXECUTE。使用程式實際的單一 `trips.group_id`，沒有 group_ids 陣列。NULL group 僅 admin。 |
| D2 匿名拒絕 | 13 表開 RLS，撤掉 PUBLIC/anon 表、欄位、public function ACL，撤掉 PUBLIC/anon/authenticated sequence ACL；authenticated 表權限重新限縮為 CRUD，移除 TRUNCATE 等旁路。postgres 的全域與 public schema 預設權限也撤掉 PUBLIC/anon；全域 PUBLIC EXECUTE 必須單獨撤掉，單靠 IN SCHEMA 不足。 |
| D3 未綁定 | 每項政策都要求 active member 或可存取旅程；群組與名冊不能被未綁定帳號讀取。全站 gate 顯示登入畫面，已登入但未授權顯示「尚未獲得授權／請聯絡管理員」，Data API 停用／404／503／網路錯誤顯示「服務維護中，請稍後再試」，其他授權錯誤另顯示授權確認失敗與重試。 |
| D4 安全綁定 | 登入後自動呼叫無參數 `app_claim_member_by_verified_email()`。只用 Auth 管理的 `auth.identities` 中 `provider=google`、`(identity_data->>'email_verified')::boolean IS TRUE` 的 identity email；完全忽略 `auth.users.email`、`email_confirmed_at`、user metadata、瀏覽器傳入 email、暱稱或 PIN。identity email 與 member email 都 lower/trim，做完整等值比較，必須恰有一個匹配且未綁定的成員。以短暫表鎖序列化 claim，防重複／平行認領。回傳 AUTH_REQUIRED、ALREADY_BOUND、EMAIL_UNVERIFIED、EMAIL_MISMATCH、EMAIL_AMBIGUOUS、MEMBER_BOUND、CLAIMED。原有 2 綁定不重寫。 |
| D5 PIN 退休 | 移除 PIN claim 與名冊上的本機切換／PIN 新增欄位。身分 store 只在記憶體，由 gate 根據 session 查到的成員設定。沒有信任 my_member_id；舊 key 在登出／user id 變更時清除。`app_list_members()` 只回傳 id/nickname/real_name/role/user_id/created_at，email 僅本人及 admin，永不回傳 PIN。一般表 SELECT 也排除 pin/email。保留歷史 PIN 值，另排受控清理 migration。 |
| D6 禁止升權 | authenticated 只能直接更新 nickname（RLS 限自己，admin 可管理 nickname）；敏感 role/user_id/email/pin 沒有 UPDATE grant。新增、刪除成員與群組／關聯寫入限 admin。`app_admin_update_member(member,new_email,new_role,new_user_id)` 為 admin-only RPC，防新增重複 UID。沒有提供 PIN 修改 RPC。 |
| D7 旅程隔離 | 所有 8 子表以 trip_id 或 ticket→itinerary→trip 判斷，UPDATE 同時檢查原列與新歸屬。旅程 INSERT/UPDATE 的 group_id 必須在本人群組內或 admin；DELETE 保留群組協作既有能力，尚未實作 spec 的主辦人專屬刪除。`wish_places.found_by` 是成員欄位，因此限制本人／admin，無 owner 的歷史收藏限 admin（不重寫資料）。 |
| D8 Realtime／封面 | 沿用 authenticated browser client 的 postgres_changes；INSERT/UPDATE 的 SELECT RLS 檢查不等於 DELETE 授權。登出／換帳號清除 query cache、移除 channels。本 hotfix 不改 publication；postcheck 盤點 publication／relreplident，明確標示 trip_members、groups、group_members，建議 owner 另審移除但本次不執行。Owner 接受 hotfix 殘留 DELETE PK／時間 metadata，Phase 1 改伺服器授權過濾的 broadcast。獨立 Storage 草稿使用 covers/<trip UUID>/<random>.ext；INSERT 驗 trip access，Storage 設 owner；UPDATE 原／新位置和 DELETE 需 admin 或 trip access 且物件 owner=auth.uid()。legacy 無 trip path 僅 admin 可破壞性寫入；restrictive guards 約束既有寬鬆寫入政策。Storage 讀取已改短效簽名；owner 已關閉 public，詳見 D10。 |
| D9 Server API | 八個 routes 均保留 Origin + 加入 bearer；以 anon key 建立 user-scoped client，auth.getUser(token) 向 Auth 驗證，不能只 decode JWT。恰一綁定才允許 places。媒體再用 user-scoped trips/group_members 驗證，RLS 同時生效；明確群組檢查使 app-first 的 RLS 尚未上線窗口也能運作。清單匯入的每一跳 redirect 都限 HTTPS／已知 Google host、禁止 credentials／非標準 port，最多 5 次 redirect、每次 10 秒；不轉送 bearer。無 service role。錯誤只回 reason code，不回 SDK／環境錯誤。 |
| D10 媒體讀取 | Owner 2026-12-25 已關閉 R2 r2.dev、無 custom domain（約 1.08k objects／826 MB），Storage trip-covers（1）／trip-photos（3）已 PRIVATE 並套 emergency lockdown。R2 POST /api/photos/urls 以 verified bearer + user-scoped RLS 查指定 trip 的 ≤100 photoIds，絕不簽 client key／不可見 row，核對 trips/<trip_id>/ 後簽 GetObject，thumb 推導、video 用原檔。TTL 900 秒、no-store、不記 key/URL。相簿／燈箱／影片依可見頁批次、14 分鐘 cache／refresh，載入 placeholder、失敗顯示錯誤，媒體錯誤只重新簽一次再顯示失敗或原圖備援。Storage createSignedUrl(path,900) 走 RLS；cover_url 新存 covers/<trip_id>/<uuid>.<ext>，保留 public/signed legacy URL 解析，legacy Storage photos 同樣簽名、外部 URLs 原樣。NEXT_PUBLIC_R2_PUBLIC_URL optional／unused。新 restrictive Storage policies 同時約束 7 個舊 permissive policies；owner 交易驗證通過才解除 lockdown。 |
| D11 歷史資料 | 不刪欄位、不重寫成員、PIN、費用、票券或歷史旅程。未綁定者可繼續出現在同組名冊／分帳／票券，只有帳號存取資格受限。NULL group 由 admin 處理。preflight 只回 aggregate 數量。 |

## 額外安全選擇與相容性

保留既有 policies，用每個操作的 restrictive guard 限制它們，再加最小 permissive policy，沒有全域刪除 policies，也沒有執行 p2b。未知 public view/materialized view 或仍可被 authenticated 執行的未知 SECURITY DEFINER function 會讓整個交易失敗，要求人工核對 dump，不能默默留下 owner bypass。新 function 名稱碰撞亦拒絕。現有 restrictive policies 若比新規則更嚴，可能阻止正常使用，需 dump 與 smoke 核對。

為精確 rollback，forward 在非 public、無 anon/authenticated schema usage 的 `app_hotfix_1_0.acl_restore` 保存本次影響的原始 ACL 還原語句（含欄位、sequence、function、global/schema defaults、grant option）。只存結構權限 metadata，沒有應用資料或個資。重套 forward 不覆蓋快照；預設 rollback 保留 RLS／撤權及私有 snapshot；只有獨立、需 session confirmation 的 rollback_legacy_acl 才還原 ACL 並刪除私有 schema。有效權限可還原，原 grantor 記錄不保證保持相同（由 postgres 還原）。不需 FORCE RLS。

Data API 全程停用完成 app → SQL，避免舊 build 的 bearer／欄位查詢與新 ACL 不相容。RPC 不存在的 **PGRST202** 才走安全欄位 fallback，Data API 停用／404／503／網路錯誤顯示「服務維護中，請稍後再試」，其他授權錯誤另顯示授權確認失敗。SQL owner 必須以 `set local role authenticated` 與 `set local request.jwt.claims` 的 JSON 在交易中模擬各 caller；postgres 直接查詢不足以驗證 RLS。通過後 owner 才重新啟用 Data API，重新載入授權錯誤畫面並跑真實 smoke；詳細順序與 SYNTHETIC placeholders 見部署計畫。rollback 在同一交易先明確移除本次 Storage policies，再 drop helpers；不以 CASCADE 移除未知依賴。

名冊 RPC 移除敏感欄位會使原 `select('*')` 及錯誤的 memo `trip_members.trip_id` 查詢失效，因此 memo 名單改共用旅程安全名冊；P2-5 改正常 passing assertion。歷史雙群組帳務／相簿 e2e 改明確使用雙群組成員，沒有擴大政策。P0-1 的 mock 預期失敗改正常拒絕斷言；SQL 保證另由 PGlite 測試提供。

## 媒體寫入／刪除

Presign 不接收自訂 key，由伺服器在已授權 trip prefix 生成 UUID key；限制 UUID/day、檔案類型對應 MIME、0 < size ≤ 100 MiB、縮圖 ≤ 5 MiB，簽署 ContentType/ContentLength，效期 600 秒。內容仍非惡意程式掃描或 magic-byte 驗證；必須實測 R2 對長度／型別的簽章約束。

刪除接收 photoId，不接受任意 key。先取可存取照片、核對 trip、key prefix／格式，再呼叫受限的全域 shared-reference RPC `app_photo_object_shared(uuid)`。RPC 自行驗 caller 可存取目標 photo，檢查所有群組的原圖／推導縮圖 aliases，不提供一般全域照片查詢。若任一將刪物件仍由其他 row 引用，保留所有物件，只刪 caller 可存取的目標 DB row；無共享才刪原圖／縮圖、最後刪 DB row，錯誤會回介面。推定 schema 無 uploader 欄位，維持群組協作刪除；dump 若發現 uploader 欄位，**先補本人／admin 判斷與測試才可部署**。R2 與 Postgres 無跨系統交易；部分物件已刪、DB 刪除失敗時可能暫有壞連結，保留 row 供重試。全域檢查解決 RLS 隱藏的歷史共享引用，但檢查與 R2 delete 之間仍可能有並行引用寫入，尚無跨系統鎖／物件登錄交易；此競態明確保留。DB insert 失敗的未引用上傳物件不提供公開任意刪除 API，改由 owner inventory 後清理。

## 必須由 schema dump 核對的假設

1. 13 張 public 表、UUID id、單一 group_id、各子表 trip_id、票券 itinerary_id；wish_places 的 found_by FK、照片沒有 uploader；所有實際 column/constraint/index/trigger/default 和推定 baseline 是否相符。
2. trip_members 有 role/user_id/email/pin、nickname/real_name/created_at；email 唯一索引、UID 重複及 admin 綁定現況；Auth 管理的 auth.identities 需存在可信 Google identity，`(identity_data->>'email_verified')::boolean IS TRUE`；provider identity email 與 member email 用 lower/trim 匹配。不能以 auth.users email／confirmed timestamp 或 raw_user_meta_data 代替。確認 Auth providers、Confirm Email、email-change confirmations 與是否真正需要 email/password；Google-only，owner 已確認 Email provider 停用。全域禁止 signup 另會擋首次 Google 建帳，不能混淆。
3. 本次管理角色為 postgres，沒有其他繼承角色／BYPASSRLS／高權限 exposed schema／未盤點 RPC/view/trigger；需核對所有 owner 的 default ACL。程式只調整 postgres 的 future defaults，其他建立者需個別審查。
4. 既有 public 函式／extension defaults（如 uuid_generate_v4）在撤掉 PUBLIC EXECUTE 後是否仍允許 authenticated 的合法 INSERT；有需要只對經審查的無害函式補最小 grant。不能批次 grant 全部 function。
5. public table RLS 原本全關；ACL snapshot 在第一次 forward 前產生且只有 postgres 可讀寫。migration 不帶任何正式資料。
6. Storage 兩 buckets private／lockdown 為 owner-confirmed；7 個 legacy permissive policies 的確切名稱／定義已由 owner 2026-12-25 回報，apply 時須重新核對、既有 grants；Realtime publication、replica identity、DELETE payload 行為；所有 SQL 檔頭均要求 **VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING**。

## 剩餘風險／未驗證

R5-1 已封鎖一般成員用可編輯引用取得其他旅程 Storage 物件的入口：media SQL 的 invoker BEFORE triggers（empty search_path、完整 schema-qualified references）保留 unchanged legacy，綁定新 cover 至 NEW.id，禁止照片新增／retarget Storage 引用。NULL cover 建旅程後再上傳；postcheck inventory／media rollback 同步管理 triggers。歷史資料不修寫，既存錯誤引用或 admin 寫入的引用仍需 owner inventory 核對；這不是完整物件登錄／不可變 provenance 模型。admin 例外、其他高權限 DB roles 與實際既有 triggers 的相容性仍需 dump／owner gate 驗證。

**舊公開入口已由 owner 關閉；已簽 URL 在成員撤權後仍可能有效至到期（最多 15 分鐘），已下載副本無法追回**；同組協作可編輯費用、票券與以 member_id 區分的 memo。**個人 memo 只是現有 UI 分頁，不承諾對同組保密**。未新增主辦人、停權、邀請審核、私密票夾、旅程狀態或稽核模型。admin 可見全站；已下載或快取的資料無法追回；活躍 session 的關係撤銷由 RLS 即時擋新請求，UI 身分重載才更新。Realtime DELETE 不受一般 row RLS 授權，已接受 PK／時間 metadata 可能跨組或送達未綁定 authenticated 訂閱者；不得宣稱未綁定者所有通道零資料。實際 publication／relreplident／payload 與 token refresh 需用 hostile subscription 驗證，不能只看 UI filter。Phase 1 改伺服器授權過濾 broadcast。

Places 已限制 active member，但沒有每人限速／預算控制，合法成員仍可能濫用 Google 配額；管理員須設供應者配額與警示。R2 upload 可能留下孤兒，且兩系統刪除無原子性；全域 alias check 與刪除之間的並行新增引用仍有競態。claim／admin binding 的表鎖由 SQL 實作，但單連線 PGlite 不證明真實多連線平行行為，需 staging 兩個獨立 connection 測試。相依套件 audit 證據見 acceptance，不能以本測試取代持續 dependency audit。正式 dump、備份復原、真 OAuth／PostgREST／Storage／R2／Realtime／Vercel 都未在本工作連線或驗證。

## 後續受控 PIN 清理工作（不在本次 SQL 執行）

在實際 schema／依賴查核、備份復原及所有登入端停用 PIN 確認後，另開獨立 migration，由 owner 審查是否把既有 pin 設為 NULL、是否仍有 NOT NULL／舊腳本依賴，以及備份保留與加密規則；重新跑相容性測試後才套用。本 hotfix 不刪欄位、不讀出 PIN、不改寫任何既有值。

## 媒體政策與 production-state addendum（2026-12-25）

`supabase/migrations/20261225000000_production_storage_state.sql` 重現 owner-reported private buckets、RLS 與確切八個 policies，plain Postgres 缺 storage schema 時跳過；tests 直接載入同一 baseline。它是 local/dev reproduction，正式 owner 已套用，不要重跑。

`supabase/hotfix/20261225000200_storage_media_policies.sql` 的 per-command restrictive anon guards 拒絕兩 buckets；authenticated SELECT 以 empty-search_path、postgres-owned、authenticated-only EXECUTE 的 boolean helper 對照 trip 的 cover_url 或 trip_photos.url，並驗群組／admin。INSERT/UPDATE/DELETE cover 沿用 R3-2；legacy photos 禁 client 寫入，僅 admin DELETE。非目標 bucket 不新增限制。既有未知更嚴 restrictive policies 仍可能阻擋功能。

[Owner 切換交易](STORAGE_MEDIA_SWITCHOVER.md) 包含 caller-role gates、savepoint 候選解鎖與 rollback、正式解鎖、re-lock 與 rollback 順序。Media rollback 先於 core rollback；core/postcheck 明列本次 media helper signature，未知 function guard 保留。4 個物件搬遷僅見 [評估](STORAGE_TO_R2_CONSOLIDATION.md)，未執行。

## Storage policy inventory (production, 2026-12-25)

VERIFIED（owner-reported 2026-12-25）；re-verify at apply time。全部位於 `storage.objects`，RLS enabled。前七個 PERMISSIVE 的 roles 都是 `{public}`；第八個 RESTRICTIVE roles 為 `{anon,authenticated}`。NULL 是 catalog NULL，不能擅改為 explicit WITH CHECK。Owner 驗證 admin 見 4 files、anon/authenticated 各 0；沒有在本次工作連線查詢正式環境。

| Exact policy name | Permissive | Roles | Command | qual | with_check |
| --- | --- | --- | --- | --- | --- |
| `Public Delete/Update Covers` | PERMISSIVE | public | ALL | `(bucket_id = 'trip-covers'::text)` | NULL |
| `Public Insert Covers` | PERMISSIVE | public | INSERT | NULL | `(bucket_id = 'trip-covers'::text)` |
| `Public Read Covers` | PERMISSIVE | public | SELECT | `(bucket_id = 'trip-covers'::text)` | NULL |
| `all 156oi09_0` | PERMISSIVE | public | SELECT | true | NULL |
| `all 156oi09_1` | PERMISSIVE | public | INSERT | NULL | true |
| `all 156oi09_2` | PERMISSIVE | public | UPDATE | true | NULL |
| `all 156oi09_3` | PERMISSIVE | public | DELETE | true | NULL |
| `trip_record_emergency_lockdown` | RESTRICTIVE | anon, authenticated | ALL | `bucket_id NOT IN ('trip-covers','trip-photos')` | `bucket_id NOT IN ('trip-covers','trip-photos')` |

Read-only preflight inventories all storage tables and buckets, then compares the exact eight-policy objects set. Switch-over and optional later cleanup refuse DRIFT by default. Cleanup removes exactly the seven legacy names after fingerprint verification; media access remains under twelve hotfix policies. Other buckets lose all permissive objects policies, so client CRUD is denied by default; review their existence and any public delivery separately. Cleanup rollback restores pre-cleanup state only while hotfix guards exist. Full emergency restore keeps lockdown and private media buckets throughout; see [owner runbook](STORAGE_MEDIA_SWITCHOVER.md).
