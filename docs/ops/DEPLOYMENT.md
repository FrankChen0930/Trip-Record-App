# 部署現況與操作邊界

日期：2026-12-24。以下轉錄 Phase 0 facts；本文件工作未連線部署服務。

## 已確認與未知

| 項目 | 狀態／證據 |
|---|---|
| Hosting | Vercel；正式 URL `https://trip-record-app.vercel.app` 回應 200，cache HIT、age 約 24.8 天、edge POP hkg1；只證明入口回應 |
| Production commit | `c3c6686f8fe8971703277bc567eaa1376993b18d`；GitHub Deployments API deployment `8148870286`，Production success `2026-11-29T17:41:55Z` UTC |
| Last stable／main | Phase 0 facts 確認 last stable、local main、origin/main 同為 c3c6686；不是目前 dev branch HEAD |
| Git integration | Deployments 紀錄顯示 2026-11-29 push main 觸發 production；不要推送來測試此機制 |
| API Origin guard | 無 Origin 請求回 403；不能推論已驗 session 或旅程授權 |
| 未確認 | Vercel plan、正式 Node 版本、Dashboard env 名稱、domain 清單、Fluid、usage、Deployment Protection、目前 Preview 配置 |
| 其他雲端 | Supabase／R2／Google 未完成盤點；plan、region、RLS、Auth providers、CORS、quota、billing、backup／PITR 皆不可假定已驗證 |

GitHub repo 為 PUBLIC，default branch main。local tag `baseline/pre-korea-upgrade-20261224` 指向 c3c6686，未 push；開發分支 `feat/korea-upgrade-phase-0` 僅本機。既有 Git integration 不能稱為已建立品質檢查 CI pipeline。

## Source 使用的環境變數名稱

只列名稱，沒有讀取真實 dotenv 或 Vercel 值；**不代表這些名稱已在 Vercel Dashboard 逐項確認**。

| 名稱 | 範圍／用途 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser／server Supabase；build 需要有效格式 placeholder 才能隔離編譯 |
| `NEXT_PUBLIC_R2_PUBLIC_URL` | browser 圖片公開 base URL |
| `NEXT_PUBLIC_GOOGLE_MAPS_KEY`、`NEXT_PUBLIC_GOOGLE_MAP_ID` | browser Maps key／Map ID，選填；key 缺少時使用 OSM fallback |
| `GOOGLE_PLACES_API_KEY` | server Places，不能沿用至 browser |
| `R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` | server R2 簽名與刪除 credentials |
| `R2_BUCKET` | server bucket 名稱；source 預設 trip-photos |
| `ALLOWED_ORIGINS` | server 額外允許來源 |

APP_ENV／DB guard／mock 與 local E2E 名稱屬 [隔離測試契約](../dev/ENVIRONMENTS.md)，不是要求新增的正式 Vercel 設定。backup.env 使用獨立私人設定，見 [備份指南](BACKUP_AND_RECOVERY.md)。Google OAuth secret 由使用者在 Supabase provider 後台管理，不進入 frontend env 或公開文件。

## 部署規則

任何 push／merge／deploy、正式 SQL、RLS／Auth／R2／Google 後台修改都要使用者明確授權，Phase 0 文件任務不包含這些操作。先完成可審查 diff、對應檢查、風險與 rollback，再申請具體操作核准；不自動提交。

build 成功不等於服務可用；首頁 200 不等於 OAuth、DB 或照片已驗收。clone repo 不會複製 Supabase data／Auth users、R2 objects、封面或 console 設定。回復程式版本也不會回復資料或雲端設定。

## OPEN：Preview 策略

待使用者與 ChatGPT 決定 Preview 是否啟用、使用哪個隔離 Supabase／R2／Google 專案、redirect／CORS allowlist、Deployment Protection、費用與保留期限。Preview 不得默認連到 production；在環境分離與授權完成前，不因推送分支而假定安全。出發前仍需人工確認 plan、Node、env 名稱、domains、Fluid、Google key 限制、OAuth 回站與備份可復原性。
