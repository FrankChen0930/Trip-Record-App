# Hotfix 1.0 B1 — API security matrix

2026-12-25；base `e4f265e` / `hotfix-1.0-rc5`，branch `hotfix/1.0-security`，未提交變更。本機 source／mock 證據，未連線任何供應者、未套正式 SQL。正式 Data API 仍由 owner 停用。安全基線為 `supabase/hotfix/*`，須先套 core SQL，再開 Data API。

## 範圍與規格來源

**8 個 route files、8 個明確 HTTP handlers（7 POST + 1 DELETE）**。盤點 `rg --files app -g 'route.*'`：下列八檔為全部；沒有額外 GET handler。Next 自動產生的 OPTIONS／不支援 method 的 405 不列為業務路由。`rg -n 'use server' app lib features` 無 server action；repository 的 JS/TS source 搜尋也無 action directive。無 `middleware.*` 或 `proxy.ts`。所以「7 API routes」不能代表目前總數；7 僅是 POST handler 數，不能漏掉照片 DELETE。八個實際 handler 都納入測試，不依舊文件數字推定。

本 checkout 缺 `docs/spec/Trip_Record_Phase_1_2_Spec.md` 與 `docs/database/SCHEMA.md`。唯讀查閱同專案 `/home/frank/projects/travel-record-project/my-trip-app/docs/spec/Trip_Record_Phase_1_2_Spec.md` 及該 checkout 的 `docs/database/SCHEMA.md`；未複製或修改 sibling。規格 §0.3、§2.1(1–3,6)、§3.1 支持身份驗證、最小權限、公共地點資料與群組私人資料分離；§1.2 的同行／照片上傳者／主辦人細分屬 Phase 1，hotfix 沿用 core SQL 的群組協作＋admin 基線，不能聲稱已完成 Phase 1 細分權限。

**INFERRED / production column gate**：`trip_members.id,user_id,role`、`trips.id,group_id`、`group_members.member_id,group_id`、`trip_photos.id,trip_id,is_storage,storage_path` 依現有 source／本機 baseline；production 僅 fingerprints，含 DIFF，逐欄尚待 owner 核對。沒有假設或新增 uploader／organizer 欄位。`app_photo_object_shared(uuid)` 是 hotfix 提供的限定 RPC，owner 須套用並驗證。

## 所有路由共用防護

`lib/serverAuth.requireMember`：Bearer 格式 → user-scoped anon client（帶 caller JWT）→ `auth.getUser(token)` 伺服器驗證 → `trip_members WHERE user_id=verified.id LIMIT 2` 必須恰一列。無 service-role Supabase client。R2 及 Places 的 server credentials 僅供各自服務，不能當成 DB service-role。Origin／Referer 是附加 browser guard，並非身份證明；有效 token 也不能跳過成員綁定。

`requireTrip`：user-scoped 查 `trips`，非 admin 必須有非 NULL group 且存在對應 `group_members(member_id,group_id)`；admin 可讀存在的 NULL-group trip。照片查詢仍受 caller RLS；admin 無法繞過缺少 photo/trip row。SQL 生效前 explicit check 亦保護路由，但不能因此提前重開 Data API。

共通回應：Origin 拒絕 `403 ORIGIN_FORBIDDEN`；缺／格式錯 token `401 AUTH_REQUIRED`；invalid／expired `401 INVALID_SESSION`；未綁定／重複綁定 `403 MEMBER_REQUIRED`；授權查詢錯誤 `503 AUTHORIZATION_UNAVAILABLE`；未處理的 parse／SDK／service 錯誤一律 `500 REQUEST_FAILED`，不回傳 upstream internals。malformed JSON／null body 在多數路由目前為 500，`photos/urls` 為 400；此差異沒有放寬權限。未實作 per-user／IP rate limiter，沒有 429 承諾；owner 須審查 Google 配額／用量警示，已授權成員仍能消耗配額。亦無通用 HTTP body byte cap，欄位限制不等於 streaming request 限制。

## 每 route／method

所有檔案位於 `app/api/<path>/route.ts`。每列的測試前綴 `security matrix <path>:` 皆在 `lib/serverRoutes.test.ts`，實際 transpile 並執行該路由，保留 real `requireMember/requireTrip`、photo/delete helpers；只 mock DB/auth／外部服務。

| Path + method／目的 | 成員／ownership／client | 輸入、大小／速率 | 外部服務與費用 | 專屬錯誤／成功與證據 |
|---|---|---|---|---|
| `places/search` POST：文字地點搜尋 | 任一 bound member 或 admin；無 trip/group 私有資料輸入，無資源 ownership；user-scoped 僅作成員檢查 | query trim 非空 ≤100 chars；optional lat/lng 須成對、有限數、±90/±180；最多8結果、30km bias；無 rate cap | Google Places Text Search，有計費／配額風險；不呼叫 R2 | 400 `query 格式錯誤`／`lat/lng 格式錯誤`；200 places。測試前綴同 path + 七 caller、origin/input、upstream、invalid coordinates |
| `places/nearby` POST：附近建議 | 同 search；跨組 bound member 可用公共地點搜尋 | lat/lng finite ±90/±180；kind 只接受 attraction/food/cafe（預設 attraction，排除原型繼承屬性）；最多12結果、3km；無 rate cap | Google Places Nearby Search，有計費／配額風險 | 400 `lat/lng 格式錯誤`／`不支援的類型：…`；200 places。七 caller + origin/input + upstream + invalid coordinates/inherited kind |
| `places/details` POST：營業狀態 | bound member/admin；無 private resource | placeId trim 非空 ≤300；無 rate cap | Google Places Details `id,businessStatus`，可能計費／配額（未遠端核價） | 400 `placeId 格式錯誤`；200 businessStatus（helper 將404轉 NOT_FOUND）。七 caller + origin/input + upstream |
| `places/hours` POST：每週營業時間 | bound member/admin；無 private resource | placeId 同 details；無 rate cap | Google Places Details `regularOpeningHours.weekdayDescriptions`，較高階欄位計費風險（未遠端核價） | 400 `placeId 格式錯誤`；200 weekdayDescriptions 或 null。七 caller + origin/input + upstream |
| `places/import-list` POST：公開 Maps 清單匯入預覽 | bound member/admin；只回傳公開分享資料，不寫 trip/group；無 private ownership | url trim 非空 ≤2000；helper 僅 HTTPS Google allowlist、無 userinfo/port；逐次 redirect 驗證，最多5次 redirect、每次10s；無 rate/response-byte cap | Google Maps public page／內部 entitylist endpoint；無 API key、未配置付費 SKU，但有網路／server 成本及格式變動風險 | 400 `連結格式錯誤`；URL allowlist／redirect／parse upstream 錯誤 redacted 500；200 title/places。七 caller + origin/input + upstream；`lib/googleList.test.ts` 驗 redirect/SSRF |
| `photos/presign` POST：R2 PUT 簽發 | bound member/admin + `requireTrip(tripId)`；生成 server random key 綁 trip；caller-scoped DB，無 DB service-role | UUID trip；整數 day 0–99；webp/jpg/jpeg/png/gif/mp4/mov 且 exact MIME；positive safe integer size ≤100MiB，withThumb=true 時 thumb ≤5MiB；簽 ContentLength；600s；無 rate cap | AWS SDK 本機 SigV4 signing 不發送 R2 object request；後續 client PUT／儲存有 R2 費用風險 | 400 trip/day/ext／`INVALID_MEDIA_SIZE_OR_TYPE`；403 TRIP_FORBIDDEN；200 key/uploadUrl。七 caller + origin/input + upstream；既有 `lib/r3-ui.test.ts` 驗媒體合約 |
| `photos/urls` POST：持久化照片 signed GET | bound member/admin + requireTrip；user-scoped 查指定 trip + photoIds；必須 live row、is_storage、合法 key；current grammar 檢查 trip prefix，legacy key 僅接受安全 persisted key；不簽 client 任意 key | UUID trip/ids、≤100 ids、variant thumb/original；去重；TTL900s、no-store；無 rate cap | 本機 R2 signing；後續 GET／儲存可能產生費用，不在拒絕前簽名 | 400 INVALID_MEDIA_REQUEST；403 TRIP_FORBIDDEN；200 id→URL（missing／foreign row 不回傳）。七 caller + origin/input + upstream；`lib/photoUrls.test.ts` 驗 foreign rows/key/TTL |
| `photos/object` DELETE：移除照片 | bound member/admin；caller-scoped live photoId 查 trip_photos → requireTrip(photo.trip_id) → path 綁 trip；RPC app_photo_object_shared 檢查跨 RLS 的共用引用（限定 SECURITY DEFINER，非 service-role client）；共享保留物件，最後 caller-scoped刪 row | photoId 須 string；不存在回403；key 使用既有 grammar；image 同刪 thumbnail、video 無 thumb；無 rate/body cap | R2 DeleteObject（最多 original+thumb 兩物件），請求／server 成本；外部 URL photo 無 R2 call | 400 INVALID_PHOTO／INVALID_PHOTO_KEY；403 PHOTO_FORBIDDEN／TRIP_FORBIDDEN；503 PHOTO_REFERENCE_CHECK_FAILED；409 PHOTO_DELETE_FAILED；200 ok。七 caller + origin/input + upstream + missing photo；`features/photos/lib/deletePhoto.test.ts` 驗引用與失敗保留 |

## 呼叫者矩陣（同源、合法 body、服務正常）

Cross-group member 是已綁定但沒有目標 trip group 關係的普通成員；Places 無目標群組，因此正確結果是 200。Administrator 仍須有效登入、恰一列綁定；不是僅由 request 宣告 role。

| Route / method | Anonymous | Invalid token | Expired token | Authenticated-but-unbound | Authorized member | Cross-group member | Administrator |
|---|---|---|---|---|---|---|---|
| places/search POST | 401 | 401 | 401 | 403 | 200 | 200 | 200 |
| places/nearby POST | 401 | 401 | 401 | 403 | 200 | 200 | 200 |
| places/details POST | 401 | 401 | 401 | 403 | 200 | 200 | 200 |
| places/hours POST | 401 | 401 | 401 | 403 | 200 | 200 | 200 |
| places/import-list POST | 401 | 401 | 401 | 403 | 200 | 200 | 200 |
| photos/presign POST | 401 | 401 | 401 | 403 | 200 | 403 | 200 |
| photos/urls POST | 401 | 401 | 401 | 403 | 200 | 403 | 200 |
| photos/object DELETE | 401 | 401 | 401 | 403 | 200 | 403 | 200 |

**每一格的精確 test 名稱**：`lib/serverRoutes.test.ts: security matrix <path>: <column label>`；例如 `security matrix photos/object: Cross-group member`。共56個獨立 tests；Expired token 刻意模擬 `auth.getUser` 回 error，即使 data.user 存在也必須401；拒絕測試 assert external calls=0，非跨組的拒絕另 assert bodyReads=0。Anonymous/unbound 原測試仍保留。這是單元隔離證據，不是 JWT／正式 RLS／真 R2 或 Google 的整合驗收。

Places search/nearby 座標回歸測試曾以 HEAD 原路由重跑：2 fail（200 !==400）；恢復修正後通過。沒有修改／略過既有測試。

## 未完成／owner gates

逐欄 schema、真 Auth token refresh／expired session、SQL caller roles、真 SDK media ContentLength 執行效果與供應者配額仍需 owner 驗證。Route 無通用 rate/body cap、Google helper response-byte cap；公開 Maps parser 無穩定官方契約。Hotfix 沿用群組協作刪照片，未宣稱符合 spec §1.2 的 uploader-only／organizer audit 完整 Phase 1。維持現有 UI／三主題／BottomTabs。
