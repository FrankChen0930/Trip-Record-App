# Phase 1 C3/C4 管理介面

狀態：**C4 管理瀏覽器驗收 Verified（16/16 mock cases）；最新完整 E2E 153 pass／0 fail／4 既有 skip，兩個手機規劃回歸均已通過；整體管理介面仍 Partial，非上線核准**。日期：2026-12-25。基底 HEAD `5562a2b`，分支 `feat/korea-upgrade-phase-1`。正式 Data API 由 Owner 關閉，先套用 hotfix 的安全基線不變；本批未修改或執行 SQL。前次 C4 驗證紀錄保留於下方，最新結果見文末回歸修正節。

## 功能與合約

`NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP=1` 才啟用，其他值及未設定皆關閉。關閉時 `/members`、`/groups` 保留原行為，不呼叫新的 membership／invitation RPC。開啟時原頁移除舊的直接新增／刪除／群組關係操作，管理中心從成員頁進入。判斷只使用 `app_current_membership`，不以舊 `role=admin`、localStorage 或前端自填身分授權。

| 項目 | 狀態 | 實作與限制 |
|---|---|---|
| 管理入口與本群組範圍 | Verified（mock browser） | active Owner 或群組 admin；普通成員無入口，直接造訪拒絕。Owner 不取得旅程 bypass |
| 成員名冊與朋友圈關係 | Partial | 明確投影、依管理群組篩選；其他人狀態及平台角色無可靠讀取合約，顯示「狀態尚未提供」；目前本人可顯示 Owner badge，未綁定身分另標歷史紀錄且不提供刪除 |
| 停權／恢復／封存、任命／解除 admin | Implemented / E2E 未驗證 | 僅 Owner，確認後呼叫 batch-A RPC；伺服器再驗證 active/bound target。未綁定者不能藉 UI 封存，現行 RPC 不支援此狀態轉移 |
| 退出／移除朋友圈 | Implemented / E2E 未驗證 | 確認歷史保留，回報剩餘可見獨立同行旅程並提供連結；非可見旅程不宣稱已列完；需主辦另行撤銷資格 |
| 直接加入既有成員到朋友圈 | Blocked（缺 API） | batch-A 撤銷 group_members 寫入，無新增關係 RPC；改提供指定信箱邀請，由成員明確接受。非直接加入的替代實作完成宣告 |
| 建立、列表、撤銷邀請 | Verified（mock browser：group 目標三模式） | 三目標與三模式；預設 review／7 天／10 人，email_bound 固定 1 人；快速連結轉傳警告；有效／過期／撤銷／額滿、used/total |
| 一次性連結 | Verified（mock browser） | 建立採直接 async 呼叫，不使用 React Query mutation cache；token 只在建立表單 mounted state，隱藏／離頁後不可再次查看；列表無 token，clipboard 由明確按鈕觸發，不使用 analytics 或額外持久化 |
| 歷史身分指定綁定 | Partial | email_bound 可選可見未綁定身分；Owner 可明確確認高權身分綁定，group admin 的跨組／高權限制由 RPC 再驗證；沒有完整的其他人角色投影 |
| 邀請登入／預覽／接受 | Verified（mock browser；不含真 OAuth） | `/invite/[token]` 對未登入與未入會者開放通用介面；RPC 依現合約僅登入後預覽。預覽不接受、不耗席，必須按接受／送出申請。安全錯誤映射過期、撤銷、滿席及信箱不符 |
| 待審核與批次 | Verified（mock browser） | 只查管理範圍 invitation applications，顯示 nickname＋masked_email；最多選 100 筆、確認批准／拒絕，逐人顯示結果；錯誤不假裝空清單 |
| 旅程參與者與 visibility | Verified（mock browser：新增／分享警告／主辦限制） | 側欄「旅程設定」及 `/trip/[id]/settings`，只限 organizer；同群組既有成員加入、移除與群組分享歷史可見警告；owner／admin 不因管理角色取得此權限 |
| 跨朋友圈指定既有成員旅程邀請 | Implemented / E2E 未驗證 | 主辦人設定頁可選可見已綁定的跨組既有成員，以 existingMemberId 建立 review／email_bound 的 trip-only 邀請，7 天／1 人，不提供全站搜尋或新人平台資格 |
| 待整理清單與指派 | Blocked（缺 API） | Owner-only 頁面明示未提供。無群組／主辦人旅程與無 owner 收藏被現行 fence 拒絕，不能用一般 SELECT 的空結果冒充全站清單。沒有可消費的管理讀取／assign RPC |
| 儲存用量 | Placeholder | Owner-only，照片數／bytes／參考容量／統計時間均「尚未提供」，顯示建議 70/85/95% 警告；不執行配額限制，不把外部 URL 當自有 bytes |

## 規格決策

- §0：沿用 `components/ui`、CSS tokens、sky／postcard／aurora 與 BottomTabs；手機優先。載入骨架、明確錯誤、重試、native dialog 鍵盤／焦點及確認操作。資料變更成功後 invalidate，沒有具授權風險的樂觀更新。
- §1.1：管理角色由 memberships API 提供；本群組名單只限可見成員。資料庫仍是最終權限邊界。`app_list_members` 不提供全站名冊搜尋，Owner 能管理不代表能任意讀取他人或旅程資料。
- §1.2：旅程設定只開放主辦人，符合 batch-A 的 `app_can_manage_trip`；群組 admin／Owner 未任主辦仍拒絕。切換 group_shared 先告知後加入者可回看分享的歷史內容，不取得帳務／票券／編輯權。
- §1.3：採建議預設 7 天／10 人，review 預設；email_bound 固定 1 人。RPC 沒有 name 參數，名稱與備註合併到 p_note，不假設資料表另有 name 欄位。列表不回 note，沒有名稱回讀或編輯能力。
- §1.3：Google 登入使用 popup，OAuth `redirectTo` 僅為本站 `/login`，原邀請 token 留在原分頁記憶體／原網址，不加入 OAuth URL、query cache key 或應用紀錄。邀請頁使用 `no-referrer`、noindex；沒有將 token 寫入 sessionStorage/localStorage。登入後回原分頁繼續；真正 OAuth／跨分頁 Auth 傳播與 redirect allowlist 尚待隔離驗收。既有服務端／代理存取紀錄的 token 路徑遮罩需部署前另核實。
- §7.2：歷史歸屬不明維持 admin 待整理，普通頁不擴大可見性；不臆測同行、不改歷史帳務、不重建 missing portions。尚無授權讀取清單時明示未知，不呈現假的空列表。
- §2.2：用量資料未提供時明示未知，僅建議警告而無硬性限制。

**UNVERIFIED production dependencies**：`groups.id/name/created_at`、`group_members.group_id/member_id` 與 `app_list_members` 所依舊欄位仍僅為本機 inferred schema／fingerprints；`group_members.role`、`trips.organizer_member_id/visibility` 與全部 batch-A RPC 依賴尚未上線的 Phase 1 SQL。不應啟用 feature flag 於未確認的環境。其他人 status/platform_role 沒有 SELECT grant 或對應限欄 RPC，本 UI 不直接查這些欄位、不推測 active、不用舊 role 假造 Owner badge。

## C4 瀏覽器驗收修正（2026-12-25）

依正式規格 §1.1／§1.3、[batch-A RPC 契約](MEMBERSHIP_INVITATIONS.md#rpc-契約與-typed-client)，未改產品決策或 SQL：

| 原失敗案例（原行號） | 根因分類與證據 | 修正 |
|---|---|---|
| :22 快速邀請、:58 review、:140 batch failures、:156 email/revoke | App 生命週期錯誤：trace 顯示 preview 已回 200，但畫面維持載入。邀請頁先掛載查詢，AuthBridge 的帳號初始化隨後 cancel/clear，移除了仍被觀察的 query | 已登入邀請頁等待帳號初始化完成後才掛載；未入會者依然可預覽／接受，匿名仍只見通用說明 |
| :108 permission error | Test locator 錯誤：strict mode 同時選到產品 alert 與 Next.js `__next-route-announcer__` | 將錯誤斷言限於 main 的 alert，保留錯誤文字、不可冒充空清單及重試按鈕斷言 |
| :115 過期／撤銷／額滿／信箱不符 | 同一個初始化競態；全頁 alert locator 亦不精確。另有 mock 契約偏差：SQL preview 以 available 回報容量；WRONG_EMAIL 在 accept 檢查 | 過期／撤銷仍模擬 preview symbolic error；額滿回 available=false 且沒有接受按鈕；信箱不符先成功預覽、明確按接受後才回安全錯誤，保留重試入口 |

Phase 1 啟用時 AuthBridge 使用 `app_current_membership` 確認 active，停止呼叫舊 Email 自動認領；旗標關閉沿用舊流程。mock 的舊 claim 精確回傳 `INVITATION_REQUIRED` 文字（不是 exception），新增 browser 斷言確認旗標開啟流程沒有呼叫它。這是 §1.3 指定邀請綁定的接線修正，不是新增認領途徑。

mock preview 不再以 INVITE_FULL 例外取代 `available=false`，成功加入時仍檢查席次。mock 僅涵蓋本機 UI 情境，不是 SQL 的完整替代；真實交易／授權合約由 PGlite suite 驗證。未放寬 timeout、移除案例或新增 skip。

## 測試方式與截圖

React Query 以本人 ID 區分管理資料；帳號切換清除快取與 subscriptions。建立邀請不將 raw token 放 mutation cache；預覽 cache key 使用元件 instance id，不含 token，gcTime=0。測試資料僅 synthetic／example.test，mock 不證明真實 Auth、RLS 或 RPC 已上線。

Playwright 主套件保持旗標關閉，單一 390×844 project 使用旗標開啟的隔離快照。兩個 Next.js server 使用不同 namespace／lock、固定 loopback 設定、dotenv 排除、外網阻擋及離線字型；各限制 2 GiB V8 heap。全套 workers=1、retries=0。正式驗證依序執行；曾誤提前啟動 DB suite，短暫重疊後立即中止（exit 130），待 unit 完成才重新完整執行 DB。沒有安裝依賴或連線 npm registry。

初次截圖檢查發現 WSL 缺少 CJK 字形，離線 Arial fallback 顯示方框。最終 browser process 設定 `FONTCONFIG_FILE=/tmp/trip-record-c4-fonts.conf`，內容如下，僅讀取本機已安裝的 Windows 微軟正黑體；沒有下載／提交字型或修改產品 CSS。`fc-match :lang=zh-tw` 回傳 Microsoft JhengHei。這是本次瀏覽器驗收的本機前置條件。

```xml
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <dir>/mnt/c/Windows/Fonts</dir>
  <cachedir>/tmp/trip-record-c4-font-cache</cachedir>
</fontconfig>
```

截圖清單（本機合成資料；不含真實個資）：

- [管理中心](../../screenshots/phase1-mgmt-hub.png)
- [成員管理](../../screenshots/phase1-mgmt-members.png)
- [建立邀請](../../screenshots/phase1-mgmt-invitation-create.png)
- [邀請預覽](../../screenshots/phase1-mgmt-invite-landing.png)
- [待審核](../../screenshots/phase1-mgmt-pending-approvals.png)
- [sky](../../screenshots/phase1-mgmt-hub-sky.png)
- [postcard](../../screenshots/phase1-mgmt-hub-postcard.png)
- [aurora](../../screenshots/phase1-mgmt-hub-aurora.png)

## 驗證紀錄

歷史：前次 C4 全套 137 pass／15 fail／4 skip，Phase 1 連線埠繼承錯誤已修正；協調者隨後全套 143 pass／9 fail／4 skip。本次先重現管理專案 6 pass／9 fail（exit 1），據 trace／error-context 定位上述問題。一次 focused 啟動因隔離工作區 lock 拒絕（exit 1，未執行案例），執行既有 `npm run test:e2e:clean`（exit 0）後繼續；未繞過 lock guard。

修正後 focused command `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e -- --project=phase1-management`：exit 0，15 pass／0 fail／0 skip，58.2 秒。之後補齊 mock review 接受時的額滿檢查，最終以完整 E2E 驗證。

| 精確命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| 下方完整 `npm_config_offline=true npx eslint ...` | exit 0，0 errors／0 warnings |
| `npm test` | exit 0，474 pass／0 fail／0 skip |
| `npm run test:db` | 完整重跑 exit 0，66 pass／0 fail／0 skip（本機 PGlite）；誤提前啟動的一次已中止 exit 130，不當作成功紀錄 |
| `npm run test:scripts` | exit 0，73 pass／0 fail／0 skip |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | exit 1，150 pass／2 fail／4 既有 skip，7.9 分鐘；管理專案 15/15 pass；shell 先 export 上述 FONTCONFIG_FILE；本輪完整 suite 僅此一次 |
| `npm run test:e2e:clean` | 完整 E2E 前及最終 cleanup 均 exit 0；保留 docs/screenshots 的 8 張要求截圖 |

4 個既有 skip：desktop 的 mobile home／BottomTabs geometry 各 1；兩個 mobile project 的 mouse drag 各 1。沒有新增 skip，管理 project 沒有 skip。

```bash
npm_config_offline=true npx eslint app/members/page.tsx app/groups/page.tsx 'app/trip/[id]/layout.tsx' 'app/trip/[id]/settings/page.tsx' 'app/invite/[token]/page.tsx' app/manage/page.tsx components/Sidebar.tsx features/auth/AuthBridge.tsx features/management/*.ts features/management/*.tsx tests/e2e/mock.ts tests/e2e/phase1-rpc.ts tests/e2e/phase1-management.spec.ts tests/e2e/identity.spec.ts playwright.config.ts scripts/dev/start-e2e-server.mjs scripts/dev/isolated-workspace.mjs scripts/dev/with-isolated-env.mjs scripts/dev/clean-test-artifacts.mjs scripts/dev/isolation.test.ts scripts/dev/e2e-ports.mjs scripts/dev/e2e-ports.test.ts
```

磁碟檢查 `/mnt/d` 可用約 77 GiB，超過 50 GiB reserve；只有固定數量截圖與 bounded Playwright artifacts，無 dump／備份。

完整 E2E 的兩項失敗都在 `tests/e2e/plan.spec.ts:20` 的「adds bucket item and edits itinerary time through UI」，分別是 mobile-pixel 與 mobile-iphone。失敗步驟為第 27 行 click `Synthetic Korea restaurant`；trace／error-context 顯示 sticky 日期表頭及左時間欄攔截 pointer events，45 秒 timeout。管理 project 全部通過，原 9 項管理失敗均未再出現。本次全套的本機字型設定與先前不同；尚未隔離證明字型與這兩項 layout 失敗的因果。不修改 planning 產品碼或放寬點擊斷言，不使用 force click／增加 timeout；遵守完整 suite 僅一次限制，留待協調者另開修正驗收。

8 張截圖均經目視檢查：繁中可讀、三主題與手機 BottomTabs 保留；僅邀請入口頁沿用其獨立版面。全部為 390×844 合成畫面。`git diff --check` exit 0。

## Rollback 與 open items

本批未提交。關閉 feature flag 並重新建置可回到原 members/groups 行為（NEXT_PUBLIC 為建置時設定）；管理 routes 不發新 RPC。此操作不修改資料庫／現有資格，不代替資料庫 rollback。

待協調者處理：經審核的管理名冊狀態／角色投影、直接群組新增關係、legacy 清單與指派 RPC、可信用量來源；真正 Google popup／Auth broadcast／redirect allowlist、正式 schema/grants 與 RLS、token access-log masking、媒體與撤權整合。上述兩項手機規劃頁 pointer interception 已由文末回歸修正節處理。未觸碰正式服務、真實 dotenv、SQL、user tooling；無 commit／push／merge／deploy。


## 本次驗收修正範圍

僅修改 `features/auth/AuthBridge.tsx`、`tests/e2e/phase1-rpc.ts`、`tests/e2e/phase1-management.spec.ts`、本文件及 8 張 `docs/screenshots/phase1-mgmt-*.png`。其餘 C4 檔案是接手時已有的未提交變更，予以保留。字型設定及 bounded 測試 logs 位於 `/tmp`，不納入 repo。

## C4 累計變更檔案

```text
app/groups/page.tsx
app/invite/[token]/page.tsx
app/manage/page.tsx
app/members/page.tsx
app/trip/[id]/layout.tsx
app/trip/[id]/settings/page.tsx
components/Sidebar.tsx
docs/phases/phase-1/MANAGEMENT_UI.md
features/auth/AuthBridge.tsx
features/management/Approvals.tsx
features/management/Entry.tsx
features/management/ExistingTripInvitation.tsx
features/management/Invitations.tsx
features/management/InviteLanding.tsx
features/management/Management.tsx
features/management/OneTimeLink.tsx
features/management/TripSettings.tsx
features/management/api.ts
features/management/hooks.ts
features/management/model.test.ts
features/management/model.ts
features/management/style.css
features/management/ui.tsx
playwright.config.ts
scripts/dev/clean-test-artifacts.mjs
scripts/dev/e2e-ports.mjs
scripts/dev/e2e-ports.test.ts
scripts/dev/isolated-workspace.mjs
scripts/dev/isolation.test.ts
scripts/dev/start-e2e-server.mjs
scripts/dev/with-isolated-env.mjs
tests/e2e/identity.spec.ts
tests/e2e/mock.ts
tests/e2e/phase1-management.spec.ts
tests/e2e/phase1-rpc.ts
```

截圖與驗證結果見上方紀錄。全部保持未提交；受保護的 untracked user files 未修改。

## C4 手機規劃回歸與 settings 拒絕存取（2026-12-25）

本節為上述兩項手機失敗的後續驗證；既有 C4／C4b 變更保留，`tests/e2e/plan.spec.ts` 完全未修改。

**根因證據**：相同未修正工作樹、相同 mobile-pixel 原測試，未設定 `FONTCONFIG_FILE` 時為 4 pass／1 既有 skip（exit 0）；改用前輪驗收的 `/tmp/trip-record-c4-fonts.conf` 後為 3 pass／1 fail／1 既有 skip（exit 1）。失敗仍在原第 27 行餐廳卡片 click。trace 顯示日期表頭／時間欄攔截，截圖顯示 CJK 字形讓頁首換行增高；`h-dvh` 內固定高度地圖、備選池與把手擠壓 `flex-1 min-h-0` 行程表，剩餘可視區域幾乎全被 sticky 日期表頭佔滿。這證明字型環境能觸發原有高度分配缺陷；目前證據不足以把它歸因於 C4 的 Sidebar／AuthBridge／layout 接線，也不能將未帶相同字型條件的 clean HEAD 結果當成等條件比較。

**App 修正與規格**：依 §0 手機優先及既有視覺風格，手機行程表保留至少 16rem 高度，空間不足時面板區可垂直捲動；行程表仍有自己的捲動區與 sticky 日期／時間欄。lg 起維持原本的高度與 overflow 行為。未改字型、主題、CSS tokens、BottomTabs、測試點擊方式或 timeout。使用相同 CJK 設定重跑 focused 原測試為 4 pass／1 既有 skip（exit 0，32.0 秒），原失敗案例 5.9 秒通過。

**Settings 安全審查**：頁面既有 `app_trip_role` 主辦人閘門保留，另明確要求目前 membership 為 active 才查角色及掛載 `TripControls`。依 §1.1／§1.2／§2.1，Owner／群組 admin 不繼承旅程主辦權；非參與者直接造訪 `/trip/<id>/settings` 顯示完整拒絕狀態。新增 E2E 以其他朋友圈的 active 非參與者造訪，延後角色回應以驗證載入期間沒有控制項，再驗證拒絕訊息、沒有 visibility／加入同行者控制項，也沒有讀取 `trips` 或 `app_list_trip_participants`。RLS／RPC 仍為真正授權邊界；沒有新增平台角色 bypass。前述 UNVERIFIED production dependencies 與 hotfix-first 邊界均維持。

正式檢查依序執行，各一次；E2E 使用上述 CJK 字型設定，完整 suite 僅執行一次：

| 精確命令 | 本輪結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm_config_offline=true npx eslint 'app/trip/[id]/plan/page.tsx' features/management/TripSettings.tsx tests/e2e/phase1-management.spec.ts` | exit 0，0 errors／0 warnings |
| `npm test` | exit 0，474 pass／0 fail／0 skip |
| `npm run test:db` | exit 0，66 pass／0 fail／0 skip，本機 PGlite |
| `npm run test:scripts` | exit 0，73 pass／0 fail／0 skip |
| `FONTCONFIG_FILE=/tmp/trip-record-c4-fonts.conf LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | exit 0，153 pass／0 fail／4 既有 skip，6.4 分鐘；完整 suite 僅此一次 |
| `npm run test:e2e:clean` | exit 0，已移除測試 artifacts 與兩個隔離 server snapshots，保留既有要求的 docs/screenshots |

完整 suite 中，原始 `plan.spec.ts:20` 在 desktop／mobile-pixel／mobile-iphone 分別為 3.3／3.2／2.9 秒通過；管理 project 16/16 pass，新增非參與者 settings 案例 1.8 秒通過。4 個 skip 與前輪相同，沒有新增 skip、放寬測試或增加 retries。最終 `git diff --check` 及 `git diff --exit-code -- tests/e2e/plan.spec.ts` 均 exit 0。本輪手機回歸與指定 security review item 已有本機合成瀏覽器證據，沒有以 mock 成功宣稱正式授權已驗證。

Focused commands 均為 `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e -- --project=mobile-pixel tests/e2e/plan.spec.ts`；後兩次另加 `FONTCONFIG_FILE=/tmp/trip-record-c4-fonts.conf`。其中一次字型重現啟動先被既有 isolation lock 拒絕（exit 1，未執行案例）；透過既有 `removeIdleWorkspace` 清理本 checkout 的兩個 bounded E2E snapshots 後繼續，沒有繞過 guard。正式完整 suite 前也只清理這兩個 idle snapshots。`/mnt/d` 本輪可用約 76 GiB，超過 50 GiB reserve。

本輪修改僅 `app/trip/[id]/plan/page.tsx`、`features/management/TripSettings.tsx`、`tests/e2e/phase1-management.spec.ts` 與本文件。未安裝依賴、未連線正式或其他外部服務、未讀取真實 dotenv、未改 SQL／受保護 user files，無 commit／push／merge。Rollback 可僅還原本輪 plan 的兩處 responsive class 及 settings 的 active 條件；不必移除既有 C4 功能或測試。既有管理資料合約與正式整合 open items 仍未驗證。

## Continued implementation（2026-12-25；取代上方 legacy／usage placeholder 狀態）

**IMPLEMENTED / LOCALLY TESTED（合成 unit／PGlite；新增 UI 未做瀏覽器驗收）**：既有可見成員加入朋友圈、Owner／admin 最小待整理清單、受控指派與 Owner 衝突檢查復原、Owner 照片筆數與未知容量卡片已接 typed RPC。只授普通成員；私人旅程不因指派開放；收藏歸屬無來源群組，採 Owner-only 指派。用量門檻為本頁預覽，沒有配額限制或持久化設定。維護模式為 Owner-only 準備 UI stub，醒目顯示尚未啟用；未接再驗證與人類通道前沒有額外權限。

新增 RPC／schema 均 DRAFT，需 005–009 草稿；沿用 membership feature flag、session boundary、components/ui、三主題與 BottomTabs。未執行 build/e2e，舊瀏覽器驗收結果不涵蓋本批畫面。介面及限制見 [SERVER_DATA_LAYER](SERVER_DATA_LAYER.md)，本批精確檢查與完整檔案清單見 [CONTINUED_IMPLEMENTATION](CONTINUED_IMPLEMENTATION.md)。
