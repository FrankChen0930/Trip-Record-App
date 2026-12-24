> **2026-12-24：Phase 0 已開始；現行文件位於 `docs/`，請見 [docs/README.md](docs/README.md)。下方舊章節為歷史快照。**

# STATUS — Travel Record App 重構進度與交接

> 最後更新：2026-07-20（**P6 前半：成員角色 + 身分組可見性**已上線 `cfde22f`，p8/p9 migrations 皆已跑。
> 豆腐=admin 可直接建成員/管身分組；成員只見同組成員；女友上車＝新增成員勾 💘 → 她輸 PIN。
> P2b 仍擱置等成員信箱到齊；P6 後半（email 邀請、RLS 引用 role）依賴 P2b。）
> 用途：任何新的 Claude / Claude Code session 讀這份就能接手，不必重問。
> 完整藍圖見 `REDESIGN_ARCHITECTURE.md`；Auth/RLS 步驟見 `P2_AUTH_RLS_RUNBOOK.md`。

---

## 2026-11-30 — Google 登入

- `/login` 以「使用 Google 帳號登入」為主要入口，使用多色 Google G inline SVG、淺色／aurora 深色品牌按鈕；
  「或」下方保留預設收合的「用 Email 登入連結」表單。Google 導向期間顯示載入文字並停用重複操作。
- `authApi.signInWithGoogle()` 使用 Supabase Google OAuth，`redirectTo` 為目前網站 origin + `/`，
  `prompt=select_account` 讓使用者選擇帳號。沿用既有 session，不新增依賴或要求額外 Google scopes。
- OAuth 回站時，全站元件只檢查一次 URL query／hash 的 `error`／`error_description`，
  轉成友善繁中 toast，並以 `history.replaceState` 清除錯誤欄位（含 `error_code`）；保留其他參數、錨點與成功登入 token。
  未啟用 provider 顯示「Google 登入尚未在後台啟用」。錯誤映射／網址解析為純函式，新增 node:test 測試。
- 側欄登入狀態支援 `user_metadata.avatar_url` 圓形頭像，使用 `referrerPolicy="no-referrer"`、空 alt，
  缺少／無效網址或圖片失敗時回退既有圖示。AuthBridge 的 user_id → email 自動綁定 → PIN 認領流程完全保留。
- **使用者手動設定（本次未操作遠端服務）**：
  1. Google Cloud OAuth consent screen：Audience 選 **External**，並發布為正式狀態（Published／In production）。
  2. 建立 OAuth client，類型選 **Web application**。Authorized JavaScript origins 加入
     `https://trip-record-app.vercel.app` 與 `http://localhost:3000`；Authorized redirect URIs 填入
     **Supabase Auth → Providers → Google 顯示的 Callback URL**（不是本站首頁）。
  3. Supabase Auth → Providers → Google：啟用並填入上述 client ID／client secret。
     **Secret 只存於 Supabase 後台，不放進程式碼、前端環境變數或本機檔案。**
  4. Supabase Auth → URL Configuration → Redirect URLs 加入 `http://localhost:3000/**`，保留既有正式站設定。
  官方參考：[Supabase Google OAuth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)、
  [Google 登入按鈕品牌規範](https://developers.google.com/identity/branding-guidelines)。
- **RLS 未啟用、P2b 仍擱置**：本次不執行 SQL、不新增登入閘門、不部署、不提交／推送；未修改受限設定目錄與 docs/。
- 本機驗證：`npm run typecheck` 通過；`npm test` 全部 16 個測試檔通過（新增錯誤 helper 的 8 個測試案例）；
  新增案例另以 TypeScript stripping 直接執行，8 個案例皆通過。指定修改 TS／TSX 的 ESLint 零診斷（修改前亦為零），
  登入 CSS 解析與 `git diff --check` 通過。`npm run build` 僅因沙箱無法下載 Google Fonts 的 Geist／Geist Mono／Noto Sans TC 失敗。
  未完成瀏覽器三主題視覺／互動或實際 OAuth 驗收，未操作 Google／Supabase 後台。

---

## 2026-11-30 — 地圖改用 Google Maps

- 原本 CARTO raster tiles 現在回傳「API KEY REQUIRED」圖像，導致正式環境所有底圖失效。
  TripMap 改為供應商入口；有瀏覽器金鑰時使用 Google Maps JavaScript API，依官方 inline dynamic library import
  bootstrap 單次載入 maps／marker（weekly、zh-TW、TW），不增加載入器套件。
- 新增 `NEXT_PUBLIC_GOOGLE_MAPS_KEY`：使用獨立瀏覽器金鑰，HTTP referrer 限制為
  `https://trip-record-app.vercel.app/*` 與本機開發網址（例如 `http://localhost:3000/*`；其他埠需明列），
  API 限制為 **Maps JavaScript API**；建議設定每日配額上限。這是建置時的公開環境變數，設定後需重新建置。
- 選填 `NEXT_PUBLIC_GOOGLE_MAP_ID`；未設定時使用 `DEMO_MAP_ID`。
  正式環境請在 Google Cloud Console 建立自己的 JavaScript Map ID，供 AdvancedMarkerElement 使用。
  aurora 使用 Google 深色配置，sky／postcard 使用淺色配置；主題改變時重建地圖並清理舊資源。
- **伺服器專用的 `GOOGLE_PLACES_API_KEY` 保持在伺服器端，不得沿用作瀏覽器金鑰**，不更動既有 Places 搜尋流程。
- 缺少瀏覽器金鑰、程式庫載入失敗／逾時或 `gm_authFailure`（包含載入成功後才回報的驗證失敗）時，
  全部地圖回退 Leaflet + OpenStreetMap 標準圖磚，保留 OSM attribution；aurora 只在圖磚層套用深色濾鏡。
  已移除應用程式中的 CARTO 圖磚網址。
- 保留 MapPoint 與 TripMap 原有呼叫介面、編號／顏色／高亮、hover／focus／click、資訊視窗與已加入按鈕、
  路線、fitKey、focus、idle 中心回呼及容器尺寸設定。新增 gestureHandling，規劃頁設 greedy，其餘 Google 地圖預設 cooperative。
  標記使用原生按鈕支援鍵盤，文字以 DOM textContent 寫入；資訊視窗隨即時資料更新，卸載清理事件、標記與路線。
- 驗證：`npm run typecheck` 通過；`npm test` 全部 15 個測試檔通過；新增純函式測試涵蓋供應商選擇、
  單點／多點視野、編號零與標記顏色／讀屏名稱，另直接執行確認 3 個案例通過。
  離線載入器檢查涵蓋單一 script／快取 Promise／載入參數、成功、載入中與成功後的驗證失敗、網路失敗、逾時與缺金鑰；不呼叫 Google API。
  指定修改 TS／TSX 的 ESLint 零診斷；現有 ESLint 設定不檢查 CSS，另以 Tailwind／PostCSS 編譯通過。
  `git diff --check` 通過。`npm run build` 僅因沙箱無法連線 Google Fonts 下載 Geist／Geist Mono／Noto Sans TC 失敗。
  未以真實瀏覽器金鑰連線驗收 Google 地圖或 OSM 圖磚；本機檢查不代表正式環境 API／計費／referrer 設定已驗證。
- 未新增依賴（保留使用者已加入的 `@types/google.maps`）、未提交／推送、未修改受限設定目錄或 docs/，未操作遠端服務或部署。

---

## 2026-11-30 — 行程細節頁重設計

- 依核准 trip-detail-mockup 重做短封面（桌面 220px／手機 190px）、旅行進度、群組與五個 TransitionLink 快速入口；
  保留 `cover_url`／`trip-detail-cover` 及 `trip-detail-tiles` 的 Phase 3 轉場目標，移除封面捲動視差。
- 日期改為 sticky 橫向卡片，含 Day／日期星期／站數／住宿與今天標籤、aria-pressed 與選取項目捲入視野；
  保留 Day 0 與既有 localStorage 偏好（儲存受限時回退），選日同步 activeDay／新增表單 day。
- lg 起最大 1400px 左時間軸／右 sticky 地圖及今晚住宿；手機為可展開 140px 地圖、時間軸、日末住宿，保留 BottomTabs。
  摘要顯示第一站時間、站數、已取得 OSRM 機車／汽車分鐘數及今晚住宿；時間軸保留交通語意色、編號、路段時間與距離。
- 新增 features/itinerary/components 的 TripHero、DayStrip、DaySummary、DayTimeline、TimelineStop、TravelLeg、StayCard、TicketProgress。
  分類沿用關鍵字並優先辨識 ticket，「OPTIONAL」改為「彈性」；多網址名稱、OpeningHours、常駐編輯／刪除保留。
  票券新增取票進度條／成員狀態，傳連結改為卡內輸入表單，保留每位成員領票與狀態更新。
- DayRouteMap／TripMap 新增 highlightedId／hover／click 介面，頁面不依賴 Leaflet；無座標站仍佔時間軸編號，
  pin 與卡片 hover／focus 雙向高亮，點擊或 Enter／Space 啟動 pin 捲至卡片；Realtime 後同步讀屏編號與名稱，
  座標更新重新 fit。無定位點隱藏地圖並保留可關閉的「去規劃」提示。
- 保留新增／編輯／刪除 Modal、Google 定位、交通預設、試算表匯入、Realtime、載入骨架、空狀態、FAB 與 Sidebar；
  今天有符合目前時間的行程時只自動捲動一次。新樣式使用三主題 tokens（交通／分類／住宿保留語意色），文字至少 11px；
  選日浮現 stagger、地圖定位與捲動尊重 reduced-motion。
- 驗證：typecheck 通過；npm test 全部 14 個測試檔通過，新增 detail.test.ts 涵蓋曆日／閏年／Day 0／今天、
  旅程進度、分類、車程摘要、缺座標編號、目前行程與多網址容錯。指定修改 TS／TSX 的 ESLint 零診斷，無新增問題；
  三主題各 0／1／40 站靜態渲染檢查、Tailwind／PostCSS 編譯與 git diff --check 通過。
  獨立唯讀審查發現的 sticky 捲動祖先、Enter 操作、Realtime 讀屏標籤問題已修正。
  npm run build 僅因 Google Fonts 的 Geist／Geist Mono／Noto Sans TC 無法連線下載失敗；
  本機 Chromium 缺 libnss3.so，未完成實際瀏覽器視覺／鍵盤／動畫驗收，靜態渲染不代表三主題視覺驗收。
- 未新增依賴、未提交／推送、未操作遠端服務或 SQL；未修改 `.claude/`、`.claude-flow/`、`.agents/`、`.codex/`、`docs/`，保留既有工作樹。

---

## 2026-11-30 — 照片穩定瀑布流、全部回憶與桌面支出排版

- 照片網格改為 `features/photos/components/StableMasonry.tsx`：matchMedia 沿用 2／md 3／lg 4 欄，
  依原清單順序和估高選擇最短欄。分配存於固定清單身分與欄數的元件狀態，圖片載入不重新分欄；
  只有清單身分／順序或欄數改變才重建。預設 4:3 保留空間，載入後採自然比例，同欄下方仍可能隨高度差移動。
  使用既有 skeleton-block、縮圖 lazy／async、一次原圖備援及淡入；影片保留播放入口，外部連結與刪除保留。
  刪除按鈕常駐並提供 44px 點擊區，圖片可用鍵盤開啟；Lightbox 每次重開皆從點擊的清單索引開始。
- 旅程 end_date 嚴格早於本地今天才顯示首項「全部回憶」，無結束日期不開放；已結束且無有效偏好時預設開啟。
  每旅程保存最後選擇，localStorage 讀寫均有 try/catch，儲存受限時保留本次工作階段偏好；沿用 Day 0 偏好，
  並納入有照片的其他日期。相簿含 Day 0，按 day、created_at 排序，連續瀑布流及 Lightbox 跨日瀏覽；
  縮圖附 Day 標示，相簿完全隱藏上傳／連結／進度控制，影片 preload=none，仍可刪除。
- 支出頁 lg 起放大內文至 15–16px、小標至少 13px、金額及總額加大、明細與操作區增加間距；
  xl 使用最大 1440px 的左明細／右結算與個人摘要雙欄。手機原有單欄順序與行為保留，欠款紅與自訂分帳橙不變。
  新增樣式沿用三主題語意 token；新動畫尊重 reduced-motion，支出封面視差於 reduced-motion 停用。
- 驗證：`npm run typecheck` 通過；`npm test` 全部 13 個測試檔通過，新增 masonry／album 純函式測試，
  涵蓋依序分欄、等高、已知／無效比例、501 筆、欄數變更、日期邊界、偏好與跨日排序。
  指定全部修改 TS／TSX 的 ESLint 無新增診斷（原 2 errors／3 warnings，現 2 errors／1 warning；
  剩餘為支出頁既有 effect、memoization 與封面 img 診斷）。Tailwind／PostCSS 編譯與 `git diff --check` 通過。
  `npm run build` 僅因無法連線 Google Fonts 下載 Geist／Geist Mono／Noto Sans TC 失敗；未完成瀏覽器視覺與互動實測。
- 未新增依賴、未提交／推送、未操作遠端資料服務或 SQL；未修改 `.claude/`、`.claude-flow/`、`.agents/`、`.codex/`、`docs/`。
  遵循單一寫入者；嘗試啟動 Codex CLI 子程序時初始化遭唯讀檔案系統阻擋，實作由當前 Codex 工作階段完成。

---

## 2026-11-30 — 主題系統 Phase 3：頁面轉場

- 使用瀏覽器 `document.startViewTransition()` 搭配 Next App Router；沒有使用 React ViewTransition 元件或 Next experimental flag。
  `features/transitions/TransitionProvider.tsx` 掛於 `app/providers.tsx`，提供 `navigateWithTransition(href, { origin, sourceEl, kind })`。
  先註冊等待再 push，待 `usePathname()` effect 確認目標路徑後再等一個 RAF；`routeCommit.ts` 設 1200ms 安全上限，
  逾時、取消與卸載皆釋放等待。快速連點略過舊動畫並取消舊導航 callback，避免舊目標覆蓋新目標。
- `TransitionLink.tsx` 保留 Next Link 的預取、href／className／children／onClick、scroll／replace，
  只攔截同源、非目前 pathname 的一般左鍵；修飾鍵、下載、外部網址、其他目標視窗、同頁 query／hash 與被 preventDefault 的點擊維持原行為。
  `navigation.ts` 集中點擊與轉場種類判斷。API 不支援或 reduced-motion 時直接導航；ready／finished／updateCallbackDone 拒絕均有處理，
  同步啟動失敗回退導航。`transitionLock.ts` 與 `features/theme/useAppTheme.ts` 共用鎖，同時間只啟動一個轉場；
  主題切換的圓形揭露限定 `html[data-vt="theme"]`，避免套用到頁面轉場。
- `app/globals.css` 依 `data-app-theme`／`data-vt` 設定動畫，轉場期間另保存 `data-vt-theme`、點擊座標與半徑，結束清除。
  sky 開旅程以點擊點做品牌色圓形揭露（550ms、cubic-bezier(.7,0,.3,1)）；postcard 封面 morph（620ms）及紙張輕移淡入；
  aurora 封面 morph 加青綠光暈，頁面由輕微模糊淡入。明細行程內容使用獨立新快照向上浮現。
  一般頁面 sky 向上 16px 淡入、postcard 舊頁左移／新頁滑入、aurora 模糊淡入與短青綠掃光（300–380ms）。
  ThemeBackdrop／桌面 ThemeSwitcher 各自命名快照並取消動畫；reduced-motion 不播放動畫。
- 首頁 `features/home/components/TripCard.tsx` 三種版面及手機版共用卡片、`HomeSky.tsx` 精選入口、
  `components/Sidebar.tsx`、`components/BottomTabs.tsx`、`app/trip/[id]/page.tsx` 的規劃入口、
  `app/not-found.tsx`／`app/error.tsx` 返回首頁均改用 TransitionLink，外部連結未變更。
  點擊來源封面僅在舊快照前臨時命名 `trip-cover`；舊快照完成後先移除，明細 hero 才於 target 階段使用同名，完成後清除，避免重名。
  `features/trips/hooks/useTrip.ts` 以首頁既有清單快取作 placeholder，保留原本重新查詢，讓明細首個快照已有封面。
- 限制：不支援的瀏覽器直接導航；瀏覽器上一頁／下一頁不攔截、沒有自訂效果。
  路徑提交不代表所有非同步資料或圖片已載入；逾時時可能拍到載入狀態，之後資料仍照常更新。
  轉場中再次導航直接導航，轉場中的主題切換點擊略過；沒有存取或更動遠端資料來驗證。
- 驗證：`npm run typecheck` 通過；`npm test` 全部 11 個測試檔通過（新增 `navigation.test.ts`／`routeCommit.test.ts`，
  涵蓋點擊邊界、種類選擇、提交後 RAF、1200ms 上限、取消與共用鎖）；指定檔案 ESLint 比對修改前無新增診斷，保留原有 3 errors／5 warnings。
  Tailwind／PostCSS 編譯及 `git diff --check` 通過。`npm run build` 僅因無法連線 Google Fonts 下載 Geist／Geist Mono／Noto Sans TC 失敗。
  本機 Chromium 仍缺 `libnss3.so`，無法完成實際瀏覽器動畫、hydration 與返回／前進視覺驗收。
- 未新增 npm 依賴、未提交／推送、未操作遠端服務、未跑 SQL／部署；未修改 `.claude/`、`.claude-flow/`、`.agents/`、`.codex/`、`docs/`，保留原有工作樹。

---

## 2026-11-29 — 主題系統 Phase 2

- 首頁改由 `useAppTheme()` 組裝三種主題版面，桌面使用最大 1440px 容器；lg 以下維持單欄。
  sky 為 40/60 雙欄、可捲動 sticky 精選摘要／倒數／統計／足跡地圖，右側精選寬卡與 2／3 欄旅程網格；
  postcard 為 3／4 欄明信片、固定 ID 旋轉、膠帶、郵戳統計及新增入口；
  aurora 為漸層標題、玻璃統計與橫向公路，提供吸附、滾輪、前後按鈕與方向鍵／Home／End。
  連續滾輪暫停強制吸附，兩端釋放垂直捲動；道路虛線涵蓋完整卡片軌道。
- `features/home/` 集中日期狀態、含首尾日天數、統計、精選排序、時段問候、明信片旋轉與原有可見性規則，
  純函式測試涵蓋未驗證／成員／管理員、群組篩選、日期邊界、閏年與大量旅程。
  頁面保留 state、mutation、上傳與 Modal；共用 TripCard／TripActions，所有尺寸均直接顯示編輯／刪除。
- 新增僅針對可見旅程的照片 HEAD exact count 與快取足跡查詢；空清單不送請求，照片載入／失敗顯示「—」。
  座標以一千筆分頁且驗證經緯度；只有 sky 桌面查詢／掛載既有 dynamic Leaflet，isolate 容器，無座標不顯示地圖。
- 首次 render 與 hydration 先顯示既有 skeleton，掛載與資料就緒後才顯示主題版面，避免 sky 閃現。
  保留群組、跳轉、自動定位進行中旅程、狀態與身分空狀態、FAB、Sidebar、BottomTabs、回頂端及原有操作權限。
  缺少／失敗封面提供本機 token 漸層備援；卡片使用普通 Link、穩定 data-trip-card 與封面 wrapper／轉場預留變數。
  新動效遵守 reduced-motion；左下切換器與頁尾預留空間，未加入 Phase 3 頁面轉場。
- 驗證：typecheck 通過；npm test 共 9 個測試檔通過（新增首頁 2 檔，既有 glob 已涵蓋）；
  指定 ESLint 無新增診斷，從 2 errors／4 warnings 降為原有 1 error／2 warnings（身分初始化 effect、Modal 預覽 img）。
  三種版面各以 0／1／4／40 筆資料做本機靜態渲染檢查，卡片／封面唯一性、操作按鈕與空狀態通過；PostCSS 編譯通過。
  build 因無法下載 Google Fonts 的 Geist／Geist Mono／Noto Sans TC 失敗；Chromium 缺 libnss3.so，
  尚未完成瀏覽器視覺、hydration 與滾動手感實測。獨立唯讀程式審查提出的手機隱藏地圖與滾輪吸附問題已修正。
- 未新增依賴、未提交／推送、未操作 Supabase／R2 等遠端服務、未跑 SQL／部署，未修改受限設定目錄與 docs/；保留原有工作樹。

---

## 2026-11-29 — 主題系統 Phase 1

- `html[data-app-theme]` 支援 `sky` 晴空公路／`postcard` 明信片牆／`aurora` 夜行極光。
  裝置端 `localStorage.app-theme` 保存偏好，預設 sky；head 的同步 inline script 在首屏前驗證白名單，
  儲存被拒或值無效時回退 sky。`useAppTheme()` 以 `useSyncExternalStore` 訂閱同頁自訂事件與跨頁 storage，
  儲存被拒時仍能在當頁切換；不涉及帳戶或遠端設定。
- 三套 token 集中於 `app/globals.css`，sky 保留 Lagoon Teal。新增／補齊
  `--color-on-primary`、`--color-on-ink`、`--color-surface`、`--color-surface-muted`、
  `--color-overlay`、`--color-shadow`、`--color-danger-soft/ink/strong`、`--color-on-danger`、
  `--color-success-soft/ink`、`--color-warning-soft/ink`、`--color-photo-base`、
  `--color-tooltip/on-tooltip`、`--color-hero-glow`、`--gradient-page` 及每主題 `--gradient-hero`。
  `bg-surface`／`text-on-primary`／`text-on-ink` 提供 Tailwind utility；aurora 使用 `color-scheme: dark`。
- Modal／ConfirmDialog／Toast／Skeleton／BottomTabs／Sidebar／Badge／輸入框與卡片改用語意 token。
  品牌按鈕依背景使用主題前景色，明信片與極光採深字；照片／深色 hero／語意實色徽章上的白字保留。
  明信片次要文字 `#7A6A55` 對頁底約 4.95:1、卡片約 5.14:1，符合一般文字 AA。
- 交通、行程分類、欠款紅、自訂分帳橙、群組及地圖 marker 保留原色相。
  aurora 的語意色 50／100／200 階淡底改成與 surface 混色，語意文字提升為同色系淺色；
  群組文字與 ink 混色提高暗底可讀性；實色按鈕 hover 保留白字。獨立 global-error 備援色維持原樣。
- 全站僅一個 `ThemeBackdrop`：sky 雲朵、postcard 暖色模糊光暈、aurora 極光波與星點。
  canvas 邏輯寬度上限 900、DPR 上限 2、最多約 30fps；分頁隱藏暫停，
  reduced-motion 僅畫靜態影格，監聽偏好變更並在切換／卸載清理 RAF 與事件。
  頁面外層透明，body 保留頁底色；封面下方需遮擋照片的內容面板仍保留不透明底。
  規劃頁不顯示背景或桌面切換器，原有面板配置與不透明層保留。
- 桌面（lg 起）左下角圓形入口，z-index 180、尊重 safe-area；popover 可外點／Escape 關閉，
  原生按鈕搭配 `aria-pressed`、鍵盤焦點及三個預覽。桌面回頂端按鈕右移，避免入口重疊。
  手機不增加浮動入口：Sidebar 在 AuthStatus 上方提供「主題」三張預覽卡；頁尾顯示當前主題名稱。
  關閉的 Sidebar 設為 inert，避免鍵盤進入隱藏選項。
- 支援 View Transition 的瀏覽器從點擊選項中心做圓形揭露；不支援或 reduced-motion 時立即切換。
  這是主題切換動畫，頁面間轉場留待 Phase 3。Leaflet 在 aurora 選用 CARTO dark_all，其他主題 Voyager，
  popup 跟隨 surface／ink，標記顏色不變；桌面入口在規劃頁隱藏，不遮擋地圖 attribution。
- 待續：**Phase 2** 首頁依主題設計桌面配置；**Phase 3** 依主題設計頁面轉場。本階段未重排頁面配置。
- 驗證：typecheck 通過；npm test 全部 7 個測試檔通過，主題測試涵蓋解析、清單與首屏腳本的有效／無效／儲存拒絕情況；
  現有 test glob 已涵蓋新檔，不需修改 package.json。指定 ESLint 維持 37 errors／17 warnings，依規則、訊息與數量比對無新增診斷；
  Tailwind／PostCSS 編譯及新 utility 檢查通過。build 僅因 Google Fonts 的 Geist／Geist Mono／Noto Sans TC 無法連線下載失敗。
  瀏覽器缺少 libnss3.so，尚未完成畫面、互動及跨分頁的瀏覽器實測，不能據此宣稱畫面已驗收。
- 指定統計（含 CSS、測試與目錄內文件）：`bg-white` **81 → 6**（剩餘為照片／hero 上的透明白色）；
  六碼色值 **58 → 184**。增加的是集中於 globals.css 的三套 palette／語意修正與預覽色，
  元件原有的 theme-dependent 十六進位色值已改為 token，保留 marker、群組、圖表及獨立錯誤備援色。
- 未新增 npm 依賴、未提交／推送、未操作遠端服務，未修改 `.claude/`、`.claude-flow/`、`.agents/`、`.codex/`。

---

## 2026-11-29 — 規劃頁面板縮放

- 桌面加入地圖／行程與行程／備選池縮放把手；地圖比例 25–75%、行程至少 320px、備選池 200–420px，視窗變動重算限制，容器不足時水平捲動。
- 手機地圖高度可調為 20–70vh；支援 Pointer Capture、鍵盤方向鍵 2%／Home／End、雙擊重設與 localStorage 還原，保留 sticky 時間欄、地圖 isolate 及卡片拖放設定。
- Leaflet 以 ResizeObserver + requestAnimationFrame 更新尺寸；縮放時暫停地圖指標互動，結束／取消／卸載時還原游標與文字選取。
- 驗證：typecheck 與 npm test（6 個測試檔，含新增尺寸邊界／步進／儲存解析測試）通過；指定 TypeScript 檔 ESLint 維持原有 1 error，無新增問題。
  build 僅因 Google Fonts 三種字體無法下載失敗。瀏覽器缺少 libnss3.so，尚未完成拖放回歸及灰色圖磚區域的畫面實測。
- 未新增 npm 套件、未提交／推送、未操作遠端服務或修改代理設定目錄。

---

## 2026-11-29 — Batch 1 穩定性修正 + Batch 2 縮圖與 API 保護

**Batch 1（本機工作樹，尚未提交）**：
- memo 改為每筆 debounce 自動儲存、同筆寫入序列化；核取立即送出，隱藏／卸載 flush，重抓前等待 flush。
  本次另修正受控輸入：onChange 同步寫入草稿快取及 revision，再入列網路儲存，避免編輯中段時游標跳動。
  儲存失敗有 toast、revision 保護的樂觀回復，舊失敗不覆蓋較新草稿。
- 刪除／新增失敗補上樂觀回復與補償清理（包含照片 DB insert 失敗後清理已上傳物件）；
  照片先刪 DB row，再盡力清理 R2。
- expenses／itinerary Realtime 訂閱限定 trip；票券狀態查詢限定旅程，減少跨旅程干擾。
- 新增 error／global-error／not-found 頁；AuthBridge 補強錯誤處理。

**Batch 2（本次）**：
- 不改 DB schema。縮圖 key：`trips/{tripId}/day{N}/{id}_thumb.webp`，由原圖 key 去副檔名後加 `_thumb.webp`。
  新照片另產生長邊 480px、WebP q0.75 縮圖；縮圖失敗只警告，照片網格回退原圖一次。
  Lightbox 維持原圖，影片不變；刪除／上傳補償清理一併盡力清理縮圖。
- 全部七支 API 加 Origin／Referer 同 host 檢查；可選 `ALLOWED_ORIGINS`（逗號分隔完整來源，例如
  `https://example.com,http://localhost:3000`），開發環境允許 localhost。
  缺少／不符來源回 403；PWA share target 仍為 GET `/places` 頁面導航，不受 API guard 影響。
- presign 先以 server anon client 確認旅程存在（不存在回 404）；DELETE 嚴格檢查物件 key，
  原圖或縮圖對應原圖仍被 `trip_photos.storage_path` 引用時回 409，查詢失敗不刪除。
- `scripts/backfill-thumbs.mjs` 由使用者自行執行：先 `npm run backfill:thumbs`（預設 dry-run，僅清單／HEAD），
  確認後 `npm run backfill:thumbs -- --apply` 才補上缺少縮圖。並行上限 4，sharp 僅離線腳本動態載入。
  **本次未執行腳本、未存取遠端資料、未跑 migrations、未部署或提交。**
- API 真正身分驗證仍等待 **P2b**；此批沒有新增登入要求，也沒有啟用 RLS。
- 本機驗證：typecheck 通過；npm test 全部測試檔通過（逐案例模式共 18 項）。
  ESLint 37 errors／17 warnings 皆既有問題，本次修改無新增；build 受環境連線限制，
  無法從 Google Fonts 下載 Geist／Geist Mono，尚未完成建置驗證。

---

## 2026-11-29 — Batch 3 視覺基礎

- 加入 Noto Sans TC（400／500／700／900、swap、不預載），Geist 優先處理拉丁字，
  繁中依序使用 Noto Sans TC／PingFang TC／Microsoft JhengHei；保留 Geist Mono，body 行高 1.6。
- 8／9px 升至 11px，10px 升至 12px；規劃頁固定格線的日期與時間欄保留兩處 10px，
  格內標題及時間徽章保留 11px。移除中文大寫與過寬字距，小字最粗字重降為 bold。
- v2 token 為唯一來源；舊背景、文字與圓角名稱改為相容別名，維持原本圓角尺寸。
  新增邊框、裝飾淡色、次要表面與 hover token，替換重複硬編碼色值；刪除確認無引用的舊 token。
- 次要文字色調整為 `#62736D`：白底約 5.01:1、頁面底約 4.72:1；加深過淡的實際文字並移除其透明度。
  交通／行程分類／欠款紅／自訂分帳橙保留各自色相；地圖 marker 色及獨立 global-error 備援色保留。
- 指定 grep 統計（含目錄內文件）：8px 5→0、9px 54→0、10px 97→2、11px 12→71、13px 1→1；
  六碼色值 219→58（純 TS／TSX／CSS 為 217→56）；uppercase 62→14、tracking-widest 35→9、font-black 84→27。
- 本機驗證：typecheck 通過；npm test 5 個測試檔皆通過；指定 ESLint 維持 37 errors／17 warnings，
  比對規則與診斷後無新增問題；Tailwind／PostCSS 編譯通過。
  build 僅因無法連線 Google Fonts 下載 Geist／Geist Mono／Noto Sans TC 失敗，尚未完成正式建置與手機畫面驗證。
- 保留 Batch 1–2 工作樹，未新增套件、未提交／推送、未操作遠端服務，未修改代理設定目錄。

---

## 專案一句話

環島旅行記錄 Web App（`my-trip-app`）。正在做「前端 + 架構重構 + 功能擴充」。
技術棧：Next.js 16 (App Router, 全 client component) · React 19 · TypeScript · Tailwind 4 ·
Supabase (Postgres + Auth + Storage + Realtime) · TanStack Query · Zustand · dnd-kit ·
leaflet/react-leaflet(P5 地圖) · Google Places API(伺服器代理) · OSRM(交通時間) · xlsx。

---

## 進度總覽

| 階段 | 內容 | 狀態 |
| :-- | :-- | :-- |
| P0 | 地基：design tokens、TanStack Query、Zustand、Supabase client 分層、UI primitives、feature 骨架 | ✅ 完成 |
| P1 | 資料層遷移：journal / members / expenses / groups / 首頁 / trip 主頁 / plan 全改用 feature hooks；結清演算法抽純函式 + 單元測試 | ✅ 完成（photos 頁刻意留給 P3） |
| P2a | Auth 程式：/login(Magic Link)、useSession、綁定橋接（user_id→email→PIN 認領）、SQL、runbook | ✅ 程式完成（含自助 PIN 認領），**尚未啟用** |
| P2b | 開啟 RLS + 未登入導向 /login 閘門 | ⏸ **擱置中**：使用者這幾天陸續讓成員登入綁定，到齊後再做（SQL 已備好） |
| P3 | 照片改存 Cloudflare R2（建 bucket、presigned 上傳、從 Google Drive 遷移約 1.76GB、重寫 photos 頁） | ✅ 完成（2026-07-16；543 檔上線，Drive 原檔留作備份待使用者確認後自行處理） |
| P4 | 視覺重構：把「湖水青旅」設計系統套到所有頁面 | ✅ 完成（2026-07-15；photos 頁除外，留給 P3 重寫時套） |
| P5a | 內建地圖（Leaflet + CARTO tile） | ✅ 完成（2026-07-16；migration 已跑、已上線） |
| P5b | 建議景點 + 交通時間（Google Places + OSRM） | ✅ 完成（2026-07-16；金鑰/env 就緒、端到端實測通過） |
| P5d | 規劃頁互動打磨：雙向拖曳、卡片編輯/刪除、地圖提示（對標 Funliday/去趣） | ✅ 完成（2026-07-16，使用者已試用） |
| P5e | Plan 頁改版：常駐地圖 2/3 + 視窗化行程表 + inline 搜尋/探索/定位 | ✅ 完成（2026-07-16，含 z-index/h-dvh 回饋修正） |
| — | 探索清單 wish_places（/places 頁、來源/發現者/限時/存活檢查、Plan 匯入） | ✅ 完成（2026-07-16；p7 migration 已跑、部署 200） |
| — | 分享入口（PWA share target + /places 預填） | ✅ 程式完成（2026-07-16；**IG 實測待使用者**，iOS 需捷徑） |
| P5c | AI 行程建議 | ⬜ 未開始（最後、可選） |
| P6 | 成員管理與權限：email 邀請成員、身分組分級控制權限（2026-07-15 使用者新需求） | ⬜ 未開始，**依賴 P2b**（權限強制力靠 RLS） |

---

## 架構慣例（之後每頁都照這個，勿回退）

**目錄**：`app/` 只放路由與組裝（薄）；邏輯放 `features/<name>/`：
```
features/<name>/
  api.ts        # 集中此功能的 Supabase 查詢/寫入（頁面不再直接 supabase.from）
  hooks/        # 用 TanStack Query 包成 useXxx（查詢）與 mutation
  components/   # 此功能專屬 UI（目前多為空，P4 會用到）
```

**資料流規範**：
- 伺服器資料一律走 `api.ts` + TanStack Query hook，**頁面裡不要再出現 `supabase.from(...)`**。
- 共用查詢已存在並跨頁複用：`useTrip`、`useMembers`、`useGroups`/`useGroupMembers`（靠 queryKey 共享快取）。
- Realtime 訂閱收在對應 hook 內（見 `features/expenses/useExpenses.ts`、`features/itinerary/useItinerary.ts`）。
- 寫入用 mutation，成功後 `invalidateQueries` 讓相關 key 重抓；需要即時手感的用 `setQueryData` 樂觀更新（見 `features/memo`、`features/plan`）。
- 跨頁小狀態用 Zustand（`stores/ui.ts`、`stores/session.ts`）。
- 設計系統 primitives 從 `@/components/ui` 取（Button/Card/Badge/Input）；顏色用 CSS 變數（見下）。

**設計 tokens（湖水青旅，明亮冷色）**在 `app/globals.css`：
`--color-primary #1D9E75`、`--color-primary-strong #0F6E56`、`--color-primary-soft #CDEEE2`、
`--color-bg-page #F2FAF7`、`--color-surface #FFFFFF`、`--color-ink #1F2A27`、`--color-ink-muted #6B7C77`、
圓角 `--radius-card 12px` / `--radius-control 9px` / `--radius-pill 999px`。舊 tokens 仍在，P4 逐頁換掉。

**遷移一頁的範式**（P1 已做 7 頁，可照抄）：
1. 在 `features/X/api.ts` 寫查詢/寫入；`hooks/` 寫 `useX`(query) 與 mutation。
2. 頁面移除 `fetchData()` 與所有 `supabase.from`，改呼叫 hooks；`loading` 取自 query 的 `isLoading`。
3. mutation 的 `catch` 用型別安全寫法：`error instanceof Error ? error.message : '未知錯誤'`（勿用 `catch (e: any)`）。
4. 跑 `npm run typecheck` 與（若動到帳務）`npm test` 驗證。

---

## 驗證指令

- `npm run typecheck` — 型別檢查（用 `tsconfig.check.json`，見下方環境註記）。
- `npm test` — settle 結清演算法單元測試（`features/expenses/settle.test.ts`，目前 4/4 綠）。
- `npm run lint` — ESLint。
- `npm run build` / `npm run dev` — Next 建置 / 開發。

> **環境註記（重要）**：這些檔案先前是在一個「檔案掛載會間歇截斷寫入」的沙盒環境編輯的，
> 因此 Next 產生的 `.next/dev/types/routes.d.ts` 偶爾會被截斷，讓一般 `tsc` 誤報。
> 為此加了 `tsconfig.check.json` + `env.check.d.ts`，`npm run typecheck` 會跳過 `.next` 只檢查原始碼。
> **在 Claude Code（本機終端機）沒有這個掛載問題**，可以放心直接用 `tsc --noEmit`、`next build`；
> `tsconfig.check.json` / `env.check.d.ts` 留著無妨，不想要可刪。

---

## 目前卡在哪 / 各階段下一步

### P2（Auth + RLS）— 找到登入後讀不到資料的根因，等一個 SQL 步驟（2026-07-15）

**🔴 根因（2026-07-15 確診）：建站初期遺留的 RLS + anon-only policy**
- 專案最初建表時就開了 RLS，policy 只授權 `anon` 角色（見 README「配置正確的 anon 存取權限」）。
- 未登入時走 anon → 一切正常，所以先前誤判「RLS 未開」；
  **登入後**改用 authenticated 角色 → 沒有任何 policy 適用 → 所有表回 `200 []`（不報錯）。
- 症狀對照：認領畫面顯示「所有成員都已被認領」（成員名單被 RLS 濾成空）＝此因；
  先前「登入過的瀏覽器旅程/成員消失、Clear site data 恢復」也是此因
  （清資料＝登出＝變回 anon），**並非**舊 session 殘留——舊結論已修正。
- 已驗證：DB 內 4 位成員 `user_id` 全為 null（沒有被誤認領）；anon REST 查詢正常；
  部署 bundle 為最新版且指向正確 Supabase 專案。

**待辦（接手先看這裡）**：
1. **【使用者手動】Supabase SQL Editor 執行 `supabase/migrations/p2a_disable_legacy_rls.sql`**
   （關閉所有遺留 RLS；腳本內含事前/事後驗證查詢）。跑完不用重寄信，重新整理頁面即可。
2. **完成認領流程 end-to-end 驗證**（原步驟不變）：登入後認領畫面列出 4 位成員（豆腐/芙芙/LuBu/銅魔像）
   → 錯誤 PIN 被拒 → 正確 PIN 綁定成功 → 重新整理不再出現認領畫面 →
   Supabase 查 `trip_members` 確認 `user_id`/`email` 已寫入。
   （注意 email rate limit：內建 SMTP 每小時只能寄 2~4 封；已有 session 就不用重寄。）
3. 其餘 3 位成員陸續登入綁定（**2026-07-15 決定：不趕，這幾天慢慢加，P2b 擱置到到齊為止**）。
   兩種上車方式（現有功能即可，不需新程式）：
   - A：成員自己 /login 寄信登入 → 認領畫面選自己 + 輸入 PIN。
   - B：管理者先在 Supabase Table Editor 幫該成員填 `email` → 對方登入即自動綁定（跳過認領畫面）。
4. 全員綁定後 → 執行 P2b（跑 `p2b_enable_rls.sql` + 加未登入導向閘門 + 移除 localStorage 橋接）。

**2026-07-15 已完成的程式修正**：
- `ClaimMember`：空名單（異常，多為權限問題）與「全被認領」分開顯示，前者提供重試。
- `p2b_enable_rls.sql`：開頭加「drop 掉 public schema 全部舊 policy」，避免撞名 +
  防止遺留 anon policy 讓未登入者繞過 RLS。
- **首頁登入入口完成**：`features/auth/components/AuthStatus.tsx` 放在 Sidebar 底部——
  未登入顯示「登入」連結；已登入顯示綁定成員暱稱（未綁定則 email）+ 登出鈕
  （登出會清 `localStorage.my_member_id`）。

**已驗證正常（排查結論，勿重查）**：
- Vercel Git 整合曾斷線（4/7 後的 push 都沒觸發部署），使用者已重新連結，現在 push 會自動部署。
- 部署 bundle 的 Supabase URL/anon key 與本機一致且有效；資料都在；CORS 正常。
- Supabase 後台：Email provider 已啟用、Site URL 與 Redirect URLs 已設好（trip-record-app.vercel.app）。

**SMTP 註記**：正式讓大家綁定前，若 rate limit 很煩，可在 Supabase → Project Settings → Auth 接自訂 SMTP
（如 Resend 免費額度），限額就能自己調；4 人自用平時夠用，只是測試期密集寄信會撞牆。

#### 原始規劃備忘
- 已完成：`features/auth/`(api、useSession、AuthBridge、components/ClaimMember)、`app/login/page.tsx`；
  `trip_members` 已加 `email`、`user_id` 欄位（**使用者已在 Supabase 執行 `p2a_add_member_auth_columns.sql`**，欄位就位，RLS 未開）。
- **自助 PIN 認領已實作**（2026-07-15）。`AuthBridge` 對應順序：
  1. `user_id` 找成員（已綁定者換 email 也認得）→ 2. email 對得到且未綁定 → 自動綁定 →
  3. 都對不到 → 顯示 `ClaimMember` 全螢幕認領畫面（選未綁定成員 + 輸入 4 位 PIN，
     PIN 與「未被認領」都放在 update 的 where 條件一次驗證）。成功後寫 `localStorage.my_member_id`。
  P2a 期間認領畫面保留「稍後再說」可關閉（RLS 未開，不綁也能用）；P2b 時移除。
- 註：PIN 為明碼且名冊對登入者可讀，認領防「選錯人/誤綁」而非惡意攻擊（朋友團自用可接受）。
- 之後才做 P2b：先確認大家都綁定 → 跑 `supabase/migrations/p2b_enable_rls.sql`（`trip_members` policy 為
  登入者全可讀寫，認領流程開 RLS 後仍可運作，已確認）→ 加「未登入導向 /login」閘門、移除 localStorage 橋接。
- 啟用前提：Supabase 後台需開 Email 登入 provider 並設定 Redirect URLs（見 runbook 階段 A 第 1 步）。

### P3（R2 照片）— ✅ 完成（2026-07-16）

**已完成（2026-07-16）**：
- 使用者已建好 R2：bucket `trip-photos`、API token；憑證在 `.env.local`（`R2_ACCOUNT_ID`/`R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY`/`R2_BUCKET`/`NEXT_PUBLIC_R2_PUBLIC_URL`）。
- 伺服器端：`lib/r2.ts`（S3 client，secret 只在伺服器）＋ `app/api/photos/presign`（簽發 PUT URL，白名單副檔名）＋ `app/api/photos/object`（DELETE，只允許 `trips/` 前綴）。
- 前端：`features/photos/`（api.ts + usePhotos + usePhotoMutations + lib/compress.ts）。
  上傳流程＝瀏覽器 canvas 壓 WebP（長邊 2560、q0.82、EXIF 方向校正）→ presigned PUT 直傳 R2 → insert `trip_photos`。
  影片（mp4/mov）原檔直傳；Lightbox 已支援影片播放。
- **欄位決策（與原規劃不同，勿改回）**：沒加新欄位。沿用 `storage_path`＝R2 key（`trips/{tripId}/day{N}/{id}.webp`）、
  `is_storage=true`；顯示網址由 `photoDisplayUrl()` 用 `NEXT_PUBLIC_R2_PUBLIC_URL + storage_path` 組出（將來換自訂網域只改 env）。
  外部連結照片照舊走 `url` 欄位。
- photos 頁重寫完成：進 feature 層 + TanStack Query、Lagoon Teal、多檔上傳含進度、影片卡片。typecheck/build ✅。
- 遷移：環島 Drive 資料夾（Day 0–7，543 檔＝535 JPG + 8 影片，1.8GB）已全數下載並壓縮上傳到 R2
  （腳本在 session scratchpad：drive_list.py / drive_download.py / compress_upload.py / db_insert.py）。
  DB 寫入（db_insert.py）等公開網址才能跑：`created_at`＝EXIF 拍攝時間（頁面按 created_at 排序＝拍攝順序），
  並會刪掉舊的「Drive 資料夾連結」row（ca640873…）。

**收尾驗證（2026-07-16，全綠）**：
- 使用者已完成：Public Development URL（`https://pub-84a828852afa4fe6ac6fc6de5e5ce4ec.r2.dev`，
  已更新 `.env.local` 的 `NEXT_PUBLIC_R2_PUBLIC_URL`）、bucket CORS、Vercel 五個 R2 env vars。
- 公開網址 HEAD 測試 200 image/webp；CORS preflight（PUT from trip-record-app.vercel.app）204 通過。
- db_insert.py 已跑：543 rows 寫入 `trip_photos`，每日張數 Day0–7 = 31/17/89/93/154/96/61/2
  與 Drive 資料夾一致；舊「Drive 資料夾連結」row 已刪。
- **Google Drive 原檔尚未刪除**：留作備份，使用者在網頁確認後自行決定；
  本機備份在 session scratchpad `drive/`（暫存目錄，會被系統清掉，別當長期備份）。
- R2 用量：約 817 MB / 免費 10 GB。

### P4（視覺重構）— ✅ 完成（2026-07-15）
- 已把湖水青旅 tokens 套到全部頁面：globals.css 主題層（Toast/Modal/Confirm/BottomTabs/badges/hero 漸層）、
  Sidebar/Skeleton/AuthStatus、首頁、members、groups、trip 主頁、plan、memo、journal、expense、SpreadsheetImport。
- 特色元件保留（只換色不動互動）：trip 主頁 3D 日期選擇器、交通色帶、支出墊付進度條、封面視差。
- **語意色刻意保留，勿「統一」掉**：交通工具色（機車藍/汽車綠/火車橙/高鐵紫/步行灰）、
  行程分類卡（食=橙、宿=indigo/紫、移動=indigo、OPTIONAL=藍、票券=amber）、欠款紅、自訂分攤橙。
- 驗證：typecheck ✅ / test 4/4 ✅ / build ✅ / lint 前後同為 65 個 pre-existing 問題（無新增回歸，
  多為 SpreadsheetImport 的 no-explicit-any 與 set-state-in-effect 舊警告，可日後專門清）。
- photos 頁未動（P3 重寫時直接用新設計）。深色模式未做（可後補）。

### P5a 地圖 / P5b 建議景點 — ✅ 完成（2026-07-16）

**使用者已完成（2026-07-16）**：migration 已跑、Vercel 已加 `GOOGLE_PLACES_API_KEY`、
台南備選池 21 筆已補定位、當日地圖已看到。

**架構決策（勿改回）**：
- 金鑰只在伺服器：`lib/places.ts` + `app/api/places/search|nearby`（FieldMask 限縮在低價 SKU、
  maxResultCount 8/12；前端「送出才查」+ TanStack Query 永久快取，控制在每月免費 5,000 次內）。
- 底圖：CARTO Voyager raster tile（免費、免金鑰），**沒有**用 MapTiler/Mapbox（使用者同意，省一把金鑰）。
- 交通時間：OSRM 公開服務（routing.openstreetmap.de，免費免金鑰）——機車/汽車=driving、步行=foot、
  火車/高鐵不估（道路路由不適用）。**沒有**用 Google Directions。
- 舊行程不回填座標（使用者同意「過去的就過了」）；備選池舊項目（台南）靠「補定位」鈕補座標。

**程式落點**：
- `features/map/`：`TripMap.tsx`（Leaflet 封裝，頁面用 next/dynamic ssr:false 載入）、
  `DayRouteMap.tsx`（trip 主頁當日路線卡，無座標點時整卡隱藏）、
  ~~`MapPickerModal.tsx`~~（P5b 時的全螢幕地圖，**P5e 已刪除**，功能併入 `PlanMapPanel.tsx`）、
  `hooks/useOsrmRoute.ts`（useDayTravelTimes：相鄰定位點交通時間，回 `{目的地行程id: leg}`）。
- `features/suggestions/`：`api.ts`（打自家代理）、hooks（usePlaceSearch/useNearby，都是「送出才查」）、
  `PlaceCard.tsx`、`PlaceLocateField.tsx`（trip 主頁行程表單內的定位欄）。
- 資料流：備選池項目定位後 `lat/lng/place_id/address/rating` 入 `trip_bucket_list`；
  拖進行程表時 `useAssignBucket` 把座標一併帶進 `trip_itinerary`；行程表單也可直接定位。
- 驗證已全綠：typecheck / test 4/4 / build / lint（兩頁面既有問題 13→12，新檔案 0 問題）/
  代理端到端 curl 通（赤崁樓、台南牛肉湯）/ OSRM driving+foot 通 / 金鑰不在 client bundle。

### P5d 規劃頁互動打磨 — ✅ 程式完成（2026-07-16）
> 起因：使用者反映「卡片樣式的元素卻不能編輯/刪除/拖曳」，標準對標 **Funliday / 去趣**
> （已存長期記憶 ux-standard：卡片一律要能編輯/刪除/拖曳、操作鈕不能只靠 hover）。

- **雙向拖曳**：plan 頁行程格卡可拖到別格（改天/改時間，`useMoveItinerary` 樂觀更新）、
  拖回備選池（退回備選，保留名稱/備註/連結/座標，`useUnassignItinerary`，與 useAssignBucket 互為鏡像）。
- **點擊編輯**：行程格卡點擊開編輯 Modal（時間/名稱/交通/備註/Google 定位欄）；
  備選池卡點擊開編輯 Modal（名稱/分類/連結/金額/備註），卡上加常駐刪除鈕（confirm 保護）＋定位鈕。
- **主頁小修**：行程卡編輯/刪除鈕改常駐（原 hover 才顯示，手機摸不到）；
  當天沒定位點時顯示可關提示條（引導去定位/去規劃，session 內有效，不寫 localStorage）。
- 驗證：typecheck ✅ / test 4/4 ✅ / build ✅ / lint 既有問題 13→11（新程式碼 0 問題）。
- **後續**：使用者試用後要再討論「整體方便性對標市面 App」的下一輪改善清單。

### P5e Plan 頁改版 — ✅ 程式完成（2026-07-16，使用者已確認開工順序）
- 版面：`[常駐地圖 lg:flex-2] [行程表 lg:flex-1 視窗化內部捲動] [備選池 w-64]`；
  小螢幕上下堆疊（地圖 38vh、行程表 flex-1、備選池 h-56）。
- 新元件 `features/map/components/PlanMapPanel.tsx`：搜尋列（左上）、探索附近（右上）、
  浮動結果卡列（左側，可清除）、補定位模式橫幅；地圖同時畫已排行程點（深青、Day 編號）＋
  備選池定位點（靛藍小點）＋搜尋（青）/探索（橘）結果。
- **MapPickerModal 已刪除**（被 PlanMapPanel 完全取代；要找舊碼看 git history）。
- 行程表格線容器由 `max-w-full overflow-hidden` 改 `w-max`——原寫法會把超出寬度的天數裁掉，
  改後在視窗內雙向捲動（此為既有 bug，順手修）。
- 驗證：typecheck ✅ / test 4/4 ✅ / build ✅ / lint 新程式碼 0 問題。
- **2026-07-16 使用者回饋修正**：(1) 三處地圖容器（PlanMapPanel / DayRouteMap / places 頁）加 `isolate`——
  Leaflet 內部 z-index 400–1000 會蓋過側欄 z-200，isolate 把它關進自己的 stacking context；
  (2) plan 頁根元素 `min-h-screen`→`h-dvh` 鎖視窗高度，行程表/備選池只在面板內捲、地圖不動。

### 探索清單 MVP — ✅ 完成（2026-07-16；p7 migration 已跑，anon REST 查 `wish_places` 回 200）
- 結構：`features/wishlist/`（api + useWishPlaces/wishStatus + mutations + useStaleStatusCheck）、
  `app/places/page.tsx`（地圖＋篩選＋卡片牆＋新增/編輯 Modal）、Sidebar 入口「探索清單」、
  Plan 頁備選池 Compass 鈕＝「從探索清單匯入」（place_id 去重、已結束/歇業降透明度仍可加）。
- 欄位：來源（IG/YT/朋友/去過/其他）＋來源連結、發現者（trip_members）、限時截止日
  （過期前端自動標「已結束」，見 `wishStatus()`）、`business_status`＋`status_checked_at`。
- 存活檢查：`api/places/details` 代理（FieldMask 只取 businessStatus，已實測 OPERATIONAL 回傳正常）；
  進頁自動補查「>30 天未檢查」前 5 筆＋卡片手動重查鈕；Google 查無此點回 `NOT_FOUND` 視同歇業。
- 驗證：typecheck ✅ / build ✅（/places、/api/places/details 已註冊）/ lint 新程式碼 0 問題。

### 分享入口 — ✅ 程式完成（2026-07-16）；**IG 端實測待使用者**（說要之後再測）
- `public/manifest.json` 加 `share_target`（GET → /places，params 對應 shared_title/text/url）。
- /places 頁掛載時讀 `?shared_*` 參數 → 自動開新增表單並預填（從 text 抽 URL、
  依網域自動選 IG/YT 來源、replaceState 清參數防重複觸發）。
- **Android 使用方式**：部署後用 Chrome 開網站 → 選單「加入主畫面（安裝應用程式）」→
  之後 IG 分享選單就會出現本 App。**iOS**：Safari 不支援 share target，
  需建捷徑（接收 URL → 開啟 `https://trip-record-app.vercel.app/places?shared_url=[捷徑輸入]`）。
- 注意：share target 只在**部署版**生效（PWA 需 HTTPS 安裝）。

### 2026-07-20 規劃頁打磨：凍結時間欄 + 主要交通工具 — ✅ 完成（已上線 `bdf5aae`；p10 已跑，
> REST 驗證 default_transport 欄位就位，使用者已自建「阿里山/嘉義」旅程）
> 使用者回饋：(1) 行程表水平捲到 Day 3 時時間欄跟著消失、對不到時間；
> (2) 這次出門開車，不想每張行程卡都手動把機車改汽車。

- **凍結時間欄**：時間欄 `sticky left-0 z-30`、天數列 `z-10→z-40`、左上角落格 `sticky left-0`（雙向凍結）、
  格內 + 鈕 `z-50→z-20`（原本就會蓋到 sticky 天數列，順手修）。
- **主要交通工具（p10）**：`trips.default_transport`（預設'機車'，**使用者要先跑
  `supabase/migrations/p10_trip_default_transport.sql`**）。
  規劃頁 header 新增「主要交通：X」鈕 → Modal 選 機車/汽車/火車/高鐵/步行 +
  可勾「同時套用到現有 N 張行程卡」（bulk update trip_itinerary.transport_type）。
  預設值吃進：`useAssignBucket`/`useInsertItinerary`（帶第二參數 defaultTransport）與
  行程主頁新增表單 resetForm。個別卡片編輯仍可改。
- 驗證：typecheck ✅ / test 4/4 ✅ / build ✅ / lint 9 個全為既有問題（新程式 0）。

### 2026-07-20 Google 地圖清單匯入備選池 — ✅ 完成（已上線 `87960b8`，正式站實測 14 點解析通過）
> 使用者需求：貼 Google Maps「已儲存清單」分享連結（maps.app.goo.gl/…）→ 整份清單倒進備選池。

- **原理（無官方 API，內部端點反解）**：跟隨短連結重導向 → 從最終網址抽清單 token
  （`!2s<token>!3e` 或 `/maps/placelists/list/<token>`）→ 打 `google.com/maps/preview/entitylist/getlist`
  （公開分享清單**免登入**）→ 去掉 `)]}'` 前綴解析巢狀陣列：`root[4]`=清單名、`root[8]`=項目、
  每項 `[2]`=名稱、`[3]`=使用者備註、`[1][4]`=地址、`[1][5][2..3]`=lat/lng。**沒有 ChIJ place_id**
  （只有 CID/feature id），故匯入項 place_id=null，之後可用備選池既有「補定位」鈕補。
  ⚠️ Google 改版格式就會壞——lib 內已包成單一友善錯誤，屆時重新抓一次頁面對欄位即可。
- 程式：`lib/googleList.ts`（host 白名單防 SSRF + 解析）、`app/api/places/import-list`（POST {url}）、
  plan 頁備選池 ListPlus 鈕 → Modal（貼連結→解析→勾選匯入，同名項預設不勾標「已在池中」、
  全選/全取消、名稱含民宿/飯店等自動歸 accommodation 分類）。
- 驗證：typecheck/build ✅、新程式 lint 0 問題（plan 頁剩 1 個 a2adda8 就存在的 set-state-in-effect）、
  本機 next start 實測使用者實際清單（嘉義/阿里山 14 點）解析正確、非 Google 網域被擋。
- 附帶：`bucketList` 包 useMemo（原每 render 新參考，讓下游 memo 失效）。

### 2026-07-20 P6 前半：成員角色 + 身分組可見性 — ✅ 完成（已部署 `cfde22f`；p9 migration 已跑，
> REST 驗證：豆腐=admin、四旅程掛小港人、💘 含豆腐；home/members 部署 200）
> 使用者需求：自己（豆腐）要有絕對掌控權、可直接建立成員（兩天後要跟女友出遊，對方還不在系統內）、
> 成員只能看見同身分組的成員。⚠️ P2b 前這些都只有 UI 層效力（STATUS 既有註記），RLS 開啟後由 policy 補強制力。

- **p9 migration（使用者要先跑）**`supabase/migrations/p9_member_roles.sql`：
  `trip_members.role`（admin|member，預設 member）、豆腐＝admin；
  四個既有旅程 `group_id` 從 null（公開）改掛「小港人」；豆腐加入「💘」身分組（使用者已自行建組，原本 0 成員）。
- **新 hooks**（`features/members/hooks/`）：`useCurrentMember`（localStorage.my_member_id → me/isAdmin）、
  `useVisibleMembers`（admin 全部；member 只看同組成員含自己；未驗證＝空）、
  `useTripMembers`（旅程掛組→該組成員；無組→可見成員。記帳/票券名單用這個，女友旅程不會再列出小港人全員）。
- **頁面權限**：成員頁（列表走可見性、新增/刪除限 admin、刪除鈕改常駐、admin 徽章、新增時可勾身分組——
  `useAddMember` 支援 groupIds，`membersApi.create` 改 `.select().single()` 回傳新 id）；
  身分組頁（非 admin 只見自己的組且唯讀）；首頁（admin 看全部旅程；未驗證身分看不到旅程，空狀態導去輸入 PIN）；
  places 頁發現者名單走可見成員。
- **女友上車流程**：豆腐在成員頁「+ 新增成員」（填暱稱/姓名/PIN、勾 💘）→ 她開網站 → 成員名冊輸 PIN
  → 首頁就只看得到掛在 💘 的旅程。之後要 email 綁定再走 P2a 流程（Table Editor 填 email 即自動綁）。
- 待辦（P6 後半，依賴 P2b）：email 邀請（service role）、RLS policy 引用 role、群組級 editor/viewer（需要再說）。

### 2026-07-19 使用回饋打磨（第一輪）— ✅ 完成（已部署，p8 migration 已跑）
> 使用者實際使用幾天後的回饋，全部完成：

1. **記帳頁**：卡片編輯/複製/刪除鈕改常駐（原 hover 才顯示，手機看不到，違反 ux-standard）；
   自訂分帳卡片直接顯示各人金額（原本要點編輯才看得到）。
2. **Modal 全域修**：`.modal-content` 加 `max-height: calc(100dvh - 2rem)` + `overflow-y: auto`——
   自訂分帳成員多時表單過長，原本超出螢幕且整頁鎖捲動（body overflow hidden）會卡死。
3. **建立旅程不再自動生成每日 21:00「🏨 預計住宿點」預設格**（useSaveTrip 移除、tripsApi.insertItinerary 刪除）；
   並已用 anon REST 清掉 DB 裡 618 筆未動過的舊預設格（location+自動備註都原樣才刪，Content-Range 618/驗證 0 筆殘留）。
4. **住宿卡升級**：`trip_accommodations` 加 `check_in`/`check_out`（p8 migration），`note` 欄位開放編輯；
   規劃頁 AccommodationCell 表單新增入住/退房時間+備註，行程主頁住宿卡顯示三者。
5. **行程卡營業時間**（有 place_id 才有）：`lib/places.ts` `placeOpeningHours()` +
   `app/api/places/hours` 代理（FieldMask 只取 `regularOpeningHours.weekdayDescriptions`，zh-TW）；
   `features/itinerary/hooks/useOpeningHours.ts` 第一次顯示時查一次 → **寫回 `trip_itinerary.opening_hours` 永久快取**
   （空陣列＝查過但無資訊，不重查；控制 Google 配額，每地點一生只查一次）；
   `features/itinerary/components/OpeningHours.tsx`：手機摺疊成一行今日營業時間（點擊展開整週）、md 以上直接全展開、今日高亮。
   已實測 Google 回傳（友利火鍋，中文星期格式正常）。
- 驗證：typecheck ✅ / test 4/4 ✅ / build ✅（/api/places/hours 已註冊）/ 新改動 lint 0 問題。
- **部署順序（重要）**：先在 Supabase SQL Editor 跑 `supabase/migrations/p8_accommodation_hours.sql`
  （加 `trip_accommodations.check_in/check_out` 與 `trip_itinerary.opening_hours`），再 push 部署；
  順序反了住宿儲存與營業時間快取寫回都會因欄位不存在而報錯。

### 🏁 P5 階段收尾（2026-07-17）
- 全部上線：commit `2edcb7c`（28 檔、+2122 行）push → Vercel 自動部署，`/places` 部署驗證 200。
- migrations 皆已執行（p5_map_columns、p7_wish_places，REST 驗證過）；`GOOGLE_PLACES_API_KEY` 本機＋Vercel 就緒。
- **唯一未驗收項**：IG 分享入口實測（使用者說之後再測；Android 要先把部署版「加入主畫面」安裝成 PWA，iOS 要建捷徑——教學可現寫）。
- 下一階段候選（依使用者當時意願）：
  1. 下一輪「方便性對標市面 App」打磨——使用者會收集實際使用的不順手清單再討論。
  2. P2b 開 RLS（等成員全數登入綁定）→ 接 P6 成員管理與權限。
  3. P5c AI 行程建議（最後、可選）。

### P5c AI 行程建議 — ⬜ 未開始（最後、可選）

### P6（成員管理與權限）— 2026-07-15 使用者新需求，排在介面（P4）完成後
> 使用者原話：介面完成之後，前端要能直接操作成員設定，例如「發郵件邀請誰」、
> 「不同身分組有不同的控制權限」。

**⚠️ 依賴**：權限的強制力來自 RLS policy 檢查角色，**必須在 P2b 之後**做；
P2b 前只能做 UI 層的顯示/隱藏（拿 anon key 即可繞過，僅裝飾）。

**6.1 Email 邀請成員**
- 需要 `SUPABASE_SERVICE_ROLE_KEY`（只放 Vercel 環境變數 + 本機 `.env.local`，**絕不進前端 bundle**）。
- `app/api/invite/route.ts`（Route Handler，伺服器端）：
  驗證呼叫者已登入且為 admin → `supabase.auth.admin.inviteUserByEmail(email)` +
  建立/更新 `trip_members`（暱稱 + email）→ 對方點邀請信 → 既有 AuthBridge email 自動綁定直接生效。
- UI：成員名冊頁加「邀請成員」（輸入暱稱 + email），成員列表顯示狀態：未邀請 / 已邀請 / 已綁定。
- 建議此時一併接 Resend 自訂 SMTP（順便解掉內建信箱 rate limit）。

**6.2 身分組權限**
- MVP 先做兩級全站角色：`trip_members.role`（`admin` | `member`）——
  admin 才能：邀請/刪除成員、刪除旅程、管理身分組；member 一般使用。
- 身分組（groups）已控制「看得到哪些旅程」；若需更細，再加 `group_members.role`
  （`editor` | `viewer`）決定該群組旅程能否編輯（等真的需要再做，勿過度設計）。
- 實作兩層：RLS policy 引用 role（升級 p2b 的 policy）＋ 前端依 role 顯示/隱藏操作按鈕。
- 待決事項（做的時候再問使用者）：誰是 admin（預設發起人豆腐？）、
  member 能否自行新增旅程/成員。

---

## 坑 / 注意事項
- **photos 頁已進 feature 層**（2026-07-16 P3 重寫）；全站已無頁面直接 `supabase.from`。
- 刪照片流程：先刪 R2 物件再刪 DB row（`useDeletePhoto`）；R2 免費額度 10GB，這批 WebP 後遠低於上限。
- **pre-existing lint 警告**（set-state-in-effect、封面 `<img>`、少數未用的 lucide import）是原本就有的，不是重構造成的回歸。
- 新程式碼（`features/`）目前 lint 全乾淨；請維持。
- `xlsx` 有已知安全告警但無可直接升級的修補版，**勿跑 `npm audit fix --force`**（會弄壞試算表匯入）；未來可換維護中的替代套件。
- 檔尾行結束符：專案曾出現 CRLF/LF 混雜，建議加 `.gitattributes` 統一。
