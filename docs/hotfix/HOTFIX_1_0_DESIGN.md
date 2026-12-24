# Hotfix 1.0 — emergency security fix

狀態：本機實作／驗證；**未套用正式環境、未部署**。分支 `hotfix/1.0-security`；沿用 production c3c6686 + Phase 0，沒有導入 Phase 1–2 的資料模型或 UI 重構。相依套件另批已將 manifest／lockfile 同步至 Next 16.5.3；驗證紀錄見 acceptance。

## 威脅與界線

攻擊者可能是匿名訪客、首次 Google 登入但未受邀的帳號、另一群組的合法成員，或能修改 localStorage／直接呼叫 REST、RPC、API 的使用者。Origin、暱稱、PIN、前端篩選均不能授權。資料庫對每個請求依目前 Auth UID、唯一綁定、群組及旅程授權；管理員具有全站管理權，憑證或管理員帳號失陷不在本 hotfix 可阻止的範圍。

Owner 2026-12-24 確認：Supabase Free、PG 17.6、13 public 表、RLS 全關、anon/authenticated 均有四種 CRUD、沒有備份。trips 6、members 5、groups 3、itinerary 118、expenses 100、photos 543；其中 2 個成員已綁定、3 個尚未綁定。這些是口頭確認的數量，**不是 schema dump 或正式環境驗證證據**。

**OWNER DECISION 2026-12-25：Data API 目前 DISABLED。** 保持停用部署 app 與 SQL，owner 直接 SQL connection 用 caller roles 驗證後才重新啟用，再做真實 browser／API／Realtime smoke。API 停用時 app 無法完成 member authorization，Google Auth 登入成功不代表資料功能可用。任何恢復 unrestricted grants 的 rollback 都先停用 Data API。

## D1–D11 決策與實作

| 決策 | 本次實作 |
|---|---|
| D1 Auth 身分 | 恰有一列 `trip_members.user_id=auth.uid()` 才是 active member。重複綁定直接失效，包括 admin。所有查詢 helper 為 postgres 擁有、STABLE、SECURITY DEFINER、空 search_path、完整 schema 名稱。只向 authenticated 授 EXECUTE。使用程式實際的單一 `trips.group_id`，沒有 group_ids 陣列。NULL group 僅 admin。 |
| D2 匿名拒絕 | 13 表開 RLS，撤掉 PUBLIC/anon 表、欄位、public function ACL，撤掉 PUBLIC/anon/authenticated sequence ACL；authenticated 表權限重新限縮為 CRUD，移除 TRUNCATE 等旁路。postgres 的全域與 public schema 預設權限也撤掉 PUBLIC/anon；全域 PUBLIC EXECUTE 必須單獨撤掉，單靠 IN SCHEMA 不足。 |
| D3 未綁定 | 每項政策都要求 active member 或可存取旅程；群組與名冊不能被未綁定帳號讀取。全站 gate 顯示登入畫面，已登入但未授權顯示「尚未獲得授權／請聯絡管理員」，Data API 停用／404／503／網路錯誤顯示「服務維護中，請稍後再試」，其他授權錯誤另顯示授權確認失敗與重試。 |
| D4 安全綁定 | 登入後自動呼叫無參數 `app_claim_member_by_verified_email()`。只用 Auth 管理的 `auth.identities` 中 `provider=google`、`(identity_data->>'email_verified')::boolean IS TRUE` 的 identity email；完全忽略 `auth.users.email`、`email_confirmed_at`、user metadata、瀏覽器傳入 email、暱稱或 PIN。identity email 與 member email 都 lower/trim，做完整等值比較，必須恰有一個匹配且未綁定的成員。以短暫表鎖序列化 claim，防重複／平行認領。回傳 AUTH_REQUIRED、ALREADY_BOUND、EMAIL_UNVERIFIED、EMAIL_MISMATCH、EMAIL_AMBIGUOUS、MEMBER_BOUND、CLAIMED。原有 2 綁定不重寫。 |
| D5 PIN 退休 | 移除 PIN claim 與名冊上的本機切換／PIN 新增欄位。身分 store 只在記憶體，由 gate 根據 session 查到的成員設定。沒有信任 my_member_id；舊 key 只在登出時清除。`app_list_members()` 只回傳 id/nickname/real_name/role/user_id/created_at，email 僅本人及 admin，永不回傳 PIN。一般表 SELECT 也排除 pin/email。保留歷史 PIN 值，另排受控清理 migration。 |
| D6 禁止升權 | authenticated 只能直接更新 nickname（RLS 限自己，admin 可管理 nickname）；敏感 role/user_id/email/pin 沒有 UPDATE grant。新增、刪除成員與群組／關聯寫入限 admin。`app_admin_update_member(member,new_email,new_role,new_user_id)` 為 admin-only RPC，防新增重複 UID。沒有提供 PIN 修改 RPC。 |
| D7 旅程隔離 | 所有 8 子表以 trip_id 或 ticket→itinerary→trip 判斷，UPDATE 同時檢查原列與新歸屬。旅程 INSERT/UPDATE 的 group_id 必須在本人群組內或 admin；DELETE 保留群組協作既有能力，尚未實作 spec 的主辦人專屬刪除。`wish_places.found_by` 是成員欄位，因此限制本人／admin，無 owner 的歷史收藏限 admin（不重寫資料）。 |
| D8 Realtime／封面 | 沿用 authenticated browser client 的 postgres_changes；INSERT/UPDATE 的 SELECT RLS 檢查不等於 DELETE 授權。登出／換帳號清除 query cache、移除 channels。本 hotfix 不改 publication；postcheck 盤點 publication／relreplident，明確標示 trip_members、groups、group_members，建議 owner 另審移除但本次不執行。Owner 接受 hotfix 殘留 DELETE PK／時間 metadata，Phase 1 改伺服器授權過濾的 broadcast。獨立 Storage 草稿使用 covers/<trip UUID>/<random>.ext；INSERT 驗 trip access，Storage 設 owner；UPDATE 原／新位置和 DELETE 需 admin 或 trip access 且物件 owner=auth.uid()。legacy 無 trip path 僅 admin 可破壞性寫入；restrictive guards 約束既有寬鬆寫入政策。讀取／public flag 不改。 |
| D9 Server API | 七個 routes 均保留 Origin + 加入 bearer；以 anon key 建立 user-scoped client，auth.getUser(token) 向 Auth 驗證，不能只 decode JWT。恰一綁定才允許 places。媒體再用 user-scoped trips/group_members 驗證，RLS 同時生效；明確群組檢查使 app-first 的 RLS 尚未上線窗口也能運作。清單匯入的每一跳 redirect 都限 HTTPS／已知 Google host、禁止 credentials／非標準 port，最多 5 次 redirect、每次 10 秒；不轉送 bearer。無 service role。錯誤只回 reason code，不回 SDK／環境錯誤。 |
| D10 媒體讀取 | R2 public r2.dev 及目前封面讀取設定不變。DB/API 授權不能保護已知 public URL。原圖 key = trips/旅程 UUID/dayN/隨機 UUID.ext，縮圖可由原圖推導；隨機性不是授權。Phase 1.6 改 private bucket + 授權短效 signed GET，盤點／遷移既有公開入口後才關閉 public。 |
| D11 歷史資料 | 不刪欄位、不重寫成員、PIN、費用、票券或歷史旅程。未綁定者可繼續出現在同組名冊／分帳／票券，只有帳號存取資格受限。NULL group 由 admin 處理。preflight 只回 aggregate 數量。 |

## 額外安全選擇與相容性

保留既有 policies，用每個操作的 restrictive guard 限制它們，再加最小 permissive policy，沒有全域刪除 policies，也沒有執行 p2b。未知 public view/materialized view 或仍可被 authenticated 執行的未知 SECURITY DEFINER function 會讓整個交易失敗，要求人工核對 dump，不能默默留下 owner bypass。新 function 名稱碰撞亦拒絕。現有 restrictive policies 若比新規則更嚴，可能阻止正常使用，需 dump 與 smoke 核對。

為精確 rollback，forward 在非 public、無 anon/authenticated schema usage 的 `app_hotfix_1_0.acl_restore` 保存本次影響的原始 ACL 還原語句（含欄位、sequence、function、global/schema defaults、grant option）。只存結構權限 metadata，沒有應用資料或個資。重套 forward 不覆蓋快照；rollback 還原後刪除私有 schema。有效權限可還原，原 grantor 記錄不保證保持相同（由 postgres 還原）。不需 FORCE RLS。

Data API 全程停用完成 app → SQL，避免舊 build 的 bearer／欄位查詢與新 ACL 不相容。RPC 不存在的 **PGRST202** 才走安全欄位 fallback，Data API 停用／404／503／網路錯誤顯示「服務維護中，請稍後再試」，其他授權錯誤另顯示授權確認失敗。SQL owner 必須以 `set local role authenticated` 與 `set local request.jwt.claims` 的 JSON 在交易中模擬各 caller；postgres 直接查詢不足以驗證 RLS。通過後 owner 才重新啟用 Data API，重新載入授權錯誤畫面並跑真實 smoke；詳細順序與 SYNTHETIC placeholders 見部署計畫。rollback 在同一交易先明確移除本次 Storage policies，再 drop helpers；不以 CASCADE 移除未知依賴。

名冊 RPC 移除敏感欄位會使原 `select('*')` 及錯誤的 memo `trip_members.trip_id` 查詢失效，因此 memo 名單改共用旅程安全名冊；P2-5 改正常 passing assertion。歷史雙群組帳務／相簿 e2e 改明確使用雙群組成員，沒有擴大政策。P0-1 的 mock 預期失敗改正常拒絕斷言；SQL 保證另由 PGlite 測試提供。

## 媒體寫入／刪除

Presign 不接收自訂 key，由伺服器在已授權 trip prefix 生成 UUID key；限制 UUID/day、檔案類型對應 MIME、0 < size ≤ 100 MiB、縮圖 ≤ 5 MiB，簽署 ContentType/ContentLength，效期 600 秒。內容仍非惡意程式掃描或 magic-byte 驗證；必須實測 R2 對長度／型別的簽章約束。

刪除接收 photoId，不接受任意 key。先取可存取照片、核對 trip、key prefix／格式，再呼叫受限的全域 shared-reference RPC `app_photo_object_shared(uuid)`。RPC 自行驗 caller 可存取目標 photo，檢查所有群組的原圖／推導縮圖 aliases，不提供一般全域照片查詢。若任一將刪物件仍由其他 row 引用，保留所有物件，只刪 caller 可存取的目標 DB row；無共享才刪原圖／縮圖、最後刪 DB row，錯誤會回介面。推定 schema 無 uploader 欄位，維持群組協作刪除；dump 若發現 uploader 欄位，**先補本人／admin 判斷與測試才可部署**。R2 與 Postgres 無跨系統交易；部分物件已刪、DB 刪除失敗時可能暫有壞連結，保留 row 供重試。全域檢查解決 RLS 隱藏的歷史共享引用，但檢查與 R2 delete 之間仍可能有並行引用寫入，尚無跨系統鎖／物件登錄交易；此競態明確保留。DB insert 失敗的未引用上傳物件不提供公開任意刪除 API，改由 owner inventory 後清理。

## 必須由 schema dump 核對的假設

1. 13 張 public 表、UUID id、單一 group_id、各子表 trip_id、票券 itinerary_id；wish_places 的 found_by FK、照片沒有 uploader；所有實際 column/constraint/index/trigger/default 和推定 baseline 是否相符。
2. trip_members 有 role/user_id/email/pin、nickname/real_name/created_at；email 唯一索引、UID 重複及 admin 綁定現況；Auth 管理的 auth.identities 需存在可信 Google identity，`(identity_data->>'email_verified')::boolean IS TRUE`；provider identity email 與 member email 用 lower/trim 匹配。不能以 auth.users email／confirmed timestamp 或 raw_user_meta_data 代替。確認 Auth providers、Confirm Email、email-change confirmations 與是否真正需要 email/password；Google-only 建議停用 email/password signup。全域禁止 signup 另會擋首次 Google 建帳，不能混淆。
3. 本次管理角色為 postgres，沒有其他繼承角色／BYPASSRLS／高權限 exposed schema／未盤點 RPC/view/trigger；需核對所有 owner 的 default ACL。程式只調整 postgres 的 future defaults，其他建立者需個別審查。
4. 既有 public 函式／extension defaults（如 uuid_generate_v4）在撤掉 PUBLIC EXECUTE 後是否仍允許 authenticated 的合法 INSERT；有需要只對經審查的無害函式補最小 grant。不能批次 grant 全部 function。
5. public table RLS 原本全關；ACL snapshot 在第一次 forward 前產生且只有 postgres 可讀寫。migration 不帶任何正式資料。
6. Storage trip-covers bucket 是否 public、既有 policies／public grants；Realtime publication、replica identity、DELETE payload 行為；所有 SQL 檔頭均要求 **VERIFY AGAINST pg_dump --schema-only BEFORE APPLYING**。

## 剩餘風險／未驗證

**R2 public URLs 與 public bucket 的封面 URL 仍可被匿名讀取**；同組協作可編輯費用、票券與以 member_id 區分的 memo。**個人 memo 只是現有 UI 分頁，不承諾對同組保密**。未新增主辦人、停權、邀請審核、私密票夾、旅程狀態或稽核模型。admin 可見全站；已下載或快取的資料無法追回；活躍 session 的關係撤銷由 RLS 即時擋新請求，UI 身分重載才更新。Realtime DELETE 不受一般 row RLS 授權，已接受 PK／時間 metadata 可能跨組或送達未綁定 authenticated 訂閱者；不得宣稱未綁定者所有通道零資料。實際 publication／relreplident／payload 與 token refresh 需用 hostile subscription 驗證，不能只看 UI filter。Phase 1 改伺服器授權過濾 broadcast。

Places 已限制 active member，但沒有每人限速／預算控制，合法成員仍可能濫用 Google 配額；管理員須設供應者配額與警示。R2 upload 可能留下孤兒，且兩系統刪除無原子性；全域 alias check 與刪除之間的並行新增引用仍有競態。claim／admin binding 的表鎖由 SQL 實作，但單連線 PGlite 不證明真實多連線平行行為，需 staging 兩個獨立 connection 測試。相依套件 audit 證據見 acceptance，不能以本測試取代持續 dependency audit。正式 dump、備份復原、真 OAuth／PostgREST／Storage／R2／Realtime／Vercel 都未在本工作連線或驗證。

## 後續受控 PIN 清理工作（不在本次 SQL 執行）

在實際 schema／依賴查核、備份復原及所有登入端停用 PIN 確認後，另開獨立 migration，由 owner 審查是否把既有 pin 設為 NULL、是否仍有 NOT NULL／舊腳本依賴，以及備份保留與加密規則；重新跑相容性測試後才套用。本 hotfix 不刪欄位、不讀出 PIN、不改寫任何既有值。
