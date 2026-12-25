# 真本機驗收結果（2026-12-26）

環境：Supabase CLI 3.8.0、PostgreSQL 17.12，只綁定 loopback，全部為合成資料。B 層是 Hotfix RC8，C 層是 Integration。

## 結果

| 範圍 | 指令 | 結果 |
|---|---|---|
| API／Auth／Storage／Realtime | `npm run local:verify:api -- --layer b`、`--layer c` | 16/16、16/16 |
| 兩條真連線並行 | `npm run local:verify:concurrency -- --layer b`、`--layer c` | 2/2、8/8 |
| 全部資料庫測試，真 PostgreSQL 17 | `npm run test:db:real` | 243/243 |
| AI 匯入真寫入 | `verify-import.mjs --layer c` | 重送、衝突、撤權、撤銷、50 筆撤 45 全部通過 |
| 瀏覽器：RC8（B 層） | `LOCAL_SUITE=rc8` | 通過；媒體無法測，因 RC8 的 R2 端點寫死 |
| 瀏覽器：K01–K03 | `LOCAL_SUITE=korea`，停機重啟後 `persistence` | 通過，資料指紋一致 |
| 瀏覽器：匯入、試用旅程導覽、照片／影片／備忘／主題／邀請／訂金 | `import`、`tour`、`acceptance` | 通過 |
| 瀏覽器：phase 4 七項功能 | `LOCAL_SUITE=feature-a09`、`b06`、`b07`、`b11`、`b12`、`c01`、`c08` | 通過 |
| Windows Edge | 登入、旅程、票夾、新增視窗、支出 | 通過 |

`test:db:real` 使用用完即丟的容器，資料只放記憶體；auth 與 storage schema 是合成的。PostgREST 與 GoTrue 的行為由上面兩列 verify 指令證明。

## 只有真環境才抓到的問題

| 問題 | 影響 | 修正 |
|---|---|---|
| `storage_media_relock.sql` 修改不屬於 `postgres` 的表 | RC8 的緊急重新鎖定會失敗 | hotfix 分支 `e70ebab` |
| 備忘在 600 ms 自動儲存前離開頁面會遺失 | RC8 使用者會掉字 | hotfix 分支 `c4fabfd` |
| 共用筆記所有人都無法新增（403） | 規格要求的功能不能用 | `supabase/phase4/20261226000010_shared_memos.sql` |
| 匯入模組的角色與撤權順序 | 裝不起來，或函式權限沒有收回 | `supabase/phase3/20261226000400`、`000500` |
| 撤銷匯入刪除之後的私人備註、補價幣別錯誤、偏好與匯入鎖序相反 | 資料遺失、金額誤導、操作失敗 | `supabase/phase4/20261226000800_review_fixes.sql` |
| 開發伺服器把 Server Action 參數（含登入 token）印到終端 | 本機日誌外洩 token | `next.config.ts` |

正式部署時請用包含 `e70ebab` 與 `c4fabfd` 的版本，不要直接用 `hotfix-1.0-rc8`。

## 未驗證

真 Google OAuth、Cloudflare R2 簽名與 CORS、實體手機、正式環境 catalog。目前沒有 service worker，所以不支援離線。
