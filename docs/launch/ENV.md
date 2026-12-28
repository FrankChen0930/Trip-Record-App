# Vercel 設定

只列名稱，不保存值或 project ref。使用原 Vercel → Supabase Postgres/Auth/Storage → R2；Google OAuth 在 Supabase provider 後台。既有 Sites plugin 不改。

必要名稱：`APP_ENV`、`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET`、`GOOGLE_PLACES_API_KEY`、`NEXT_PUBLIC_GOOGLE_MAPS_KEY`、`NEXT_PUBLIC_GOOGLE_MAP_ID`、`ALLOWED_ORIGINS`。

部署檢查：`VERCEL_ENV`（Vercel 提供）、`TRIP_RECORD_EXPECTED_ENV`、`TRIP_RECORD_ALLOWED_SUPABASE_REFS`、`TRIP_RECORD_FORBIDDEN_SUPABASE_REFS`。APP_ENV／EXPECTED_ENV 指定 production；正式 ref 同時在 allowed 與 forbidden（forbidden 是防測試碰正式）；R2 用正式私有 bucket。公開變數變更要重新 build。`NEXT_PUBLIC_R2_PUBLIC_URL` 已不供正常媒體授權，不設公開 fallback。

完整 SQL verify 後啟用 flags（明確設 `1`）：

- `NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP`
- `NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS`
- `NEXT_PUBLIC_FEATURE_MULTI_CURRENCY`（先核對舊外幣）
- `NEXT_PUBLIC_FEATURE_RECYCLE_BIN`
- `NEXT_PUBLIC_FEATURE_DESTINATIONS`
- `NEXT_PUBLIC_FEATURE_PREFERENCES`
- `NEXT_PUBLIC_FEATURE_DETAILED_TRANSPORT`
- `NEXT_PUBLIC_FEATURE_LODGING_ALLOCATION`

Pretrip／付款／records 無獨立 flag，隨 schema／會員功能使用。`NEXT_PUBLIC_FEATURE_AI_IMPORT` 在原 App smoke 後，配合 `AI_IMPORT_ENABLED=true` 才開；production adapter 已整合，設定不完整會拒絕，不回 MOCK。AI env／signing secret 相容性見 `AI_CONNECT.md`。Realtime 維持程式既有關閉設定。

Production 不得啟用 `NEXT_PUBLIC_LOCAL_AUTH`、`R2_ENDPOINT_OVERRIDE`、`MOCK_EXTERNAL_SERVICES`、`NEXT_PUBLIC_MOCK_EXTERNAL_SERVICES`；不提供測試維護憑證 `DB_TEST_URL`、`DB_TEST_DISPOSABLE`、`DB_TEST_CONTAINER`、`SUPABASE_DB_URL`、`SUPABASE_SERVICE_ROLE_KEY`、`BACKUP_SUPABASE_URL`。

Build 在 VERCEL_ENV／APP_ENV production 會執行 deploy guard。Owner 正式 build command 使用：

```bash
npm run verify:deploy-env && npm run build
```

Vercel／production context 拒絕 local auth、local R2 endpoint、mock flags；隔離 env 工具拒絕部署 context；AI gateway test server 已拒絕 production/Vercel。隔離 build 僅驗證編譯，不能證明真實服務可用。

後台核對：Supabase Google provider／站點 redirect、Google OAuth callback／consent、Maps referrer／Places API 限制、R2 私有存取／正式站 CORS、Storage 私有 bucket／caller signed URL。秘密只留服務後台，不要求 cloud staging。
