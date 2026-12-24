# Hotfix 1.0 acceptance — Review R3 (2026-12-25)

本次只在 `hotfix/1.0-security` 本機修正及驗證。未讀取真實 `.env*`、未連線正式／cloud 服務、未部署／套正式 SQL、未 commit。PGlite、API fakes 與 Playwright mock 均使用合成資料；瀏覽器服務僅 localhost。先前 dependency batch 不變，本次未重新執行網路 audit。

**Owner release decision：Data API 目前 DISABLED。維持停用並部署 app／套 SQL → owner 直接 SQL session 以 caller roles 驗證 → owner 重新啟用 Data API → browser／API／Realtime smoke。任何恢復 unrestricted grants 的 rollback 前必須先停用 Data API。** 本機 PASS 不代表准許正式環境重新啟用。

## Owner 項目 1–10

| 項目 | 驗收結果與本機證據 | 正式 release gate／限制 |
|---:|---|---|
| 1 回滾依賴順序 | `R3-1`：forward → Storage → rollback → forward 成功；同交易先依明確名稱移除 Storage policies，再 public policies／依賴函式／helpers；沒有 `DROP ... CASCADE`。原 ACL snapshot 包含 sequence。 | owner 先停用 Data API；核對實際依賴與備份。 |
| 2 封面 | `R3-2` SQL：INSERT 需 path trip access；UPDATE/DELETE 需 admin 或 trip access + owner UID，原／新位置都受限；legacy 非 admin 拒絕。mock browser：新 trip 回傳 id 後才上傳 `covers/<trip UUID>/<random UUID>.<ext>`。 | Storage schema／舊 policies／bucket public flag 與實際 SDK owner 欄位需核對。讀取未改，public covers 匿名可讀。 |
| 3 Claim | `R3-3`：confirmed email-signup 無 Google identity 拒絕、未驗證 Google 拒絕、verified Google 成功、同 email 第二個 UID 拒絕、已綁定拒絕。email lower/trim，忽略 auth.users email／confirmed timestamp／metadata；原 admin binding RPC 保留。 | Auth provider／signup／email confirmations checklist 必驗。只有 Google 的產品建議停用 Email provider／email-password signup；勿誤關全域 Google 首次建帳。未測真實多連線競爭，SQL table lock 序列化。 |
| 4 Realtime DELETE | `R3-4`：postcheck 列出 publication table names／replica identity 並標示 trip_members／groups／group_members；forward 不改 publication。 | owner 已接受 DELETE primary keys／事件時間可能送給任何 authenticated subscriber；Phase 1 改 server-filtered broadcast。建議 owner 另審移除名冊三表，未執行。需 hostile subscriber smoke。 |
| 5 Sequences | `R3-5`：舊 authenticated UPDATE／USAGE 撤銷；unbound `setval(legacy_sequence,…)` 拒絕。僅 pg_depend 指向 13 表欄位的 sequence 取得 USAGE；不給 SELECT／UPDATE。postcheck 列出三種角色的 grants。 | dump 核對其他 object creators 的 defaults／sequence RPC；USAGE 本身仍可消耗序號。 |
| 6 Photo delete | `R3-6` PGlite：boolean-only SECURITY DEFINER RPC 先檢查 caller 可存取 photo trip，再查所有 trips 的 original／thumbnail aliases，含混合副檔名大小寫與直接 thumbnail 引用；無權 caller 拒絕。route fakes：shared 保留物件仍刪 row、false 才刪 R2、RPC error／非 boolean fail closed。 | 非原子：reference check 後仍可能新增引用；R2／DB 部分失敗需重試／受控清理。真實 R2 未測。 |
| 7 Trip group | `R3-7` unit + browser：member 預設首個本人 group；create/edit 不提供 no-group；無 group 顯示說明並禁建。admin 保留 no-group。 | NULL-group 歷史旅程 admin-only，owner 確認相容性。 |
| 8 Error honesty | `R3-8` unit + browser：roster error 可見、零列 trip UPDATE 顯示權限錯誤且保留表單；trips／itinerary／expenses／members／wish_places mutations 回傳 IDs 並檢查受影響 rows。 | retained restrictive policies 仍可拒絕合法操作；需真實 PostgREST smoke。NULL-owner wishes admin-only。 |
| 9 Deployment／maintenance | `R3-9` unit + browser：404／503／network 顯示「服務維護中，請稍後再試」，與未授權／permission 分開，可 retry 恢復；保留缺 RPC PGRST202 的限定相容路徑。部署文件含 SET LOCAL caller role + 合成 JWT claims SQL gate 與停 API 優先 rollback。 | 停 API 時無正常 DB 功能；正式 owner SQL／enable／smoke 仍未執行。 |
| 10 Login text | `R3-10`：登入文字改管理員預先指定 email 流程，無 PIN 認領承諾；unit + browser 驗證。 | 需與實際 Auth providers 設定一致。 |

## Review R3 disposition

| Finding | Disposition | 回歸證據 |
|---:|---|---|
| R3-1 High | Fixed locally | Storage 依賴造成原 rollback 失敗已重現；新交易可回滾再套用。 |
| R3-2 High | Fixed locally | 跨組 cover 寫入／非 owner 刪除／legacy 拒絕；新 row 後才 upload。 |
| R3-3 High | Fixed locally + owner Auth gate | 原 confirmed email-signup 能 CLAIMED 已重現；改可信 Google identity。 |
| R3-4 Medium | Accepted residual + inventory | publication 未改；DELETE PK／時間 residual 明載，Phase 1 server-filtered broadcast。 |
| R3-5 Medium | Fixed locally | 原 unbound setval 成功已重現；撤銷後拒絕。 |
| R3-6 Medium | Fixed locally, concurrent-reference residual | 全域 aliases RPC + route fakes，保留共享物件仍刪 row。 |
| R3-7 Medium | Fixed locally | member create/edit group default／no-group restriction／無 group 禁建。 |
| R3-8 Medium | Fixed locally | zero-row 及 roster error unit／browser；含 plan 的 itinerary 寫入路徑。 |
| R3-9 Medium | Fixed locally + owner release gate | API-disabled ordering + maintenance/retry browser regression。 |
| R3-10 Low | Fixed locally | 預先指定 email 登入文案。 |

## Exact checks（本批）

| Exact command | Exit／結果 |
|---|---|
| `npm run typecheck` | 0；無 TypeScript 診斷。 |
| `npx eslint <下方完整變更檔案清單> --format json` | 1；4 existing errors／2 warnings；同設定對 HEAD 的對照為 4 errors／3 warnings，無新增 error。新檔案零診斷。 |
| `npm test` | 0；95 tests／95 pass／0 fail。 |
| `npm run test:db` | 0；23 tests／23 pass／0 fail（8 baseline + 15 hotfix，含六項 R3 SQL 回歸）。 |
| `npm run test:scripts` | 0；18 tests／18 pass／0 fail。 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | 0；102 cases：94 正常通過、4 既有 expected failures、4 既有 skipped；CLI 98 passed／4 skipped（5.5m），無非預期失敗。清理 exit 0，已移除 Playwright artifacts／server snapshots。 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 0；隔離 snapshot 的 Next 16.5.3 webpack 編譯、TypeScript、15/15 static pages／build traces 完成；原始 build script 不變。 |
| `git diff --check` | 0。 |

Scoped lint 的四個既有 errors：`app/places/page.tsx`、`app/trip/[id]/expense/page.tsx` 各一個，`app/trip/[id]/plan/page.tsx` 兩個，均為 `react-hooks/set-state-in-effect`。兩個既有 warnings 是 home／expense 的 `@next/next/no-img-element`。比較使用同一份 ESLint config、同一份 node_modules 與暫存目錄中的 HEAD 原始碼，沒有改動測試／config 來放寬規則。

## 回歸測試 RED → GREEN 證據

修正前已執行 R3 測試並確認失敗，再修正並重跑。保留原 HEAD SQL 的重現亦確認：R3-1 因 Storage policy 依賴 `app_is_active_member()` 而 rollback 失敗；R3-3 confirmed email-signup 得到不安全的 `CLAIMED`；R3-5 舊 sequence `setval` 未被拒絕。R3-2 跨組 cover 操作未被拒絕；原 photo route fakes 的 6 項測試有 4 項失敗；原 postcheck 缺 publication inventory。修正後所有上述案例通過。UI／plan 的 focused tests 也先 RED，再 GREEN；完整三尺寸 E2E 覆蓋群組、零列更新、roster error、維護重試與新封面上傳順序。沒有刪除、skip 或降低原測試斷言。

## 測試界線與剩餘風險

PGlite 是 inferred baseline 上的 auth.users／auth.identities／storage.objects 最小 stub，不代表實際 GoTrue／Storage／PostgREST。單連線 claims 測試檢查同信箱只能有一個綁定，沒有模擬同時的兩個 DB sessions。完整 ACL、columns、triggers、extensions、其他 object creators／角色繼承與供應者設定需要 owner schema dump 核對。postcheck 僅回傳物件名稱、privilege metadata 與 aggregates，不讀出應用資料／function body。

Browser mock 有 bearer session 與有限 RLS predicate，對外請求阻擋；不是正式 OAuth／JWT／DB／R2／Realtime 驗證。既有 expected failures／skips 保留，不降低斷言。iPhone／Pixel 是 Chromium emulation，非真機或 WebKit。

已知 public R2 URLs 與 public covers **仍可由匿名使用者讀取**；hotfix 不將媒體改私有。Realtime DELETE 的 primary key／時間 metadata 是 owner 接受的 hotfix residual，不可宣稱 unbound authenticated 完全收不到任何 metadata。R2 刪除／DB row 及引用查核不具跨系統原子性。正式 release 仍需備份復原、schema／Auth gate、SQL caller-role gate，以及啟 API 後 browser／API／Storage／R2／Realtime smoke，詳見 [部署計畫](HOTFIX_1_0_DEPLOYMENT.md) 與 [設計](HOTFIX_1_0_DESIGN.md)。

## ESLint 完整檔案參數

```sh
npx eslint \
  app/api/photos/object/route.ts \
  app/groups/page.tsx \
  app/members/page.tsx \
  app/page.tsx \
  app/places/page.tsx \
  'app/trip/[id]/expense/page.tsx' \
  'app/trip/[id]/memo/page.tsx' \
  'app/trip/[id]/page.tsx' \
  'app/trip/[id]/plan/page.tsx' \
  components/QueryError.tsx \
  features/auth/AuthBridge.tsx \
  features/auth/authorizationFailure.ts \
  features/auth/components/AuthStatus.tsx \
  features/auth/components/LoginScreen.tsx \
  features/expenses/api.ts \
  features/expenses/hooks/useExpenseMutations.ts \
  features/groups/api.ts \
  features/groups/hooks/useGroupMutations.ts \
  features/groups/hooks/useGroups.ts \
  features/home/components/HomePostcard.tsx \
  features/home/components/types.ts \
  features/home/tripGroupSelection.ts \
  features/itinerary/api.ts \
  features/itinerary/hooks/useItineraryMutations.ts \
  features/itinerary/hooks/useOpeningHours.ts \
  features/members/api.ts \
  features/members/hooks/useMemberMutations.ts \
  features/members/hooks/useMembers.ts \
  features/members/hooks/useTripMembers.ts \
  features/members/hooks/useVisibleMembers.ts \
  features/members/rosterState.ts \
  features/photos/lib/deletePhoto.test.ts \
  features/photos/lib/deletePhoto.ts \
  features/plan/api.ts \
  features/plan/hooks/usePlanMutations.ts \
  features/plan/mutations.test.ts \
  features/trips/api.ts \
  features/trips/hooks/useTrip.ts \
  features/trips/hooks/useTripMutations.ts \
  features/trips/hooks/useTrips.ts \
  features/wishlist/api.ts \
  features/wishlist/hooks/useWishMutations.ts \
  features/wishlist/hooks/useWishPlaces.ts \
  lib/mutationResult.ts \
  lib/queryError.ts \
  lib/r3-ui.test.ts \
  tests/db/hotfix-rls.test.mjs \
  tests/e2e/mock.ts \
  tests/e2e/r3-ui.spec.ts \
  --format json
```
