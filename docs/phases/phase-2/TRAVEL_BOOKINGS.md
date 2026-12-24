# Phase 2.5 D2：航班、住宿、交通、票夾與今天

本機實作及 **DB DRAFT / NOT APPLIED**。未連線正式 Supabase、R2、Google 或 Vercel；Data API 仍依 Owner 決策停用。未安裝套件，沿用 worktree 的共用 `node_modules` 連結；未提交或推送；本頁末段另記錄進行中的 travel 合併解衝突驗證。

依據 [正式規格](../../spec/Trip_Record_Phase_1_2_Spec.md) §0.1、§1.2、§2.1–2.3、§5.1–5.4、§7.2、§8，及本批 coordinator scope。本批不宣稱 §5 的進階房型、離線、上傳、即時航班或整體 Phase 2 已完成。

## 模型與權限

草稿：[forward](../../../supabase/phase2/20261226000300_travel_bookings.sql)、[rollback](../../../supabase/phase2/20261226000300_travel_bookings.rollback.sql)。位於 `supabase/phase2/`，不會進入預設 migrations replay。

| 表／檢視 | 用途與讀取權 |
|---|---|
| `flight_segments` + `flight_segment_passengers` | 共用航段、兩端當地時間及 IANA 時區、搭乘者；旅程讀者可讀 |
| `lodging_stays` + `lodging_stay_members` | 一筆多晚住宿、地址、地圖、成員、早餐、取消期限、原幣總價；旅程讀者可讀 |
| `transport_segments` | 簡單方式或完整交通段，兩端時間及時區、估計／時刻表／已查證；旅程讀者可讀 |
| `wallet_items` + `wallet_item_holders` | 標題、使用時間、可選主要紀錄引用、三軌狀態；僅建立者與持有人可讀 |
| `booking_private_details` | 訂位碼、電子機票號、座位、行李、私人金額、平台、票券網址、檔案路徑；僅本人或 `shared_with` 明確授權者可讀，且仍須有該旅程的讀取權 |
| `travel_preparation_status` | 主辦人可看 `trip_id, member_id, category, reservation_status, payment_status, ticket_status`；沒有票券 ID、標題、使用時間、票碼或文件內容 |

匿名沒有任何新表、檢視及 helper 的存取權。管理員沒有私人票券的繞過權。共用表可由旅程編輯者新增／修改；私人資料只能由本人寫入；他人不能自行新增持有人關聯以取得票券。持有人新增由建立者執行，既有成員關聯不提供直接刪除／更新權。私人授權也不等於可編輯他人的私人內容。Phase 1 helpers 存在時，私人讀取另要求同行資格；保留的 holder／grant 不讓群組旁觀者繼續讀票。依 §2.3，封存／完成後本人仍可縮減 shared_with 撤銷授權，但不可修改私人內容或新增授權。

`travel_ref_trip` 僅在呼叫者可讀該旅程時回傳參照旅程 ID，避免利用 helper 得知跨群組歸屬。DB trigger 驗證引用存在、票夾引用同旅程、IANA 時區、正向實際航行時間與不可變擁有者／父旅程。新建表有旅程索引、私人引用索引、索引主鍵及關聯唯一鍵；刪除／回收桶尚未接通，因此本批不授予 DELETE。

**權限前提（上線 gate）**：草稿優先使用 Phase 1 的 `app_can_read_trip` / `app_can_edit_trip`；私人票券與文件另外要求 `app_trip_role` 為 organizer／participant，再檢查本人或明確授權，因此旁觀者不因舊 holder／owner 關係取得私人內容。manual_lifecycle 優先、lifecycle 次之限制 completed／archived 寫入。只有 hotfix 時保留其既有群組協作 fallback；不能將它當作完整 Phase 1 權限。合併後 DB 測試載入 inferred baseline + hotfix + 真正 Phase 1 draft，不再用替代 participant helper。正式 schema 仍僅核實 fingerprints，這些 Phase 1／2 新欄位與 SQL 均未套用 production。

**UNKNOWN / 未驗證欄位**：production 僅有 [SCHEMA fingerprints](../../database/SCHEMA.md)，本批不假設 `trips.organizer_member_id`、lifecycle、start/end timezone 已存在。準備狀態檢視以 `to_jsonb(t)->>'organizer_member_id'` 保守判斷：欄位缺少即零筆，絕不把 admin 當主辦人。合併後 PGlite 從 Phase 1 draft 建立 organizer 欄位，再以合成資料驗證狀態投影。沒有新增或搬動既有正式表欄位。

## UI 與旗標

`NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS=1` 為 Next.js 建置時旗標；其他值／未設定一律關閉。重新建置才會套用。預設不掛載今天卡、不顯示新入口、不查新表；直接前往 `/trip/[id]/wallet` 顯示「旅行票夾尚未啟用」。舊住宿卡、三主題及 BottomTabs 保留。

旗標開啟時，旅程頁有旅行票夾入口；旅行中顯示「今天」卡：下一個行程、本人今天可用票券、今晚住宿／地址／地圖、下一航班或交通。列表不載入私人欄位；點票券才由受 RLS 保護的 query 讀取私人內容。票夾有日期、類別、成員、任一狀態篩選，另有航班、住宿、交通及票券新增／編輯。私人內容另以「僅自己可見」區塊開啟；顯示既有明確授權人數，可逐人勾選授權或取消勾選撤銷；無法由目前名冊核對的既有授權保留，不靜默移除。票券可選擇連結本旅程既有航班、住宿或交通的 ID。

表單只填一般交通方式即可建立交通段。完整交通可填兩端不同時區、月台、估計／時刻表／查證日期；不得將未知方式當作機車。入住／退房各有完整當地日期時間，退房日不算一晚。金額使用既有 `lib/domain/money.ts` 的原幣精度，空白與零元分開，不混幣加總；幣別先沿用 domain 已支援的 KRW、TWD、JPY、USD、EUR。

新增主要紀錄與成員關聯目前是兩次請求：若後者失敗，表單保留已建立 ID／version 供重試，避免重複訂單；不宣稱多請求交易原子性。私人資料另行儲存，並顯示其個別失敗。已儲存主要資料但關閉未完成關聯的表單，須從票夾編輯該筆補連結。

預約、付款與領票／使用互不推導：

| 軌道 | 值與畫面 |
|---|---|
| 預約 | draft 尚未預約、reserved 已預約、cancelled 已取消 |
| 付款 | unpaid 尚未付款、partial 部分付款、paid 已付款、refunded 已退款 |
| 票券 | not_received 尚未領票、received 已領票、used 已使用 |
| 交通時間 | estimate 估計、timetable 時刻表、verified 已查證（必須有 verified_on） |

取消只更新狀態並提示核對行程／付款，不刪帳。所有主要紀錄及私人內容含 `version`；API 更新採 `WHERE id = … AND version = … RETURNING …`，零筆顯示「資料已被他人更新，請重新整理」。DB trigger 統一增加版本及 updated_at。衝突不自動重試覆寫。

## 時間規則與限制

重用 `lib/domain/time.ts` 的 local datetime、IANA validation、toEpoch、durationMinutes、nights，以及 `lib/domain/travel.ts` 的類別／方式／三軌型別，新增 `connectionHints`。當地時間不附裝置 offset 存進 timestamp without time zone，搭配每端時區計算實際時間；表單拒絕 DST 缺口／重複時刻。跨日及短轉機為提示，絕不挪動人工行程。

今天票券按每張自己的時區判斷當地曆日，再按實際 instant 排序；已取消、已使用及本人非持有人排除。住宿以 `[入住當地日期, 退房當地日期)` 選今晚，不要求下午入住時刻已到。首頁僅顯示本人住宿與搭乘航班；共用交通目前沒有逐人成員 join，按旅程共用。

**未驗證旅程時區限制**：舊 trip／itinerary 無可靠時區欄位。若既有 API 回傳有效 start/end_timezone 及 lifecycle／manual_lifecycle，優先採用並排除手動完成／封存。本批相容 fallback 從最早航段出發時區／最晚抵達時區取得，沒有航段時採裝置時區；下一行程優先採本人當晚住宿、最近已抵達航段、起點時區。畫面明示「行程時區依住宿／航段推定，請核對」。這是相容顯示，不能當作多目的地時區已完成；正式切換應接上 Phase 2 destinations／trip boundary 時區與手動完成／封存狀態。今天卡每分鐘更新 current time，亦在 navigation 時計算。

## 舊 trip_accommodations 的對照與遷移路徑

舊表及現有住宿卡完全保留；今晚不搬資料、不自動去重、不回填成員。正式 10 欄指紋有差異待逐欄核對，程式相容來源不等於 catalog VERIFIED。

| 舊欄位 | 將來的對照／需確認 |
|---|---|
| id | 保存 legacy row → stay ID 的可逆對照，不挪用舊 ID |
| trip_id、day | 必須核對 Day 0／Day 1 與旅程起始日，再得當地入住日期 |
| name、map_url | 對應 lodging_stays 名稱、地圖；同名不自動合併 |
| check_in、check_out time | 缺日期／時區，須核對真實訂單及退房日後才組 datetime |
| booking_url | 可能含訂房私人資訊，只能遷至明確本人／授權人的 booking_private_details.ticket_url |
| note | 人工分辨公共介紹與門禁／訂單等私人內容，不能全數當 public notes |
| created_at | 保留來源時間及映射記錄 |

由 Owner 在隔離副本預演：先建立 legacy 映射與異常清單，只對「同一已確認訂單＋連續日期＋已確認時區」合併多晚住宿。成員須來自已確認同行／住宿證據，不把全群組直接當房客。比對筆數、每晚覆蓋、退房日、換宿與私人 URL 權限，保存回復方案後再個別核准切換。

## Owner 套用順序（未執行）

1. 維持 Data API disabled；取得已授權 schema-only catalog 與備份／還原證據，核對 UUID FKs、型別、defaults、grants、PostgreSQL major，尤其 SCHEMA 中 DIFF 的欄位。
2. 先審查及套用 `supabase/hotfix/*` 安全 baseline。新增 travel objects 後，原 hotfix 的未知 view/RPC 掃描可能要求重新審查；**不可直接重跑舊 hotfix、也不可全域放寬 allowlist**。
3. 整合 Phase 1 參與者、group_shared、停權、主辦人與生命週期 helpers，在隔離 PostgreSQL/Supabase 演練此草稿及 RLS；PGlite 不代表完整 Supabase、PostgREST、Auth 或檔案服務已驗證。
4. 人工 review forward，僅由 Owner 在已授權環境套用一次。草稿刻意不含 IF NOT EXISTS，重跑須明確判斷版本，不掩蓋結構差異。索引與查詢計畫依實際資料規模補核對。
5. 以合成資料驗證私有／有限公開／群組分享、停權、撤權、跨組同行、holder／creator／organizer；確認公開 view 不回傳私人欄位。Data API 是否恢復另由 Owner 決定。
6. 旗標開啟並重建之前完成上述 gates；回退先關旗標並重建，再備份新增資料後套用 rollback。rollback 只移除新物件，不修改 hotfix、既有住宿、帳務或相簿；會刪除新增 travel 資料，須另有保存方案。

## 驗收與後續

| 項目 | 本批層級／狀態 |
|---|---|
| B10 | 純函式、PGlite 隱私、mock UI；150 分鐘及私人座位分離。官網／報到入口、緩衝設定及自動時間軸引用待後續 |
| B11 | 多晚資料、夜數及退房日單元、住宿新增 UI；房型／按房間分帳、缺宿／換宿總覽待後續 |
| B12 | mode only 與詳細交通 UI／DB；既有 domain 多段合計繼續適用，多段編輯器待後續 |
| B13 | 今天票券直開、三軌狀態、PGlite organizer 狀態投影；完整 Phase 1、實機及正式授權驗證未執行 |
| B14 | 不宣稱離線可用；文件下載、容量、按裝置隔離與實際斷網驗收屬後續 |

仍需：文件／QR／條碼檔案上傳、受控簽名與文件清理、offline；多人同單交易式寫入；適用成員移除 UI；衝突 UI polish 與歷史／回收桶；目的地時區／trip lifecycle 接合；準備狀態獨立手動勾選；進階住宿／多段交通與完整時間軸引用。現有受控 `file_path` 只是模型欄位，未授予檔案讀取或下載能力。

瀏覽器測試在同一次 `npm run test:e2e` 中啟動兩份不含 dotenv 的隔離快照（flag off／on），worker=1，所有服務回應 mock、外部網路阻擋；以固定合成時鐘演練。`test:e2e:clean` 清理本 worktree 兩份快照，不清除其他 worktree。合成手機截圖目標為 390×844：[today](../../screenshots/phase2-travel-today.png)、[wallet](../../screenshots/phase2-travel-wallet.png)。實際測試結果在下方補記。

## 變更檔案與檢查命令

產品檔案：

- `app/trip/[id]/page.tsx`、`app/trip/[id]/wallet/page.tsx`
- `features/travel/types.ts`、`api.ts`、`hooks.ts`、`selection.ts`、`pricing.ts`
- `features/travel/TodayCard.tsx`、`WalletPage.tsx`、`TravelForm.tsx`、`TravelDetails.tsx`、`travel.css`
- `lib/domain/travel.ts`
- `supabase/phase2/20261226000300_travel_bookings.sql` 及 `.rollback.sql`

測試、隔離環境與證據：

- `features/travel/selection.test.ts`、`pricing.test.ts`
- `tests/db/travel-bookings.test.mjs`、`tests/e2e/travel.spec.ts`、`tests/e2e/mock.ts`
- `playwright.config.ts`
- `scripts/dev/start-e2e-server.mjs`、`isolated-workspace.mjs`、`with-isolated-env.mjs`、`clean-test-artifacts.mjs`、`isolation.test.ts`
- 本文件及 `docs/screenshots/phase2-travel-today.png`、`phase2-travel-wallet.png`（是否產生依下方執行結果）

實際命令（全程未 install）：

```sh
npm run typecheck
npx --no-install eslint features/travel 'app/trip/[id]/page.tsx' 'app/trip/[id]/wallet/page.tsx' lib/domain/travel.ts tests/e2e/mock.ts tests/e2e/travel.spec.ts tests/db/travel-bookings.test.mjs playwright.config.ts scripts/dev/start-e2e-server.mjs scripts/dev/with-isolated-env.mjs scripts/dev/isolated-workspace.mjs scripts/dev/clean-test-artifacts.mjs scripts/dev/isolation.test.ts
npm test
npm run test:db
npm run test:scripts
FONTCONFIG_FILE=/tmp/trip-record-c4-fonts.conf LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e
npm run test:e2e:clean
```

本次瀏覽器驗收延續原有未提交 D2 實作，沒有變更產品行為。依 §5.1、§5.2、§5.4／B10、B13，新增精確當地時間顯示斷言：台北出發 10:00、首爾抵達 13:30（150 分鐘）、首爾住宿入住／退房與 14:00 票券，均保留各段當地時刻及 IANA 時區。§2.1 的版本衝突訊息已正確出現；首輪失敗根因是全頁 `getByRole('alert')` 同時匹配 Next.js 路由播報器，改為限定編輯表單內的 alert，保留原訊息斷言，沒有調高 timeout、刪除或略過測試。

除錯紀錄（僅 travel spec／desktop-chromium）：首輪 exit 1，2 PASS／1 FAIL（上述定位歧義）；第二次呼叫 exit 1、0 案例（前輪隔離鎖殘留）；以 `npm run test:e2e:clean` exit 0 清理後，第三次 exit 0、3/3 PASS（35.6s）。未終止未知程序或刪除活躍工作區。完成截圖檢查後再次執行清理，再開始下列最後一輪循序驗證。

截圖已產生並目視檢查，皆為 390×844 的合成資料：

- [今天](../../screenshots/phase2-travel-today.png)：下一行程、14:00 本人票券、今晚住宿／地址／地圖、下一班航班；沒有私人票碼。
- [票夾](../../screenshots/phase2-travel-wallet.png)：繁體中文、當地日期時間／時區、三軌狀態、開啟票券與編輯入口；手機 BottomTabs 保留。

`FONTCONFIG_FILE` 僅指定既有 `/tmp/trip-record-c4-fonts.conf`，未修改系統字型或系統設定。既有三主題與 CSS tokens 未變更。

| 檢查 | 本次最後結果 |
|---|---|
| typecheck | exit 0 |
| changed-file ESLint | exit 0，無輸出 |
| npm test | exit 0，470/470 PASS；0 skipped |
| test:db | exit 0，50/50 PASS；0 skipped（PGlite） |
| test:scripts | exit 0，70/70 PASS；0 skipped |
| full test:e2e（本輪限一次） | exit 1，141 PASS／2 FAIL／4 原有條件 skipped，9.3m；travel 9/9 PASS |
| test:e2e:clean | exit 0，Playwright 產物及本 worktree 兩份隔離快照已清理 |

正式環境仍未驗證，DB 草稿未套用；Phase 1 授權／生命週期與未核實欄位 gates、實機操作與進階功能限制如上。mock 瀏覽器驗收不能取代正式 RLS／PostgREST 或實機驗收。

**完整回歸尚未全綠（交 coordinator）**：`tests/e2e/plan.spec.ts:20` 的「adds bucket item and edits itinerary time through UI」在 mobile-pixel（45.9s）與 mobile-iphone（45.5s）皆失敗。錯誤位於 line 27 的餐廳卡片點擊：`sticky top-0 z-40` Day 1 表頭／`sticky left-0 z-30` 時間欄攔截 pointer events，直到既有 45 秒 timeout。此為既有規劃頁互動，未在本 D2 範圍修改，亦未提高 timeout、force click、略過測試或重跑完整 e2e。後續須修正手機規劃頁可點擊範圍並另行驗收；不能將本批宣稱為全站 e2e PASS。

4 項 skipped 均為原有 project 條件：desktop 的 mobile-home、mobile-photo BottomTabs 案例，以及 Pixel／iPhone 各一項 desktop mouse-drag baseline；本次沒有新增 skip。D2 travel 共 3 案 × 3 projects = 9/9 PASS，含旗標關閉、新增航班／住宿／簡單交通／私人票券、篩選、今天直開、版本衝突及他人私人資料拒絕。

完整 e2e 原始命令輸出保留於 `/tmp/d2-travel-final-e2e.log`；JSON 結果於清理前另存 `/tmp/d2-travel-final-e2e-results.json`（皆為合成資料）。單元／DB／腳本輸出分別為 `/tmp/d2-travel-final-unit.log`、`/tmp/d2-travel-final-db.log`、`/tmp/d2-travel-final-scripts.log`。清理不刪除交付截圖。

`git diff --check`：exit 0。所有原有 D2 變更保留且未提交；本次新增／修改僅 travel spec、此文件及兩張驗收截圖。


## travel 合併解衝突驗證（2026-12-25）

此節為合併後結果，取代上方 D2 worktree 歷史驗證的全站失敗狀態。目標為 `feat/korea-upgrade-phase-1`，HEAD 保持 `61a64ea`；只暫存，不提交或推送。

- 統一 harness：保留 HEAD 的 `e2e-servers.mjs`／`e2e-ports.mjs`，新增 `travel-mobile`／`e2e-travel` 登錄。共四個 server、六個 project；旗標、埠號、快照 allowlist、鎖與清理均來自同一登錄表。保留雙方全部隔離測試，新增 travel 埠號錯誤／碰撞與 worker URL 驗證。
- 保留 mock 的 Phase 1 RPC、幣別 fixtures、登入切換與 token 追蹤，合入 travel 表、version 及 clockTime。travel 關閉案例移至 `travel-disabled.spec.ts`，仍跑三個原裝置專案；開啟的兩個案例由專屬 travel 專案執行，沿用全部行為斷言。
- 規格 §2.1.6：travel mutation 改用 hotfix `useSessionMutation`，API 及多步表單共用 action 的 `SessionOperation`，切換帳號後中止回應、後續關聯寫入與 UI 完成處理。新增實際 hook／API 延遲回應測試。公開／私人查詢共用 `lib/realtimeConfig` 的可見頁 20 秒輪詢與 focus refresh，不建立 Realtime channel。
- 規格 §1.2、§2.1、§2.3：travel SQL 優先引用現有 Phase 1 read/edit helpers；私人內容另外驗證 organizer／participant 身分。DB 測試載入 inferred baseline + hotfix + 真正 Phase 1 + travel draft，驗證旁觀、跨群組、私人授權、封存及 rollback。
- 規格 §8：規劃頁增加 scroll-padding／scroll-margin，讓捲動與焦點目標避開凍結表頭與時間欄。保留外觀、三主題、BottomTabs 與原測試斷言；沒有 force click、調高 timeout 或新增 skip。Pixel／iPhone 的 `plan.spec.ts` 新增與編輯案例分別 3.0s／3.4s PASS。

依指定順序執行；未安裝套件、未連外服務，未讀取真實 dotenv／credentials。e2e 前 D: 可用約 81.6 GB，高於停止寫入門檻。

| 命令 | 最後結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx --no-install eslint <所有變更的 TS/TSX/MJS>` | exit 0，無診斷 |
| `npm test` | exit 0，627 PASS、0 skipped |
| `npm run test:db` | exit 0，81 PASS、0 skipped；PGlite |
| `npm run test:scripts` | exit 0，112 PASS、0 skipped |
| `FONTCONFIG_FILE=/tmp/trip-record-c4-fonts.conf LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | exit 0；只執行一次，186 PASS／4 既有條件 skipped／0 FAIL，8.5m |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | exit 0；Next.js 16.5.3 webpack 編譯、型別與靜態產生通過，包含 wallet route |
| `npm run test:e2e:clean` | exit 0；Playwright 產物與四個 server 快照清除 |
| `git diff --check` / `git diff --cached --check` | exit 0 |

六個專案：desktop 55 PASS／2 skipped、Pixel 56 PASS／1 skipped、iPhone 56 PASS／1 skipped、Phase 1 16 PASS、currency 1 PASS、travel 2 PASS。4 個 skipped 沿用原有 desktop mobile-only 與 mobile desktop-drag 條件；沒有新增 skip。上方兩張截圖沿用 travel 分支交付，未宣稱本輪重新產生。

輸出保存在 `/tmp/trip-merge-{unit,db,scripts,e2e,build}.log`，另有合成 e2e 摘要 `/tmp/trip-merge-e2e-summary.json`。未驗證 production schema 欄位、遠端服務或實機；SQL 仍為 DRAFT / NOT APPLIED，進階功能與上線 gates 沿用本頁前述限制。

合併結果相對 HEAD 共 32 個變更檔案（含 travel 原分支帶入）：

```text
app/globals.css
app/trip/[id]/page.tsx
app/trip/[id]/plan/page.tsx
app/trip/[id]/wallet/page.tsx
docs/phases/phase-2/TRAVEL_BOOKINGS.md
docs/screenshots/phase2-travel-today.png
docs/screenshots/phase2-travel-wallet.png
features/auth/sessionMutations.test.ts
features/travel/TodayCard.tsx
features/travel/TravelDetails.tsx
features/travel/TravelForm.tsx
features/travel/WalletPage.tsx
features/travel/api.ts
features/travel/hooks.ts
features/travel/pricing.test.ts
features/travel/pricing.ts
features/travel/selection.test.ts
features/travel/selection.ts
features/travel/travel.css
features/travel/types.ts
lib/domain/travel.ts
lib/realtimeConfig.test.ts
scripts/dev/e2e-ports.test.ts
scripts/dev/e2e-servers.mjs
scripts/dev/e2e-servers.test.ts
scripts/dev/isolation.test.ts
supabase/phase2/20261226000300_travel_bookings.rollback.sql
supabase/phase2/20261226000300_travel_bookings.sql
tests/db/travel-bookings.test.mjs
tests/e2e/mock.ts
tests/e2e/travel-disabled.spec.ts
tests/e2e/travel.spec.ts
```

`playwright.config.ts`、`clean-test-artifacts.mjs`、`isolated-workspace.mjs`、`start-e2e-server.mjs`、`with-isolated-env.mjs` 的衝突沿用 HEAD 統一 harness 版本，因此相對 HEAD 無額外 diff；travel 透過登錄表加入。Git 未解決衝突清單為空，保留進行中的 merge，變更均暫存。未追蹤使用者工具檔保持原狀。
