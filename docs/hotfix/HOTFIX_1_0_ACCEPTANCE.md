# Hotfix 1.0 acceptance — 2026-12-25

本機驗收，不等於正式環境安全驗證。沒有讀取真實 .env、安裝依賴、連線外部／正式服務、套正式 SQL、部署、commit/push/merge；只有 localhost、PGlite 與 example.test 合成資料。

原 owner「1–10」的逐項原文未附在本 worker 的輸入中。以下明確以本次 GOAL／D1–D11 重建十項對照，**編號對應仍需 coordinator 確認**，不可當成已核對另一份清單。PASS 僅表示列出的本機測試層；PARTIAL／BLOCKED 不是上線核准。

| 項目 | 範圍 | 狀態 | 測試層與證據／限制 |
|---:|---|---|---|
| 1 | 匿名無存取、必須登入 | PASS（本機） | PGlite：anon 對全部 13 表 S/I/U/D 拒絕、敏感欄位及 helper EXECUTE 拒絕；column ACL trap、future default grants 亦驗證。e2e 匿名登入畫面。 |
| 2 | 已登入但未授權帳號無資料 | PASS（本機） | PGlite：13 表 SELECT 0 rows、INSERT 拒絕、UPDATE/DELETE 不可變更、名冊 RPC 0 rows；UI 顯示尚未授權與聯絡管理員。 |
| 3 | 群組／旅程隔離、NULL-group admin-only | PASS（本機） | PGlite 每個子表含 ticket join 的跨組 SELECT/INSERT/UPDATE/DELETE、搬移列拒絕；trip group 變更拒絕；NULL trip 僅 admin。P0-1 改正常 mock 拒絕斷言，不冒稱實際 PostgREST。 |
| 4 | 唯一 Auth 身分，不能靠 PIN／localStorage 升權 | PASS（本機） | PIN／email 不能直接 SELECT，敏感欄位 UPDATE grant 撤掉，普通成員不能寫群組／關聯／admin RPC；重複 UID 使 admin 也失效。e2e PIN UI absent、舊 key 改 admin 仍為 session 本人。 |
| 5 | verified-email 認領與 admin 管理 | PASS（本機） | SQL 驗證 confirmed_at、完整 email 不分大小寫、非萬用字元；拒絕 mismatch/unverified/ambiguous/member-bound/already-bound；綁定仍用原 member id。admin RPC 授權、名冊本人/admin email。尚未實測 Google／GoTrue 或真正平行連線，表鎖實作由 SQL review 支持。 |
| 6 | 歷史費用／票券／memo／相簿相容 | PASS（本機） | baseline 8 項 + hotfix SQL 測試；仍未綁定的 FixtureShared 可在同組分帳／名冊／票券被引用；UI 回歸保留資料及計算。memo 改安全名冊，P2-5 為正常斷言。真實 543 照片等資料未讀取／未驗證。 |
| 7 | 七條 server API 的真 Auth 與權限 | PARTIAL | requireMember/requireTrip 注入 fakes 的單元測試涵蓋無／壞 token、getUser、未綁定／重複、DB error、群組／NULL/admin、error sanitization；清單匯入逐跳 HTTPS／host／redirect 上限的 3 項 fake-fetch 測試；七 routes 均呼叫 helper，client 送 bearer。e2e 會攔截 proxy，未實際走 Google／R2 或真 token 的 route integration。 |
| 8 | 媒體授權與安全輸入 | PARTIAL | presign 驗 trip/MIME/size、伺服器生成 prefix UUID key；delete 需可存取 photoId/一致 prefix、共享引用檢查、DB row 清理。推定無 uploader；schema 不同即阻擋部署。R2 public URLs／封面仍可能公開、刪除跨系統非原子、長度簽章／實際 R2 未驗證。 |
| 9 | 最小 RLS、Realtime、Storage | PARTIAL | 13 表 RLS、bounded legacy policies、無 TRUNCATE、函式 ownership/search_path、未知 bypass 拒絕交易，均有 SQL 測試。Realtime publication／DELETE payload／token refresh 及 Storage draft 要 staging+production smoke，沒有服務層驗證。 |
| 10 | 可部署、備份與回滾／全回歸 | BLOCKED（正式上線） | forward 重套、rollback→forward、原 ACL 還原、preflight/postcheck 在 PGlite 通過；三份文件及五份 hotfix SQL 齊備。仍缺實際 schema dump／backup restore／供應者 smoke／dependency batch 核對，預設 Turbopack build 另有隔離 symlink 限制。 |

## 指定檢查（最終結果）

| Exact command | Exit／結果 |
|---|---|
| `npm run typecheck` | 0；無診斷。 |
| `npx --offline eslint <全部變更 TS/TSX/MJS 檔> --format json` | 1；4 errors / 3 warnings，全為既有診斷。HEAD 同四個有診斷的檔案為 5 errors / 3 warnings；未新增診斷。新增檔案零診斷。完整檔案參數依 `git diff --name-only` + `git ls-files --others --exclude-standard` 篩選，不含 SQL／文件。 |
| `npm_config_offline=true npx eslint . --format json` | 1；全庫 35 errors / 8 warnings，未進行無關全庫清理。 |
| `npm test` | 0；80 tests / 80 pass / 0 fail，包含 serverAuth 4 項及 Google redirect allowlist 3 項案例。 |
| `npm run test:db` | 0；17 tests / 17 pass / 0 fail（8 baseline + 9 hotfix）。 |
| `npm run test:scripts` | 0；18 tests / 18 pass / 0 fail，含隔離 build snapshot 的 dotenv／artifact 排除。 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | 0；75 cases：67 正常通過、4 既有 expected failures、4 skipped；JSON expected=71 / unexpected=0 / flaky=0；CLI 71 passed / 4 skipped（5.4m）。 |
| `npm run test:e2e:clean` | 0；已移除 Playwright artifacts 及 E2E server snapshots。 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 1；Next 16.5.3 Turbopack 拒絕暫存 source snapshot 外的共用 node_modules symlink，無法解析 next/package.json。沒有下載字型或讀取真實 dotenv。 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build -- --webpack`（補充） | 0；編譯、TypeScript、靜態頁面產生完成。離線字型 test hook，不代表 Google Fonts 真實下載已驗證。 |
| `git diff --check` | 0。 |

## 測試解讀與已知限制

PGlite 模擬 anon/authenticated 角色、auth.users、以 request.jwt.claims/set_config 實作 auth.uid()。初始合成 grants 與 retained broad legacy policy 故意比正式已知 CRUD 更寬，檢驗 guard 不能被舊政策、欄位 grant 或 TRUNCATE 繞過。它沒有真正 GoTrue、PostgREST、Storage、Realtime 或多連線壓力，不取代 PG 17.6／正式 schema 驗證。

瀏覽器 mock 有 synthetic Supabase session、RPC 回應、部分 RLS predicate（包含 INSERT trip 的 group WITH CHECK）、拒絕未帶 bearer 的 REST，外部請求全部 abort；不是 SQL 或 column ACL 的完整模擬。Next 16.5 的 React debug channel 要求同源 `/_next/hmr` WebSocket，只放行這條及舊版 `/_next/webpack-hmr`，其他 WS 仍封鎖。暫存 Next config 關 devIndicators，保留 runtime error overlay。手機支出測試保留可見性及 DOM hit-test，將 layout rect 換算至 visualViewport 後送出原生 touch（表單關閉後 emulation 仍偏移 55px）；桌面保留正常 click，沒有 force click／dispatchEvent／降低斷言。

P0-1 已從 expected failure 改為正常拒絕斷言；P2-5 因安全名冊修復而改正常通過。雙群組歷史結算／相簿測試改用雙群組成員；不同群組的單組使用者不能繼續讀歷史他組資料。P0-B1（手機首頁側欄入口）與 P2-4（手機照片上傳列重疊 BottomTabs）保留既有 expected failure，未以 hotfix 名義改造 UI。iPhone／Pixel 均為 Chromium emulation，不是 WebKit／真機。

`node_modules` symlink 的實裝為 Next 16.5.3，package.json 為 16.1.6。沒有 npm install/ci 或 package lock 修改；release 必須與另批 dependency worker 協調。真實 schema、公開媒體、備份和營運設定的剩餘風險見 [設計](HOTFIX_1_0_DESIGN.md)，套用與 rollback 依 [部署計畫](HOTFIX_1_0_DEPLOYMENT.md)。

## ESLint 實際檔案參數

以下為上表 scoped lint 的完整參數（透過 subprocess argument array 傳入；這裡加 shell quoting 供重跑）：

```sh
npx --offline eslint \
  app/api/photos/object/route.ts \
  app/api/photos/presign/route.ts \
  app/api/places/details/route.ts \
  app/api/places/hours/route.ts \
  app/api/places/import-list/route.ts \
  app/api/places/nearby/route.ts \
  app/api/places/search/route.ts \
  app/login/page.tsx \
  app/members/page.tsx \
  app/page.tsx \
  app/places/page.tsx \
  app/providers.tsx \
  'app/trip/[id]/expense/page.tsx' \
  'app/trip/[id]/plan/page.tsx' \
  features/auth/AuthBridge.tsx \
  features/auth/api.ts \
  features/auth/components/ClaimMember.tsx \
  features/auth/hooks/useSession.ts \
  features/home/tripVisibility.test.ts \
  features/home/tripVisibility.ts \
  features/itinerary/hooks/useOpeningHours.ts \
  features/members/api.ts \
  features/members/hooks/useCurrentMember.ts \
  features/members/hooks/useMemberMutations.ts \
  features/members/hooks/useVisibleMembers.ts \
  features/memo/api.ts \
  features/memo/hooks/useMemoMembers.ts \
  features/photos/api.ts \
  features/photos/hooks/usePhotoMutations.ts \
  features/suggestions/api.ts \
  features/wishlist/api.ts \
  lib/apiGuard.ts \
  lib/googleList.ts \
  lib/supabase/server.ts \
  lib/types.ts \
  scripts/dev/start-e2e-server.mjs \
  scripts/dev/with-isolated-env.mjs \
  stores/session.ts \
  tests/e2e/identity.spec.ts \
  tests/e2e/isolation.spec.ts \
  tests/e2e/memo-expenses.spec.ts \
  tests/e2e/mock.ts \
  tests/e2e/photos.spec.ts \
  'app/trip/[id]/layout.tsx' \
  features/auth/components/LoginScreen.tsx \
  lib/authFetch.ts \
  lib/googleList.test.ts \
  lib/serverAuth.test.ts \
  lib/serverAuth.ts \
  scripts/dev/isolated-build.mjs \
  scripts/dev/isolated-build.test.ts \
  tests/db/hotfix-rls.test.mjs \
  --format json
```
