# Phase 1.1：Project health（A01）

- 日期：2026-12-24
- 狀態：Completed（A01 本機／mock 範圍）；保留 KI-N7 穩定性風險與正式驗證邊界
- Branch／基準：`feat/korea-upgrade-phase-1`／`6b55011`；單一 Codex writer，變更未提交
- 授權：使用者本輪明列 Phase 1.1 工作；規格 A01、§0、§8、錯誤狀態 §2.1.6
- 範圍外：正式服務／資料、Auth／RLS／SQL、部署、Git commit／push／merge、P0-1 權限修復、P2-6 多人日記衝突

## 變更與驗收

| ID | 實作與期待 | 證據範圍 |
|---|---|---|
| P2-1 | 修正 effect 衍生狀態、modal/lightbox 開啟生命週期、表單事件初始化、parser explicit-any；忽略 AI tooling | 全 repo ESLint；沒有停用規則 |
| P1-5 | Next／config 同步 16.5.3、官方 SheetJS 0.20.3、定向修補工具鏈 | 本機 npm audit；未代表無所有未知漏洞 |
| P2-4 | 手機照片列使用共用 `--bottom-tabs-height: 4rem` + safe-area + 1rem，BottomTabs min-height 共用 token；desktop 保留 bottom-8 | mock 幾何非重疊斷言；未驗真機 |
| P2-5 | 移除不存在的 trip_members.trip_id 查詢，memo 重用 useTripMembers 群組解析；傳遞 trip/members/group 查詢錯誤 | 個人成員 tab 與 group_members／memos error→retry mock |
| KI-N1 | 手機首頁顯示原有「開啟側欄」，側欄原有 ThemeOptions 可切換主題 | Pixel／iPhone Chromium emulation |
| P2-7 | plan 每個 response 先驗 error；任何失敗不回部分空 board；顯示命名 alert、重試與 loading | 4 unit + 三來源 error→retry E2E |

另外 audit 了所有 feature query hooks：itinerary（含 ticket／stay）、expenses、journal、photos、members、groups、trips、wishlist、home stats 原已 throw Supabase error；Places search／nearby 在非 2xx throw。問題集中在 plan 與 memo-members，以及複合 useTripMembers／useVisibleMembers 的錯誤狀態遺失；本輪補齊傳遞與 memo／plan／expense 顯示。沒有將整個 app 的所有頁面 error UX 視為已全面驗收；Auth useSession 仍有其 loading/session 流程，非本批 list 查詢修復。OSRM 單段失敗刻意略過估值，既有畫面顯示「車程待估」而不填零；opening-hours 查詢已 throw，但包裝 hook 仍回 null，由原有 UI 處理缺少資訊，這兩項 optional enrichment 沒有改成阻擋整個行程的錯誤。

純解析抽至 `features/itinerary/spreadsheet.ts`；四個新增測試保留原有橫／縱邏輯並驗三格式。詳見 [ADR-0006](../../adr/ADR-0006-spreadsheet-parser.md)。既有 P0-1 六個 expected failures 完全保留；只移除 P2-4、P2-5、KI-N1 的 test.fail。

## 相依公告：before／after

以本輪實跑 JSON 為準，修復前 production 9（2 moderate／6 high／1 critical），full 25（1 low／10 moderate／12 high／2 critical）；修復後兩者均 **0**。這是套件節點數，非 GHSA 數；下方逐筆保留 npm via 的 95 個公告記錄（可能同 GHSA 不同範圍）。

| 套件（before 最高 severity） | 鎖定版本 before → after | 相依路徑 | 可達性 | 修復 |
|---|---|---|---|---|
| @babel/core（low） | 7.29.0 → 7.29.21 | eslint-config-next → react-hooks → @babel/core | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| @humanfs/node（moderate） | 0.16.7 → 0.16.8 | eslint → @humanfs/node | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| @typescript-eslint/eslint-plugin（moderate） | 8.57.0 → 8.77.0 | eslint-config-next → typescript-eslint → @typescript-eslint/* | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| @typescript-eslint/parser（moderate） | 8.57.0 → 8.77.0 | eslint-config-next → typescript-eslint → @typescript-eslint/* | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| @typescript-eslint/type-utils（moderate） | 8.57.0 → 8.77.0 | eslint-config-next → typescript-eslint → @typescript-eslint/* | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| @typescript-eslint/typescript-estree（moderate） | 8.57.0 → 8.77.0 | eslint-config-next → typescript-eslint → @typescript-eslint/* | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| @typescript-eslint/utils（moderate） | 8.57.0 → 8.77.0 | eslint-config-next → typescript-eslint → @typescript-eslint/* | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| baseline-browser-mapping（moderate） | 2.10.0 → 2.11.46 | next；eslint-config-next → browserslist | 建置工具可達：Next／browserslist target 查詢；非公開產品參數 | 已修補，audit 0 |
| brace-expansion（high） | 5.0.4 / 1.1.12 → 5.1.6 / 1.1.22 | eslint → minimatch；typescript-eslint → typescript-estree → minimatch | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| browserslist（high） | 4.28.1 → 4.30.0 | eslint-config-next → react-hooks → @babel/core → helper-compilation-targets | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| cross-spawn（critical） | 7.0.6 → 7.1.2 | eslint → cross-spawn | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| flatted（high） | 3.4.1 → 3.6.1 | eslint → file-entry-cache → flat-cache → flatted | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| js-yaml（high） | 4.1.1 → 4.3.3 | eslint → @eslint/eslintrc → js-yaml | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| minimatch（moderate） | 10.2.4 / 3.1.5 → 11.0.22 / 3.1.5 | eslint-config-next → typescript-eslint → typescript-estree | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| nanoid（high） | 3.3.11 → 3.3.20 | next／@tailwindcss/postcss → postcss → nanoid | 建置鏈可達：PostCSS 產生識別碼；產品未直接呼叫 non-secure／custom size API | 已修補，audit 0 |
| next（critical） | 16.1.6 → 16.5.3 | 直接 dependencies | 有條件可達：App Router／RSC 與框架預設路由；各公告條件見下表 | 已修補，audit 0 |
| picomatch（high） | 2.3.1 / 4.0.3 → 2.3.2 / 4.0.7 | eslint-config-next → import-resolver-typescript → tinyglobby；eslint-plugin-next → fast-glob → micromatch | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| postcss（high） | 8.4.31 / 8.5.8 → 8.5.23 | next → postcss；@tailwindcss/postcss → postcss | 建置期可達：Tailwind／Next 處理 repo CSS；非產品使用者輸入 | 已修補，audit 0 |
| semver（moderate） | 7.7.4 / 6.3.1 → 7.8.6 / 6.3.2 | typescript-estree／is-bun-module／eslint-plugin-react／@babel/core；next → sharp | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| sharp（high） | 0.34.5 → 0.35.6 | next → sharp | 條件可達：Next image optimizer；目前封面 Image 使用 unoptimized，其他動態照片原生 img；公開 optimizer 的部署可達性未實測 | 已修補，audit 0 |
| source-map-js（high） | 1.2.1 → 1.2.4 | next／@tailwindcss/postcss → postcss；@tailwindcss/node | 建置期可達：CSS source maps；產品未接受外部 source map | 已修補，audit 0 |
| typescript-eslint（moderate） | 8.57.0 → 8.77.0 | eslint-config-next → typescript-eslint → @typescript-eslint/* | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |
| ws（high） | 8.19.0 → 8.23.4 | @supabase/supabase-js → realtime-js → ws | 條件可達：Supabase Realtime 用戶端的 Node WebSocket 分支；一般瀏覽器用原生 WebSocket，未證明可直接輸入公告參數 | 已修補，audit 0 |
| xlsx（high） | 0.18.5 → 0.20.3 | 直接 dependencies | 可達：使用者選取的 XLSX／XLS／CSV 於瀏覽器解析 | 已修補，audit 0 |
| zod（high） | 4.3.6 → 4.6.7 | eslint-config-next → react-hooks → zod | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 已修補，audit 0 |

React／React DOM 維持 **19.2.3**。Next 16.5.3 是本輪 `npm view next versions --json` 中最新無 prerelease 的 16.x；engines 為 Node >=20.9、peer React ^19.0.0，符合本機 Node 24.19.0。registry 套件沒有逐次 16.2–16.5 release changelog；已讀套件內 version-16 guide 與 same-major upgrade 指引，沒有套用 15→16 codemod 或 Future Defaults。型別、Next build 與 mock 會驗證本 app 的實際相容性；不宣稱已讀取外站 release notes 或驗證正式站。

### 定向修補與 overrides

僅執行固定版本 install：Next／eslint-config-next／官方 tarball 與 ESLint 9.39.5。沒有 audit fix、force、npm update、刪 lockfile 或頂層 major upgrade。Next 更新同時帶入新版 PostCSS、sharp、nanoid、baseline-browser-mapping；ESLint config 鏈帶入 @babel/core、browserslist、zod，ESLint patch 帶入 js-yaml 4.3.3。

對仍被舊 lock 固定的間接依賴以精準 overrides 保持可重現；所選版本符合父層原有 semver 範圍；以 lockfile 解析實際相依邊，19 條檢查均符合（0 incompatible），npm ls --all exit 0。typescript-eslint 的 8.x minor 讓它自己採用已修正的 minimatch 11，minimatch 10 仍落在公告影響範圍，無法只以該 major 修復，因此由相容父層更新至 11.0.22，沒有強制將 minimatch 10 override 成不相容 major。

| override selector | 版本 | 相容／理由 |
|---|---|---|
| @humanfs/node | 0.16.8 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |
| typescript-eslint | 8.77.0 | 父層允許 ^8；由 parser 父層解決 minimatch／types 鏈 |
| brace-expansion@^1.0.0 | 1.1.22 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |
| brace-expansion@^5.0.0 | 5.1.6 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |
| cross-spawn | 7.1.2 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |
| flatted | 3.6.1 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |
| picomatch@^4.0.0 | 4.0.7 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |
| semver@^6.0.0 | 6.3.2 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |
| semver@^7.0.0 | 7.8.6 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |
| source-map-js | 1.2.4 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |
| ws | 8.23.4 | 限定既有 major／minor 範圍的修補；完整 npm ls 無 invalid |

ESLint 9.39.5 registry 標為不再支援；本批依禁止 major 升級保留 9.x，audit 已無公告。後續規劃 ESLint 10 前另驗 Next config 相容性。官方 SheetJS tarball 固定完整 URL 與 integrity；其安全範圍另以 GHSA 版本核對，不只依賴 audit 的 tarball 辨識。

## ESLint suppressions 與 warnings

**eslint-disable 清單：無（0）**。新增 0，並移除既有三個 hooks exhaustive-deps suppression 與三個 no-img-element suppression。三個 dependency suppression 改為正確 closure 或直接衍生 map points。

剩餘 6 個 warnings 都是 `@next/next/no-img-element`，保持原生載入以保留既有行為：

| 位置 | 保留理由 |
|---|---|
| app/page.tsx | 編輯預覽含本機／動態封面，避免引入 optimizer 請求及 URL 限制 |
| app/trip/[id]/expense/page.tsx | 動態外部封面與視差比例 |
| components/Lightbox.tsx | 使用者照片原尺寸與動態來源 |
| features/auth/components/AuthStatus.tsx | Google avatar 的 referrerPolicy 與 onError 回退 |
| features/itinerary/components/TripHero.tsx | 動態封面與既有 morph 節點 |
| features/photos/components/StableMasonry.tsx | 縮圖自然尺寸、原圖一次備援與穩定欄位 |

AI tooling ignores：.claude、.agents、.claude-flow、.swarm、.codex、docs/superpowers、指定 setup shell 檔；未改任何這些使用者檔案。

## 測試結果

| command | Exit／結果 | Phase 0 → 本批／限制 |
|---|---|---|
| `npm run typecheck` | 0，零診斷 | PASS → PASS |
| `npx eslint .` | 0；0 errors／6 warnings | 產品 33 errors／8 warnings → 0 errors／6 原生圖片 warnings；full tooling 忽略 |
| `npm test` | 0；81 pass／0 fail／0 skip | 73 → 81；新增 plan 4＋spreadsheet 4 |
| `npm run test:db` | 0；8 pass／0 fail／0 skip | 8 → 8；in-memory inferred schema，非正式 RLS |
| `npm run test:scripts` | 0；17 pass／0 fail／0 skip | 17 → 17；guard／backup 純合成測試 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | 0；90 案例：80 pass／6 expected／4 skip／0 unexpected | Phase 0 66：49 pass／13 expected／4 skip |
| `npm run test:e2e:clean` | 0；最終結果統計後已清理 | 固定 artifacts＋本 checkout hashed snapshot |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 0；Turbopack compile／typecheck／15 頁 prerender 通過 | PASS → PASS；dotenv-free snapshot、離線字型 |
| `npm audit --omit=dev` | 0；found 0 vulnerabilities | 9 → 0 |
| `npm audit` | 0；found 0 vulnerabilities | 25 → 0 |
| `npm ls --all`／overrides range 核對 | 0；19 邊均相容，無 invalid | optional peer 未安裝不是 invalid 或漏洞 |
| `git diff --check` | 0 | 無空白錯誤 |

最終完整 mock：2026-12-24T15:42:13.262Z 開始，374.204 秒；30 unique cases／90 project cases，zero retries。Playwright 的「86 passed」包含六個 expected failures，不能當成 86 個一般通過。

| 專案 | Pass | 非預期失敗 | 預期失敗 | Skip |
|---|---:|---:|---:|---:|
| desktop-chromium | 26 | 0 | 2 | 2 |
| mobile-pixel | 27 | 0 | 2 | 1 |
| mobile-iphone | 27 | 0 | 2 | 1 |
| **Total** | **80** | **0** | **6** | **4** |

瀏覽器為單一 worker、zero retries，Pixel／iPhone 均為 Chromium emulation；四個原有 platform skips 保留。最初兩次完整 run 在定位框架 hydration／新測試 alert locator 問題時中止，未計成通過；之後 87 run 通過，再以最終新增 locate case 與地圖狀態修正版本重跑 90。首次 90 run 在 Pixel 支出案例遇到自動 nearest-edge 捲動把編輯鈕留在固定 BottomTabs 下而逾時，trace 已定位；改為先原生 scrollIntoView 到中央，再執行一般 click，保留全部 payload 斷言，沒有 force／skip／加 timeout。該 run 中止後重新執行完整 90。Next 的 route announcer 也有 alert role，錯誤面板加入命名「載入錯誤」，新測試精確定位產品面板，沒有用 first() 忽略歧義或刪減錯誤斷言。

## 建置與 harness 相容性

Next 16.5 預設 React debug channel 會經 HMR WebSocket 傳遞 Flight debug 資料；harness 封鎖所有 WS 時 hydration 會停住。只在 snapshot 的 next.config 將 reactDebugChannel 關閉，同時關閉 agentRules／agentUpgrade 自動工具。產品 next.config 與 loopback／外部 request／WS guards 保留。

另一 worktree 的既有 harness 會清理全域 trip-record-e2e-*，造成互相刪目錄；改用 checkout hash 的 trip-record-mock-<hash>-*，只清理本 checkout 範圍。沒有操作另一 worktree 的檔案或程序。

隔離 build 的精確命令為 `node scripts/dev/with-isolated-env.mjs -- npm run build`，在 allowlist 來源副本執行，沒有複製或讀取真實 dotenv。Turbopack 不允許 node_modules symlink 越過 workspace root，因此使用既有安裝的本機複本，保留 .bin 相對 symlink；test-only config 指定本機三個 Google Fonts CSS URL 的靜態 mock。沒有改產品 font 或透過 Google 網路下載。早期 symlink／Proxy 字型 mock／混用 node_modules 導致的失敗均已定位，最後仍執行原本 Turbopack build，沒有改成較弱檢查或 Webpack build。字型外觀未驗收。

## 風險、rollback 與交接

- P0-1／正式 RLS、登入授權與媒體隱私仍未修；保留六個預期失敗。mock 不代表正式安全。
- Docker／local Supabase、真機／WebKit、正式 OAuth／Realtime／CORS、資料備份／還原仍未驗。沒有連線正式 Supabase／R2／Google／Vercel，網路下載只用 npm registry／官方 SheetJS CDN。
- KI-N7：Pixel 支出編輯測試曾逾時；明確置中後本輪仍耗 44.5s 才通過（原 timeout 45s），不能視為穩定性問題已消除。保留正常 click、全部 payload 斷言與 zero retries，後續追查捲動／命中與環境因素，未證實真機同樣發生。
- P2-6 journal 併發覆寫／切日待存風險仍列 Open；本批只整理衍生狀態，未宣稱完成多人協作。
- 依賴 audit 0 是當日資料庫結果，仍需持續追蹤；大型試算表資源限制、供應鏈可用性與底部列真機 safe-area／縮放另需驗收。
- 操作前 D: 78.605 GiB、測試中再次量測 77.263 GiB，均大於 50 GiB 保留；本批 logs／JSON 固定於 /tmp/trip-phase11，單一 build 約 0.8 GiB、單一 mock 約 0.1 GiB；測完清 artifacts 與暫存副本。
- 回復：本機 review 可逐檔回復本批產品與 package.json／lockfile，npm ci 還原相依；不刪使用者 untracked 檔案。不涉及資料遷移、正式回復或部署操作。回退安全修補會重新引入公告，應先限制相關匯入／端點，另核准部署。

## Completion report

| Acceptance | 預期 | 實際／層級 | 結果／證據 |
|---|---|---|---|
| A01 | 型別、lint、舊測試、建置、掃描；逐筆殘留公告；核實解析器 | typecheck、unit 81、DB 8、scripts 17、mock 90、隔離 build 與 audit 均 exit 0；沒有殘留公告，官方 SheetJS 三格式可用 | PASS（本機／unit／in-memory／mock），上方命令與逐筆公告表；非正式服務驗收 |

- 交付：P2-1／P1-5／P2-4／P2-5／KI-N1／P2-7 實作與本機驗證；45 檔清單如下。
- 未完成：KI-N7 mobile expense 測試仍接近逾時；P0-1／真機／正式授權與備份等原有限制保留，沒有擴張為 Phase 1 全面完成。
- 已同步：KNOWN_ISSUES、BASELINE_RESULTS、TESTING_GUIDE、PROGRESS、ADR-0006／ADR index、decision log；Phase 0 基準未覆寫。
- Raw logs／audit JSON／最後 E2E JSON 位於本機 `/tmp/trip-phase11`（約 3 MB，固定檔名，不納入公開 repo）；Playwright artifacts 與本 checkout mock snapshots 已由 allowlist clean 移除，build snapshot 已清理。
- Git／資料／部署：HEAD 保持 6b55011，無 commit／push／merge／SQL／RLS／正式操作或部署。下一工作包須依原流程確認，不自動啟動。

## 變更檔案

本批 45 檔（含新增檔），保留既有使用者 untracked tooling；未提交。

- `app/globals.css`
- `app/members/page.tsx`
- `app/page.tsx`
- `app/places/page.tsx`
- `app/trip/[id]/expense/page.tsx`
- `app/trip/[id]/journal/page.tsx`
- `app/trip/[id]/memo/page.tsx`
- `app/trip/[id]/photos/page.tsx`
- `app/trip/[id]/plan/page.tsx`
- `components/ConfirmDialog.tsx`
- `components/Lightbox.tsx`
- `components/Modal.tsx`
- `components/QueryError.tsx`
- `components/SpreadsheetImport.tsx`
- `docs/KNOWN_ISSUES.md`
- `docs/adr/ADR-0006-spreadsheet-parser.md`
- `docs/adr/README.md`
- `docs/decisions/HUMAN_DECISION_LOG.md`
- `docs/phases/PROGRESS.md`
- `docs/phases/phase-1/BATCH_1_1_HEALTH.md`
- `docs/testing/BASELINE_RESULTS.md`
- `docs/testing/TESTING_GUIDE.md`
- `eslint.config.mjs`
- `features/auth/components/AuthStatus.tsx`
- `features/itinerary/components/TripHero.tsx`
- `features/itinerary/spreadsheet.test.ts`
- `features/itinerary/spreadsheet.ts`
- `features/map/components/PlanMapPanel.tsx`
- `features/members/hooks/useTripMembers.ts`
- `features/members/hooks/useVisibleMembers.ts`
- `features/memo/api.ts`
- `features/memo/hooks/useMemoMembers.ts`
- `features/photos/components/StableMasonry.tsx`
- `features/plan/data.test.ts`
- `features/plan/data.ts`
- `features/plan/hooks/usePlanData.ts`
- `package-lock.json`
- `package.json`
- `scripts/dev/clean-test-artifacts.mjs`
- `scripts/dev/start-e2e-server.mjs`
- `tests/e2e/detail.spec.ts`
- `tests/e2e/memo-expenses.spec.ts`
- `tests/e2e/photos.spec.ts`
- `tests/e2e/plan-locate.spec.ts`
- `tests/e2e/plan.spec.ts`

## 逐筆公告記錄

path 為修復前 audit JSON 記錄的實際 node 路徑；上方主表提供父層相依鏈。reachability 是程式與條件分析，未作攻擊或正式服務探測。

| 套件 | severity | 公告／影響範圍 | path | reachable? | fix |
|---|---|---|---|---|---|
| @babel/core | low | [GHSA-4x5r-pxfx-6jf8](https://github.com/advisories/GHSA-4x5r-pxfx-6jf8)：@babel/core: Arbitrary File Read via sourceMappingURL Comment；`<=7.29.0` | `node_modules/@babel/core` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 7.29.21，audit 0 |
| @humanfs/node | moderate | [GHSA-p498-v437-472g](https://github.com/advisories/GHSA-p498-v437-472g)：humanfs: Recursive copy follows symlinked files and copies data from outside the source tree；`<0.16.8` | `node_modules/@humanfs/node` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 0.16.8，audit 0 |
| @typescript-eslint/eslint-plugin | moderate（傳遞） | @typescript-eslint/type-utils, @typescript-eslint/utils | `node_modules/@typescript-eslint/eslint-plugin` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 8.77.0，audit 0 |
| @typescript-eslint/parser | moderate（傳遞） | @typescript-eslint/typescript-estree | `node_modules/@typescript-eslint/parser` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 8.77.0，audit 0 |
| @typescript-eslint/type-utils | moderate（傳遞） | @typescript-eslint/typescript-estree, @typescript-eslint/utils | `node_modules/@typescript-eslint/type-utils` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 8.77.0，audit 0 |
| @typescript-eslint/typescript-estree | moderate（傳遞） | minimatch | `node_modules/@typescript-eslint/typescript-estree` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 8.77.0，audit 0 |
| @typescript-eslint/utils | moderate（傳遞） | @typescript-eslint/typescript-estree | `node_modules/@typescript-eslint/utils` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 8.77.0，audit 0 |
| baseline-browser-mapping | moderate | [GHSA-w5vr-8v7q-w6rv](https://github.com/advisories/GHSA-w5vr-8v7q-w6rv)：baseline-browser-mapping process termination on invalid input causes denial of service；`>=2.0.0 <2.11.0` | `node_modules/baseline-browser-mapping` | 建置工具可達：Next／browserslist target 查詢；非公開產品參數 | 2.11.46，audit 0 |
| brace-expansion | moderate | [GHSA-f886-m6hf-6m8v](https://github.com/advisories/GHSA-f886-m6hf-6m8v)：brace-expansion: Zero-step sequence causes process hang and memory exhaustion；`<1.1.13` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | moderate | [GHSA-f886-m6hf-6m8v](https://github.com/advisories/GHSA-f886-m6hf-6m8v)：brace-expansion: Zero-step sequence causes process hang and memory exhaustion；`>=4.0.0 <5.0.5` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | moderate | [GHSA-jxxr-4gwj-5jf2](https://github.com/advisories/GHSA-jxxr-4gwj-5jf2)：brace-expansion: Large numeric range defeats documented `max` DoS protection；`>=5.0.0 <5.0.6` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-3jxr-9vmj-r5cp](https://github.com/advisories/GHSA-3jxr-9vmj-r5cp)：brace-expansion: DoS via exponential-time expansion of consecutive non-expanding {} groups；`<1.1.16` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-3jxr-9vmj-r5cp](https://github.com/advisories/GHSA-3jxr-9vmj-r5cp)：brace-expansion: DoS via exponential-time expansion of consecutive non-expanding {} groups；`>=3.0.0 <5.0.7` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-mh99-v99m-4gvg](https://github.com/advisories/GHSA-mh99-v99m-4gvg)：brace-expansion: DoS via unbounded expansion length causing an out-of-memory process crash；`<1.1.17` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-mh99-v99m-4gvg](https://github.com/advisories/GHSA-mh99-v99m-4gvg)：brace-expansion: DoS via unbounded expansion length causing an out-of-memory process crash；`>=4.0.0 <5.0.8` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-rgw5-rvv9-x895](https://github.com/advisories/GHSA-rgw5-rvv9-x895)：brace-expansion: DoS via unbounded intermediate arrays, bypassing the CVE-2026-14257 mitigation；`>=4.0.0 <5.0.9` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-rgw5-rvv9-x895](https://github.com/advisories/GHSA-rgw5-rvv9-x895)：brace-expansion: DoS via unbounded intermediate arrays, bypassing the CVE-2026-14257 mitigation；`<1.1.18` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | moderate | [GHSA-q2hr-2g5m-vwhr](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr)：brace-expansion: Quadratic-time expansion of the `{a},b}` rewrite causes CPU denial of service；`<1.1.21` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | moderate | [GHSA-q2hr-2g5m-vwhr](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr)：brace-expansion: Quadratic-time expansion of the `{a},b}` rewrite causes CPU denial of service；`>=4.0.0 <5.0.12` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-qhr7-859c-m2p7](https://github.com/advisories/GHSA-qhr7-859c-m2p7)：brace-expansion: DoS via uncontrolled recursion on nested brace groups causing stack exhaustion；`<1.1.20` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-qhr7-859c-m2p7](https://github.com/advisories/GHSA-qhr7-859c-m2p7)：brace-expansion: DoS via uncontrolled recursion on nested brace groups causing stack exhaustion；`>=4.0.0 <5.0.11` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-6j4f-fj2g-mc7p](https://github.com/advisories/GHSA-6j4f-fj2g-mc7p)：brace-expansion: DoS via uncontrolled recursion in parseCommaParts causing stack exhaustion；`<1.1.19` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| brace-expansion | high | [GHSA-6j4f-fj2g-mc7p](https://github.com/advisories/GHSA-6j4f-fj2g-mc7p)：brace-expansion: DoS via uncontrolled recursion in parseCommaParts causing stack exhaustion；`>=4.0.0 <5.0.10` | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion`<br>`node_modules/brace-expansion` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 5.1.6 / 1.1.22，audit 0 |
| browserslist | high | [GHSA-c83g-rgw3-j3cx](https://github.com/advisories/GHSA-c83g-rgw3-j3cx)：Browserslist: Unbounded memory growth (no cache eviction) via distinct query results, leading to eventual OOM；`<=4.28.6` | `node_modules/browserslist` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 4.30.0，audit 0 |
| browserslist | high | [GHSA-73wf-gq98-2v4g](https://github.com/advisories/GHSA-73wf-gq98-2v4g)：Browserslist: Uncaught crash / prototype write via untrusted browserslist-stats.json custom stats (normalizeStats)；`<=4.28.6` | `node_modules/browserslist` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 4.30.0，audit 0 |
| cross-spawn | critical | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)：cross-spawn: Command injection on Windows when spawning batch files；`>=7.0.0 <7.1.0` | `node_modules/cross-spawn` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 7.1.2，audit 0 |
| cross-spawn | high | [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh)：cross-spawn: Argument injection on Windows via backslashes before a double quote；`>=7.0.4 <7.1.0` | `node_modules/cross-spawn` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 7.1.2，audit 0 |
| cross-spawn | high | [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f)：cross-spawn: Command injection on Windows when the command is not a plain program name or path；`>=7.0.0 <7.1.1` | `node_modules/cross-spawn` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 7.1.2，audit 0 |
| flatted | high | [GHSA-rf6f-7fwh-wjgh](https://github.com/advisories/GHSA-rf6f-7fwh-wjgh)：Prototype Pollution via parse() in NodeJS flatted；`<=3.4.1` | `node_modules/flatted` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 3.6.1，audit 0 |
| js-yaml | moderate | [GHSA-h67p-54hq-rp68](https://github.com/advisories/GHSA-h67p-54hq-rp68)：JS-YAML: Quadratic-complexity DoS in merge key handling via repeated aliases；`>=4.0.0 <=4.1.1` | `node_modules/js-yaml` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 4.3.3，audit 0 |
| js-yaml | high | [GHSA-52cp-r559-cp3m](https://github.com/advisories/GHSA-52cp-r559-cp3m)：js-yaml: YAML merge-key chains can force quadratic CPU consumption；`>=4.0.0 <4.3.0` | `node_modules/js-yaml` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 4.3.3，audit 0 |
| js-yaml | high | [GHSA-5p4m-2wfm-xmqj](https://github.com/advisories/GHSA-5p4m-2wfm-xmqj)：JS-YAML: Quadratic CPU consumption in !!omap resolution (3.x and 4.x) — CVE-2026-59870 fix not backported；`>=4.0.0 <4.3.1` | `node_modules/js-yaml` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 4.3.3，audit 0 |
| js-yaml | high | [GHSA-2883-xcg3-v3hh](https://github.com/advisories/GHSA-2883-xcg3-v3hh)：js-yaml: maxTotalMergeKeys does not limit CPU use for empty merge sources；`>=4.0.0 <4.3.2` | `node_modules/js-yaml` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 4.3.3，audit 0 |
| minimatch | moderate | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)：minimatch has potential denial of service via globparts amplification；`>=7.0.0 <11.0.1` | `node_modules/@typescript-eslint/typescript-estree/node_modules/minimatch` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 11.0.22 / 3.1.5，audit 0 |
| minimatch | moderate | [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)：minimatch: minimatch.escape() output matches more or less than the literal input；`>=7.4.0 <=11.0.7` | `node_modules/@typescript-eslint/typescript-estree/node_modules/minimatch` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 11.0.22 / 3.1.5，audit 0 |
| nanoid | high | [GHSA-28wg-ghj8-5hjv](https://github.com/advisories/GHSA-28wg-ghj8-5hjv)：nanoid: non-secure generators can loop indefinitely with negative size；`<3.3.16` | `node_modules/nanoid` | 建置鏈可達：PostCSS 產生識別碼；產品未直接呼叫 non-secure／custom size API | 3.3.20，audit 0 |
| nanoid | high | [GHSA-2v37-7h3g-55p8](https://github.com/advisories/GHSA-2v37-7h3g-55p8)：nanoid: custom generators can loop indefinitely when size is zero；`<3.3.18` | `node_modules/nanoid` | 建置鏈可達：PostCSS 產生識別碼；產品未直接呼叫 non-secure／custom size API | 3.3.20，audit 0 |
| nanoid | high | [GHSA-xwg4-73v4-xw9w](https://github.com/advisories/GHSA-xwg4-73v4-xw9w)：nanoid: Integer Overflow or Wraparound；`<3.3.12` | `node_modules/nanoid` | 建置鏈可達：PostCSS 產生識別碼；產品未直接呼叫 non-secure／custom size API | 3.3.20，audit 0 |
| next | moderate | [GHSA-ggv3-7p47-pfv8](https://github.com/advisories/GHSA-ggv3-7p47-pfv8)：Next.js: HTTP request smuggling in rewrites；`>=16.0.0-beta.0 <16.1.7` | `node_modules/next` | 條件未使用：無 middleware／proxy、rewrites、custom server 或 i18n 設定 | 16.5.3，audit 0 |
| next | moderate | [GHSA-3x4c-7xq6-9pq8](https://github.com/advisories/GHSA-3x4c-7xq6-9pq8)：Next.js: Unbounded next/image disk cache growth can exhaust storage；`>=16.0.0-beta.0 <16.1.7` | `node_modules/next` | 條件可達：框架 image API；目前動態封面 unoptimized，未作遠端端點測試 | 16.5.3，audit 0 |
| next | moderate | [GHSA-h27x-g6w4-24gq](https://github.com/advisories/GHSA-h27x-g6w4-24gq)：Next.js: Unbounded postponed resume buffering can lead to DoS；`>=16.0.1 <16.1.7` | `node_modules/next` | 條件未使用：無 Server Actions／use cache／Cache Components 宣告；仍升級框架 | 16.5.3，audit 0 |
| next | moderate | [GHSA-mq59-m269-xvcx](https://github.com/advisories/GHSA-mq59-m269-xvcx)：Next.js: null origin can bypass Server Actions CSRF checks；`>=16.0.1 <16.1.7` | `node_modules/next` | 條件未使用：無 Server Actions／use cache／Cache Components 宣告；仍升級框架 | 16.5.3，audit 0 |
| next | low | [GHSA-jcc7-9wpm-mj36](https://github.com/advisories/GHSA-jcc7-9wpm-mj36)：Next.js: null origin can bypass dev HMR websocket CSRF checks；`>=16.0.1 <16.1.7` | `node_modules/next` | 開發工具條件可達；未證實正式環境暴露 dev server | 16.5.3，audit 0 |
| next | high | [GHSA-q4gf-8mx6-v5v3](https://github.com/advisories/GHSA-q4gf-8mx6-v5v3)：Next.js has a Denial of Service with Server Components；`>=16.0.0-beta.0 <16.2.3` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | high | [GHSA-8h8q-6873-q5fj](https://github.com/advisories/GHSA-8h8q-6873-q5fj)：Next.js Vulnerable to Denial of Service with Server Components；`>=16.0.0 <16.2.5` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | low | [GHSA-3g8h-86w9-wvmq](https://github.com/advisories/GHSA-3g8h-86w9-wvmq)：Next.js's Middleware / Proxy redirects can be cache-poisoned；`>=16.0.0 <16.2.5` | `node_modules/next` | 條件未使用：無 middleware／proxy、rewrites、custom server 或 i18n 設定 | 16.5.3，audit 0 |
| next | moderate | [GHSA-ffhc-5mcf-pf4q](https://github.com/advisories/GHSA-ffhc-5mcf-pf4q)：Next.js vulnerable to cross-site scripting in App Router applications using CSP nonces；`>=16.0.0 <16.2.5` | `node_modules/next` | 條件未使用：無 CSP nonce／含外部資料的 beforeInteractive script | 16.5.3，audit 0 |
| next | low | [GHSA-vfv6-92ff-j949](https://github.com/advisories/GHSA-vfv6-92ff-j949)：Next.js vulnerable to cache poisoning via collisions in React Server Component cache-busting；`>=16.0.0 <16.2.5` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | moderate | [GHSA-gx5p-jg67-6x7h](https://github.com/advisories/GHSA-gx5p-jg67-6x7h)：Next.js has cross-site scripting in beforeInteractive scripts with untrusted input；`>=16.0.0 <16.2.5` | `node_modules/next` | 條件未使用：無 CSP nonce／含外部資料的 beforeInteractive script | 16.5.3，audit 0 |
| next | high | [GHSA-mg66-mrh9-m8jx](https://github.com/advisories/GHSA-mg66-mrh9-m8jx)：Next.js vulnerable to Denial of Service via connection exhaustion in applications using Cache Components；`>=16.0.0 <16.2.5` | `node_modules/next` | 條件未使用：無 Server Actions／use cache／Cache Components 宣告；仍升級框架 | 16.5.3，audit 0 |
| next | moderate | [GHSA-h64f-5h5j-jqjh](https://github.com/advisories/GHSA-h64f-5h5j-jqjh)：Next.js has a Denial of Service in the Image Optimization API；`>=16.0.0 <16.2.5` | `node_modules/next` | 條件可達：框架 image API；目前動態封面 unoptimized，未作遠端端點測試 | 16.5.3，audit 0 |
| next | high | [GHSA-c4j6-fc7j-m34r](https://github.com/advisories/GHSA-c4j6-fc7j-m34r)：Next.js vulnerable to server-side request forgery in applications using WebSocket upgrades；`>=16.0.0 <16.2.5` | `node_modules/next` | 條件未使用：無 middleware／proxy、rewrites、custom server 或 i18n 設定 | 16.5.3，audit 0 |
| next | high | [GHSA-492v-c6pp-mqqv](https://github.com/advisories/GHSA-492v-c6pp-mqqv)：Next.js has a Middleware / Proxy bypass through dynamic route parameter injection；`>=16.0.0 <16.2.5` | `node_modules/next` | 條件未使用：無 middleware／proxy、rewrites、custom server 或 i18n 設定 | 16.5.3，audit 0 |
| next | moderate | [GHSA-wfc6-r584-vfw7](https://github.com/advisories/GHSA-wfc6-r584-vfw7)：Next.js vulnerable to cache poisoning in React Server Component responses；`>=16.0.0 <16.2.5` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | high | [GHSA-267c-6grr-h53f](https://github.com/advisories/GHSA-267c-6grr-h53f)：Next.js has a Middleware / Proxy bypass in App Router applications via segment-prefetch routes；`>=16.0.0 <16.2.5` | `node_modules/next` | 條件未使用：無 middleware／proxy、rewrites、custom server 或 i18n 設定 | 16.5.3，audit 0 |
| next | high | [GHSA-36qx-fr4f-26g5](https://github.com/advisories/GHSA-36qx-fr4f-26g5)：Next.js has a Middleware / Proxy bypass in Pages Router applications using i18n；`>=16.0.0 <16.2.5` | `node_modules/next` | 條件未使用：無 middleware／proxy、rewrites、custom server 或 i18n 設定 | 16.5.3，audit 0 |
| next | high | [GHSA-6gpp-xcg3-4w24](https://github.com/advisories/GHSA-6gpp-xcg3-4w24)：Next.js: Middleware / Proxy bypass in App Router applications using Turbopack and single locale；`>=16.0.0 <16.2.11` | `node_modules/next` | 條件未使用：無 middleware／proxy、rewrites、custom server 或 i18n 設定 | 16.5.3，audit 0 |
| next | high | [GHSA-m99w-x7hq-7vfj](https://github.com/advisories/GHSA-m99w-x7hq-7vfj)：Next.js: Denial of Service in App Router using Server Actions；`>=16.0.0 <16.2.11` | `node_modules/next` | 條件未使用：無 Server Actions／use cache／Cache Components 宣告；仍升級框架 | 16.5.3，audit 0 |
| next | high | [GHSA-89xv-2m56-2m9x](https://github.com/advisories/GHSA-89xv-2m56-2m9x)：Next.js: Server-Side Request Forgery in Server Actions on custom servers；`>=16.0.0 <16.2.11` | `node_modules/next` | 條件未使用：無 Server Actions／use cache／Cache Components 宣告；仍升級框架 | 16.5.3，audit 0 |
| next | moderate | [GHSA-68g3-v927-f742](https://github.com/advisories/GHSA-68g3-v927-f742)：Next.js: Cache confusion of response bodies for requests with bodies；`>=16.0.0 <16.2.11` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | moderate | [GHSA-4633-3j49-mh5q](https://github.com/advisories/GHSA-4633-3j49-mh5q)：Next.js: Cache confusion of response bodies for requests with bodies containing invalid UTF-8 byte sequences；`>=16.0.0 <16.2.11` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | moderate | [GHSA-4c39-4ccg-62r3](https://github.com/advisories/GHSA-4c39-4ccg-62r3)：Next.js: Unbounded Server Action payload in Edge runtime；`>=16.0.0 <16.2.11` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | high | [GHSA-p9j2-gv94-2wf4](https://github.com/advisories/GHSA-p9j2-gv94-2wf4)：Next.js: Server-Side Request Forgery in rewrites via attacker-controlled destination hostname；`>=16.0.0 <16.2.11` | `node_modules/next` | 條件未使用：無 middleware／proxy、rewrites、custom server 或 i18n 設定 | 16.5.3，audit 0 |
| next | moderate | [GHSA-q8wf-6r8g-63ch](https://github.com/advisories/GHSA-q8wf-6r8g-63ch)：Next.js: Denial of Service in the Image Optimization API using SVGs；`>=16.0.0 <16.2.11` | `node_modules/next` | 條件可達：框架 image API；目前動態封面 unoptimized，未作遠端端點測試 | 16.5.3，audit 0 |
| next | moderate | [GHSA-955p-x3mx-jcvp](https://github.com/advisories/GHSA-955p-x3mx-jcvp)：Next.js: Unauthenticated disclosure of internal Server Function endpoints；`>=16.0.0 <16.2.11` | `node_modules/next` | 條件未使用：無 Server Actions／use cache／Cache Components 宣告；仍升級框架 | 16.5.3，audit 0 |
| next | critical | [GHSA-p293-qw3h-jr36](https://github.com/advisories/GHSA-p293-qw3h-jr36)：Next.js: Unauthenticated Remote Code Execution on windows-hosted servers；`>=16.0.0 <16.3.3` | `node_modules/next` | 目前 WSL／Linux 非該 Windows 條件；正式主機未遠端驗證 | 16.5.3，audit 0 |
| next | critical | [GHSA-2xp9-vwfh-vxw4](https://github.com/advisories/GHSA-2xp9-vwfh-vxw4)：Next.js: Unauthenticated Remote Code Execution in Image Optimization API when AVIF files are used；`>=16.0.0 <16.3.3` | `node_modules/next` | 條件可達：框架 image API；目前動態封面 unoptimized，未作遠端端點測試 | 16.5.3，audit 0 |
| next | moderate | [GHSA-4jqv-mc3x-m676](https://github.com/advisories/GHSA-4jqv-mc3x-m676)：Next.js has cache poisoning of SSG and ISR pages in self-hosted applications；`>=16.0.0 <16.3.8` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | low | [GHSA-39w2-rjm5-chcv](https://github.com/advisories/GHSA-39w2-rjm5-chcv)：Next.js has information disclosure in development server's Model Context Protocol endpoint；`>=16.0.0 <16.3.8` | `node_modules/next` | 開發工具條件可達；未證實正式環境暴露 dev server | 16.5.3，audit 0 |
| next | moderate | [GHSA-f87g-xv8r-7p7x](https://github.com/advisories/GHSA-f87g-xv8r-7p7x)：Next.js has information disclosure in App Router metadata image routes via dynamicParams bypass；`>=16.0.0 <16.3.8` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | moderate | [GHSA-mcj8-r9mp-w47p](https://github.com/advisories/GHSA-mcj8-r9mp-w47p)：Next.js has cache poisoning in SSG/ISR rendering that leads to cross-user content substitution and persistent denial of service；`>=16.0.0 <16.3.8` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | high | [GHSA-cjq9-62q9-8jv4](https://github.com/advisories/GHSA-cjq9-62q9-8jv4)：Next.js has Server-Side Request Forgery in Image Optimization；`>=16.0.0 <16.3.8` | `node_modules/next` | 條件可達：框架 image API；目前動態封面 unoptimized，未作遠端端點測試 | 16.5.3，audit 0 |
| next | critical | [GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw)：Next.js: Unauthenticated Remote Code Execution in Image Optimization API when SVG files are used；`>=16.0.0 <=16.4.0` | `node_modules/next` | 條件可達：框架 image API；目前動態封面 unoptimized，未作遠端端點測試 | 16.5.3，audit 0 |
| next | high | [GHSA-p3m5-59mp-jv5r](https://github.com/advisories/GHSA-p3m5-59mp-jv5r)：Next.js: Denial of Service in App Router using Server Actions；`>=16.0.0 <=16.4.0` | `node_modules/next` | 條件未使用：無 Server Actions／use cache／Cache Components 宣告；仍升級框架 | 16.5.3，audit 0 |
| next | critical | [GHSA-673q-mjm6-r5xr](https://github.com/advisories/GHSA-673q-mjm6-r5xr)：Next.js: Unauthenticated Remote Code Execution in `use cache` functions returning typed arrays；`>=16.0.0 <=16.4.0` | `node_modules/next` | 條件未使用：無 Server Actions／use cache／Cache Components 宣告；仍升級框架 | 16.5.3，audit 0 |
| next | high | [GHSA-26hh-7cqf-hhc6](https://github.com/advisories/GHSA-26hh-7cqf-hhc6)：Next.js has a Middleware / Proxy bypass in App Router applications via segment-prefetch routes - Incomplete Fix Follow-Up；`>=16.0.0 <16.2.6` | `node_modules/next` | 條件未使用：無 middleware／proxy、rewrites、custom server 或 i18n 設定 | 16.5.3，audit 0 |
| next | moderate | [GHSA-7qx7-33qx-rqx2](https://github.com/advisories/GHSA-7qx7-33qx-rqx2)：Next.js: SVG rejection bypass in the image optimization；`>=16.0.0 <=16.4.4` | `node_modules/next` | 條件可達：框架 image API；目前動態封面 unoptimized，未作遠端端點測試 | 16.5.3，audit 0 |
| next | moderate | [GHSA-f3mh-rxg3-f5g2](https://github.com/advisories/GHSA-f3mh-rxg3-f5g2)：Next.js: HttpOnly cookie exposure through internal response header on Next.js Edge runtime routes；`>=16.0.0 <=16.4.4` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | moderate | [GHSA-pc58-hwjq-p385](https://github.com/advisories/GHSA-pc58-hwjq-p385)：Next.js: Cross-client response injection and disclosure in self-hosted Next.js applications forwarding fetched responses；`>=16.0.0 <=16.4.4` | `node_modules/next` | 可能可達：App Router／RSC／預設快取框架路徑；未作 exploit 或正式環境探測 | 16.5.3，audit 0 |
| next | moderate | [GHSA-rhh4-g77r-r9qj](https://github.com/advisories/GHSA-rhh4-g77r-r9qj)：Next.js: Cross-user cache disclosure and poisoning in Next.js use cache with binary arguments；`>=16.0.0 <=16.4.4` | `node_modules/next` | 條件未使用：無 Server Actions／use cache／Cache Components 宣告；仍升級框架 | 16.5.3，audit 0 |
| picomatch | moderate | [GHSA-3v7f-55p6-f55p](https://github.com/advisories/GHSA-3v7f-55p6-f55p)：Picomatch: Method Injection in POSIX Character Classes causes incorrect Glob Matching；`<2.3.2` | `node_modules/picomatch`<br>`node_modules/tinyglobby/node_modules/picomatch` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 2.3.2 / 4.0.7，audit 0 |
| picomatch | moderate | [GHSA-3v7f-55p6-f55p](https://github.com/advisories/GHSA-3v7f-55p6-f55p)：Picomatch: Method Injection in POSIX Character Classes causes incorrect Glob Matching；`>=4.0.0 <4.0.4` | `node_modules/picomatch`<br>`node_modules/tinyglobby/node_modules/picomatch` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 2.3.2 / 4.0.7，audit 0 |
| picomatch | high | [GHSA-c2c7-rcm5-vvqj](https://github.com/advisories/GHSA-c2c7-rcm5-vvqj)：Picomatch has a ReDoS vulnerability via extglob quantifiers；`<2.3.2` | `node_modules/picomatch`<br>`node_modules/tinyglobby/node_modules/picomatch` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 2.3.2 / 4.0.7，audit 0 |
| picomatch | high | [GHSA-c2c7-rcm5-vvqj](https://github.com/advisories/GHSA-c2c7-rcm5-vvqj)：Picomatch has a ReDoS vulnerability via extglob quantifiers；`>=4.0.0 <4.0.4` | `node_modules/picomatch`<br>`node_modules/tinyglobby/node_modules/picomatch` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 2.3.2 / 4.0.7，audit 0 |
| postcss | moderate | [GHSA-qx2v-qp2m-jg93](https://github.com/advisories/GHSA-qx2v-qp2m-jg93)：PostCSS has XSS via Unescaped </style> in its CSS Stringify Output；`<8.5.10` | `node_modules/next/node_modules/postcss`<br>`node_modules/postcss` | 建置期可達：Tailwind／Next 處理 repo CSS；非產品使用者輸入 | 8.5.23，audit 0 |
| postcss | high | [GHSA-6g55-p6wh-862q](https://github.com/advisories/GHSA-6g55-p6wh-862q)：PostCSS: Arbitrary file read and information disclosure via attacker-controlled sourceMappingURL in CSS comments；`<=8.5.11` | `node_modules/next/node_modules/postcss`<br>`node_modules/postcss` | 建置期可達：Tailwind／Next 處理 repo CSS；非產品使用者輸入 | 8.5.23，audit 0 |
| postcss | moderate | [GHSA-fxqj-rqcc-2cmp](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp)：PostCSS: incomplete fix of GHSA-6g55-p6wh-862q — attacker-controlled sourceMappingURL reads arbitrary .map files when `from` is unset；`<=8.5.22` | `node_modules/next/node_modules/postcss`<br>`node_modules/postcss` | 建置期可達：Tailwind／Next 處理 repo CSS；非產品使用者輸入 | 8.5.23，audit 0 |
| postcss | high | [GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849)：PostCSS: Path Traversal in Previous Source Map Auto-Loading (sourceMappingURL) leads to Arbitrary .map File Disclosure；`<=8.5.17` | `node_modules/next/node_modules/postcss`<br>`node_modules/postcss` | 建置期可達：Tailwind／Next 處理 repo CSS；非產品使用者輸入 | 8.5.23，audit 0 |
| semver | moderate | [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)：node-semver has Regular Expression Denial of Service (ReDoS) in range parsing；`>=7.0.0 <7.8.6` | `node_modules/@typescript-eslint/typescript-estree/node_modules/semver`<br>`node_modules/is-bun-module/node_modules/semver`<br>`node_modules/semver`<br>`node_modules/sharp/node_modules/semver` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 7.8.6 / 6.3.2，audit 0 |
| semver | moderate | [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)：node-semver has Regular Expression Denial of Service (ReDoS) in range parsing；`>=6.0.0 <6.3.2` | `node_modules/@typescript-eslint/typescript-estree/node_modules/semver`<br>`node_modules/is-bun-module/node_modules/semver`<br>`node_modules/semver`<br>`node_modules/sharp/node_modules/semver` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 7.8.6 / 6.3.2，audit 0 |
| sharp | high | [GHSA-f88m-g3jw-g9cj](https://github.com/advisories/GHSA-f88m-g3jw-g9cj)：sharp inherited vulnerabilities in libvips: CVE-2026-33327, CVE-2026-33328, CVE-2026-35590, CVE-2026-35591；`<0.35.0` | `node_modules/sharp` | 條件可達：Next image optimizer；目前封面 Image 使用 unoptimized，其他動態照片原生 img；公開 optimizer 的部署可達性未實測 | 0.35.6，audit 0 |
| sharp | high | [GHSA-rgj7-g3m4-5g8c](https://github.com/advisories/GHSA-rgj7-g3m4-5g8c)：sharp: Vulnerabilities in libheif: GHSA-g89c-p67h-r497 and GHSA-2jg2-4ch7-h545；`<0.35.4` | `node_modules/sharp` | 條件可達：Next image optimizer；目前封面 Image 使用 unoptimized，其他動態照片原生 img；公開 optimizer 的部署可達性未實測 | 0.35.6，audit 0 |
| sharp | high | [GHSA-wq5f-xc86-pv6w](https://github.com/advisories/GHSA-wq5f-xc86-pv6w)：sharp : Vulnerability in librsvg dependency CVE-2026-96889；`<0.35.5` | `node_modules/sharp` | 條件可達：Next image optimizer；目前封面 Image 使用 unoptimized，其他動態照片原生 img；公開 optimizer 的部署可達性未實測 | 0.35.6，audit 0 |
| source-map-js | high | [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q)：source-map-js allows event-loop denial of service through indexed source-map section offsets；`>=1.0.0 <1.2.2` | `node_modules/source-map-js` | 建置期可達：CSS source maps；產品未接受外部 source map | 1.2.4，audit 0 |
| typescript-eslint | moderate（傳遞） | @typescript-eslint/eslint-plugin, @typescript-eslint/parser, @typescript-eslint/typescript-estree, @typescript-eslint/utils | `node_modules/typescript-eslint` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 8.77.0，audit 0 |
| ws | moderate | [GHSA-58qx-3vcg-4xpx](https://github.com/advisories/GHSA-58qx-3vcg-4xpx)：ws: Uninitialized memory disclosure；`>=8.0.0 <8.20.1` | `node_modules/ws` | 條件可達：Supabase Realtime 用戶端的 Node WebSocket 分支；一般瀏覽器用原生 WebSocket，未證明可直接輸入公告參數 | 8.23.4，audit 0 |
| ws | high | [GHSA-96hv-2xvq-fx4p](https://github.com/advisories/GHSA-96hv-2xvq-fx4p)：ws: Memory exhaustion DoS from tiny fragments and data chunks；`>=8.0.0 <8.21.0` | `node_modules/ws` | 條件可達：Supabase Realtime 用戶端的 Node WebSocket 分支；一般瀏覽器用原生 WebSocket，未證明可直接輸入公告參數 | 8.23.4，audit 0 |
| ws | high | [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)：ws: Memory exhaustion DoS via unbounded automatic pong responses；`>=8.0.0 <8.23.0` | `node_modules/ws` | 條件可達：Supabase Realtime 用戶端的 Node WebSocket 分支；一般瀏覽器用原生 WebSocket，未證明可直接輸入公告參數 | 8.23.4，audit 0 |
| xlsx | high | [GHSA-4r6h-8v6p-xvw6](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6)：Prototype Pollution in sheetJS；`<0.19.3` | `node_modules/xlsx` | 可達：使用者選取的 XLSX／XLS／CSV 於瀏覽器解析 | 0.20.3，audit 0 |
| xlsx | high | [GHSA-5pgg-2g8v-p4x9](https://github.com/advisories/GHSA-5pgg-2g8v-p4x9)：SheetJS Regular Expression Denial of Service (ReDoS)；`<0.20.2` | `node_modules/xlsx` | 可達：使用者選取的 XLSX／XLS／CSV 於瀏覽器解析 | 0.20.3，audit 0 |
| zod | high | [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)：Zod can exhaust memory while validating oversized constrained collections；`<4.6.6` | `node_modules/zod` | 工具鏈可達：lint／parser 讀 repo 程式與設定；不是產品請求路徑；不視為沒有風險 | 4.6.7，audit 0 |
