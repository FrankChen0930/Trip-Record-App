# Phase 4A 交接

3000 最終交付 **0264935**（完整 SHA：`0264935f489cc86de3c9fac9ee8d506321313656`），本機合成 C 層。協調者將 `feat/korea-upgrade-phase-1` 從 8fcc9e7 快轉，沒有 merge commit；整合分支為 `wt/phase-4a`（my-trip-app-wt-fin）。試用：http://localhost:3000/login，操作見 TRY_AI.md。

這份文件引用工作者與協調者證據；文件工作者只跑下述純資料／文件檢查，沒有另跑產品測試、啟動服務、存取 3000 或操作 Docker／Supabase。只新增交接文件、複製既有合成截圖，並在自己的 my-trip-app-wt-4ab 保留文件副本及本機提交。未 push、部署或變更正式服務；main、hotfix/*、RC8、RC9 與標籤未動，維護模式維持關閉。**正式環境 NO-GO。**

## 1 日期與首頁

首次進入旅行中的旅程會依旅程／當日目的地時區選今天。日期列、標題、時間軸與地圖共用選取日；保留有效指定日期、Day 0、手動選日，重抓不搶回今天。只有明確按「看今天」才導向今天，不再因一般選日把整頁跳走。首頁旅行中徽章也改用宣告的旅程時鐘。

首頁原本給今天卡空陣列，現在讀同一正式行程服務，與旅程頁共用五態。資料載入／失敗／目的地未就緒時不宣稱空白日，提供「查看今日行程」；只可見共用摘要者不擴大原列讀取權限。固定時鐘涵蓋台北午夜、首爾、目的地覆寫、裝置時區、票券各自時區與手動選日後重抓。真 C 層 feature-b06 兩案及 korea 通過。

首頁 8 趟與腳本 7 趟已釐清：`local/counts-anon.json` 同時量到原列可讀 7、首頁摘要 8、distinct 8、summary_only 1、raw_only 0。多的一趟是 spectator 可見的 shared preview，不能讀原列；不是重複計數，沒有改計數程式或硬設數字。各輪 alpha 的原列可讀計數皆維持 7。

## 2 AI 流程與效能

沿用「更多 → AI 匯入」，新增「從 AI 對話加入」、提示詞全文／複製、貼回覆、載入十筆合成範例與修正提示。既有完整 JSON 選檔／貼上、預覽、勾選、確認、收據、歷史及撤銷仍在。收據區分六筆「未勾選，未匯入」與重複／衝突／拒絕，歷史收據也保留原因。

純轉接器 `lib/import/ai-candidates.ts` 把單一 JSON／單一完整 json 區塊送進原 validateImport。轉換前後均守 1 MB／500 筆；只產生候選與來源，不明欄位／身分／權限／目標／排程／票碼／財務等外來欄位拒絕。旅程來自 App 上下文，使用者來自 session；沿用 requireMember、ai_add、重新授權、確認 hash、版本、選取依賴、防重及安全撤銷。request_id 由 App 管理，同草稿重試不變，編輯建新版本；換帳號／旅程清畫面草稿，重整先查歷史、不自動重送。

**預覽不改候選、票數或正式行程**；既有 prepare 可保存準備紀錄。「確認所選項目」開確認視窗，再按「套用至 本機合成資料庫」才寫所選候選。旅伴從現有候選卡投五級票，由人排入正式方案。原導航、三主題、插圖、四快捷鍵、票夾與金額優先記帳保留。

同請求重用 access／history／snapshot，沒有跨使用者／旅程／請求快取，並保留有上限歷史的精確收據查找。完整預覽的 DB read 仍是 2 次，不能宣稱減半。修改前：試用旅程已有 5 候選，貼 11 筆後約 8.3 秒出現 8 秒 statement timeout（perf/FINDING.md）。修改後：協調者 Edge 預覽成功，server action 仍約 **15.3 秒**，預覽後試用候選仍 5 筆（協調者回報；edge/ AI 圖為 0264935、3100、同 C 層）。成功一次不能證明大型旅程效能已解決。

每新增候選都會增加既有 `app_import_read` 的成本。SQL 提案只在 `docs/ai-import/proposed/`，**未套用到 B／C 層或升級 manifest**；它涉及既有 read RPC 的執行脈絡，須 owner 另決定。PGlite benchmark 不能代替真 PostgreSQL、PostgREST 或 Edge 效能。

## A01–A08

下列證據相對本目錄；以 my-trip-app-wt-fin 開頭者指/home/frank/projects/travel-record-project/ 下的工作樹。完整欄位見 A01_A08.csv。

| 案例 | 結果與範圍 | 證據 |
| --- | --- | --- |
| A01 對話到預覽 | 通過；自然語言來源分歧不自動裁定；真 C 層＋mock；0264935（C）；ce295c7（完整 mock） | final3/ai-candidates.log（第 1 案）；final3/shots-ai-candidates/ai-A01-preview.png；SAMPLES.json |
| A02 挑選 | 通過；六筆未勾選與一筆重複未寫入；真 C 層＋mock；0264935（C）；ce295c7（收據圖） | final3/ai-candidates.log（第 1、3 案）；screenshots/mock-receipt-390-sky.png |
| A03 重試 | 通過；早期 DB 讀取競速已用 expect.poll 修正；真 C 層＋mock；回覆遺失注入僅 mock；0264935（C）；ce295c7（完整 mock） | final3/ai-candidates.log（第 2 案）；screenshots/ai-A03-first-context.png；screenshots/ai-A03-second-context.png；final3/verify-import.log |
| A04 旅伴 | 通過；AI 不投票、不改正式方案；真 C 層；0264935 | final3/ai-candidates.log（第 3 案）；screenshots/ai-A04-vote-human-placement.png |
| A05 撤銷 | 通過；收據列保留原因；真 C 層；0264935 | final3/ai-candidates.log（第 3 案）；screenshots/ai-A05-protected-undo.png |
| A06 授權與輸入 | 通過於所列範圍；不宣稱所有排列都跑真庫；真 C 層＋mock／單元；輸入邊界與畫面切換以 mock／單元為主；0264935（C）；ce295c7（完整 mock） | final3/ai-candidates.log（第 1、2 案）；my-trip-app-wt-fin/tests/e2e/ai-candidates.spec.ts；test-results/phase4a/REGRESSION.md |
| A07 既有功能 | 通過；真 C 層＋mock；0264935（C）；ce295c7（完整 mock） | final3/import.log；final3/korea.log；final3/feature-c01.log；my-trip-app-wt-fin/test-results/phase4a/REGRESSION.md |
| A08 提示詞能實用 | 首次回覆通過、無手改／重試；11 候選、12 來源；與十筆人工範例分開；代理產生回覆：Codex CLI；非 ChatGPT／MCP／真服務；241bb1b（提示詞取得／試驗） | a08/README.md；a08/PROMPT.txt；a08/conv.txt；a08/reply1.txt；a08/adapter-check.txt |

A08 必須分開看：SAMPLES.json 是「載入合成範例」的 **10 筆人工合成樣本**；a08/reply1.txt 是 **Codex CLI 在空目錄、read-only sandbox、無 repo 存取產生的首次回覆**，有 11 候選／12 來源，裸 JSON 與單一 fence 都通過，沒有手改或重試。PROMPT.txt 原樣複製 a08/PROMPT.txt。不是 ChatGPT、MCP 或真服務驗證。repo 另有早期 PHASE4A_AGENT_REPLY.json，不能與這次 CLI 試驗混算。

## 驗證與版本

不同 SHA 不相加、不把前輪完整矩陣移記成最終版。以下均為引用既有實跑，D 沒有重跑。

| 受測 SHA | 命令／範圍 | 結果 | 證據 |
| --- | --- | --- | --- |
| d739bb7 | typecheck／變更檔 eslint／npm test／test:scripts／隔離 build | 型別 0；lint 0 errors／2 img warnings；774／168 通過；17/17 靜態頁 | my-trip-app-wt-fin/test-results/phase4a/RESULT.md、COMMANDS.md |
| 487ba83 | 日期／首頁與既有 UI | home 三 project 各 30、finish 30；detail＋trips 為 7/1 skip、8、8 通過 | 同上；d739bb7 只改 helper，沒有宣稱全重跑 |
| c0383c3（文件提交 ce295c7） | typecheck／六個變更檔 eslint／npm test／test:scripts／隔離 build | 型別 0；lint 0/0；787／169 通過；17/17 靜態頁 | my-trip-app-wt-fin/docs/ai-import/REGRESSION.md |
| c0383c3 | ai config 三 project 各 10；phase4a-final 12 | 42 通過／0 失敗／0 略過 | 同上，不與後續完整矩陣相加 |
| ce295c7 | npm run typecheck | exit 0，0 型別錯誤 | my-trip-app-wt-fin/test-results/phase4a/REGRESSION.md，Final SHA ce295c7 節 |
| ce295c7 | git diff --name-only -z 8fcc9e7 HEAD 送 xargs -0 npx eslint | exit 0，0 errors／11 warnings（2 img、9 非支援檔忽略） | 同上 |
| ce295c7 | npm test | 787 通過／0 失敗／0 略過 | 同上 |
| ce295c7 | npm run test:scripts | 169 通過／0 失敗／0 略過 | 同上 |
| ce295c7 | node scripts/dev/with-isolated-env.mjs -- npm run build（共享鎖） | exit 0，17/17 靜態頁 | 同上 |
| ce295c7 | 19 組完整 mock（命令與逐組數字見下表） | **496 通過／0 失敗／4 原定略過** | 同上，worker-m-ce295c7 原始 log |
| 60a540c（P 原工作分支；整合對應 a39b159，文件 0264935） | npm run typecheck；變更檔 eslint；npm test；npm run test:scripts | 型別 0；lint 0/0；791／169 通過，各 0 失敗／0 略過 | my-trip-app-wt-fin/docs/ai-import/PERF_GAP.md；不宣稱在 0264935 重跑 |
| 同上 P 受測內容 | npm run test:db（原 manifest，PGlite）；service／supabase focused 單元 | 251／34 通過，各 0 失敗／0 略過 | 同上；不是完整真 PG DB suite |
| P 提案 72bca04（整合對應 277047e） | node --experimental-strip-types scripts/import/bench-read-perf.mjs | exit 0；5 組、15 次完整輸出比較、150 次拒絕；含 rollback | 同上及 proposed/pglite-read-perf.json；僅記憶體 PGlite |
| 60a540c 的最終程式內容 | ai config 三 project 各 10；phase1-management pretrip 2；隔離 build | mock 32 通過／0 失敗／0 略過；build 17/17 | PERF_GAP.md；與完整矩陣分列 |
| **0264935** | **完整 mock 重跑** | **rerun on 0264935 in progress** | 工作者 M2；不得用 ce295c7 代填 |

**【協調者待填】M2 最終結果：受測 SHA＝____；型別＝____；lint＝____；單元＝____；腳本＝____；build＝____；完整 mock 通過／失敗／略過＝____；原始證據路徑＝____。**

ce295c7 的逐組計數如下；每列 0 失敗。命令均先設 library env，再用共享鎖，一次一個 project。

| config／project | 通過 | 略過 |
| --- | ---: | ---: |
| default／desktop-chromium | 83 | 2 |
| default／mobile-pixel | 84 | 1 |
| default／mobile-iphone | 84 | 1 |
| default／demo-smoke | 1 | 0 |
| default／travel-desktop | 5 | 0 |
| default／phase1-management | 24 | 0 |
| default／currency-mobile | 1 | 0 |
| default／travel-mobile | 5 | 0 |
| default／ai-import-mobile | 10 | 0 |
| default／phase4-features | 7 | 0 |
| default／home-finish | 30 | 0 |
| playwright.home.config.ts／desktop-chromium、mobile-pixel、mobile-iphone | 各 30 | 0 |
| playwright.finish.config.ts／integrated-production | 30 | 0 |
| playwright.ai.config.ts／desktop-chromium、mobile-pixel、mobile-iphone | 各 10 | 0 |
| playwright.phase4a.config.ts／phase4a-final | 12 | 0 |

default 實際形式：`flock --close /tmp/trip-e2e.lock env TRIP_E2E_PROJECTS=<project> npx playwright test --project=<project>`；其他 config 加 `--config=<config>`，每個 project 分開執行。完整實際命令與 log 名稱在上述 REGRESSION.md。

## 真 C 層最終結果（協調者執行）

以下每列受測 SHA 均為 **0264935**；SHA 檔見 final3/SHA。前段測試服務與 3000 重啟持久化分開記錄。

| 命令／suite | 結果 | 證據 |
| --- | --- | --- |
| node --experimental-strip-types scripts/local/verify-import.mjs --layer c | 2 PASS／0 FAIL | final3/verify-import.log |
| node --experimental-strip-types scripts/local/verify-api.mjs --layer c | 16 PASS／0 FAIL | final3/verify-api.log |
| node --experimental-strip-types scripts/local/verify-concurrency.mjs --layer c | 8 PASS／0 FAIL，真 PG 連線 | final3/verify-concurrency.log |
| LOCAL_SUITE=ai-candidates | 3 passed／0 failed／0 skipped | final3/ai-candidates.log |
| LOCAL_SUITE=import | 1 passed／0 failed／0 skipped | final3/import.log |
| LOCAL_SUITE=korea | 1 passed／0 failed／0 skipped；K01–K03 | final3/korea.log |
| LOCAL_SUITE=tour | 3 passed／0 failed／0 skipped | final3/tour.log |
| LOCAL_SUITE=acceptance | 5 passed／0 failed／0 skipped | final3/acceptance.log |
| LOCAL_SUITE=feature-a09 | 1 passed／0 failed／0 skipped | final3/feature-a09.log |
| LOCAL_SUITE=feature-b06 | 2 passed／0 failed／0 skipped | final3/feature-b06.log |
| LOCAL_SUITE=feature-b07 | 1 passed／0 failed／0 skipped | final3/feature-b07.log |
| LOCAL_SUITE=feature-b11 | 1 passed／0 failed／0 skipped | final3/feature-b11.log |
| LOCAL_SUITE=feature-b12 | 1 passed／0 failed／0 skipped | final3/feature-b12.log |
| LOCAL_SUITE=feature-c01 | 1 passed／0 failed／0 skipped | final3/feature-c01.log |
| LOCAL_SUITE=feature-c08 | 1 passed／0 failed／0 skipped | final3/feature-c08.log |
| LOCAL_SUITE=persistence | 1 passed／0 failed／0 skipped；3000，local:down/up 後 | final3/persistence.log |
| count-trial-trips（前後） | LOCAL_TRIAL_TRIPS 7 → 7 | final3/alpha-before.txt、alpha-after.txt |

真本機共用形式（協調者需要重驗時使用，不是要求 Frank 手動重跑）：

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
flock --close /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=<suite> LOCAL_APP_URL="$COORDINATOR_C_APP_URL" LOCAL_MARKER="$COORDINATOR_MARKER" npx playwright test --config=playwright.local.config.ts
```

suite 逐一替換上表名稱；korea／persistence 沿用同一 marker。三個 verify 腳本也逐一持共享鎖執行。只用 makeFixture／test-only 帳號與獨立合成旅程，保留 alpha 與原試用資料。這些要求的 C 層套件已在 final3 完成，沒有尚欠的同名 suite。

版本歷程：local/ 第一輪屬 241bb1b；final/ 屬 166dc67；final2/ 屬 ce295c7；final3/ 屬 0264935。每輪計數不相加。241bb1b 的 ai-candidates 第 2 案有一次點擊後立刻讀 DB 的競速失敗（整組 2 passed／1 failed），重跑相關兩案 2/2；166dc67 改用 expect.poll，後三輪各 3/3。所有前後 alpha 記錄維持 7，local/ 有舊計數檔名，見原始目錄。

ce295c7 mock 的 phase4-features 首次 6 passed／1 failed（C08 原 45 秒總時限），相同 SHA 原斷言與時限重跑 7/7；最終 496 不重複加首次六案。早期 worker 的 SIGTERM／殘留隔離鎖啟動失敗保留於各自報告，未完成組不當成通過。沒有 force click、刪測試或弱化斷言。

## 限制、略過與 owner 決策

- **效能尚有缺口。** 15.3 秒是一次成功預覽，不是效能門檻通過；小 fixture 無法代表大旅程。協調者仍需在獨立合成旅程，對 5／15／50／200 個既有候選各貼 11 筆，量 read／prepare／apply／完整 action，保持 authenticated statement_timeout=8s，核對預覽不改資料、只加三筆與重送不重複。目前沒有覆蓋此大小矩陣的既有 LOCAL_SUITE；不可把 ai-candidates 3/3 當成它的結果。是否另立 SQL 審查工作由 owner 決定；本輪不能套提案。若另獲批准，只在可丟棄隔離庫驗 APPLY、完整 DB/RLS／並行及 ROLLBACK。
- **選取預設由 owner 決定。** 預覽沿用原本全勾選所有可確認項目；要十取三須取消其餘可選項。是否改為預設不勾，尚未改動。
- **契約缺口。** 來源日期放 description，App 貼入日另存 obtained_on；簡版來源一律 ai／trip／待查，不自動查外部網址或裁定自然語言衝突。不同幣別估價保留在 import_data，候選池 price 仍沿旅程幣別；省略分類時原寫入器預設景點。是否擴充這些欄位須另定需求，本輪沒有新增欄位或 SQL。
- 「看這批候選」開整個 /trip/[id]/plan，沒有批次篩選 URL。mock 匯入 workspace 與候選池分開；真連接由 C 層驗證，不能用 mock 畫面替代。
- 完整 mock 在 0264935 的重跑進行中，協調者補上方明確待填行。ce295c7 的四個原定略過：desktop 手機主題／手機相簿各一、兩款手機滑鼠拖曳各一。手機主題／相簿以正常成功斷言通過。
- 未驗證真 Google OAuth、R2、外部模型／MCP、實體手機／系統鍵盤、正式資料／備份、B 層 relock 與完整真 PostgreSQL DB suite。PGlite 251 不等同真 PG 全套。MCP_PLAN.md 只規劃，沒有新工具、遠端連線、provider、公用端點或服務金鑰。
- D: 約餘 60 GiB；local:up 預檢要求至少 60 GiB（50 保留＋10 映像），曾擋下一次。owner 可能需先清 D 槽空間；本工作者未執行 local:up/down。

## 文件與畫面

RESULT.md、TRY_AI.md、PROMPT.txt、SAMPLES.json、A01_A08.csv、MCP_PLAN.md、FILES.md；screenshots/ 內 39 張原圖與 README.md、MANIFEST.csv。含 A03 兩視窗、A04、A05，390 三主題入口／預覽／收據／Day 2，360／430／1440 sky 各四種畫面，以及 11 張 Edge 原圖。mock 圖逐位元比對 ce295c7 保存副本；Edge 一般頁原圖未各附 SHA，不提升為 0264935 全頁重驗。清單與來源雜湊見 FILES.md、screenshots/MANIFEST.csv。

依據：完整 owner spec（Trip_Record_Ruflo_Phase_4A.md）；上輪 ui-finish/run-20261227 的 RESULT、AI_NEXT、VERSIONS、REPRO、STEPS、兩 CSV 與圖；my-trip-app-wt-fin 的 test-results/phase4a/{RESULT,COUNTS,REGRESSION}.md、docs/ai-import/{PHASE4A_HANDOFF,REGRESSION,PERF_GAP}.md、proposed/、8fcc9e7..0264935 提交；本目錄 local/、final/、final2/、final3/、a08/、perf/、edge/。未讀取密碼檔或 .env，交付不附密碼、token、票碼或真實個資。

文件工作者實際執行（文件版本，讀取的三個轉接／格式／範例來源檔與 0264935 無差異）：

- `node --experimental-strip-types /tmp/check-phase4a-docs.mjs`：6 passed／0 failed；提示詞原檔／App 產物一致、十筆樣本一致、裸 JSON／fence 轉接、零元／未知／待查。純資料函式，沒有服務或 DB 寫入。
- `python3 /tmp/check-phase4a-handoff.py`：5 passed／0 failed；CSV 八案、39 PNG 格式／來源／雜湊、文字敏感模式／非合成信箱、final3 計數、M2 待填行。只掃本次交付文字，沒有讀取 credentials／.env；文字掃描不是圖片 OCR。
- `git -C /home/frank/projects/travel-record-project/my-trip-app-wt-fin diff --exit-code 0264935 -- lib/import/ai-sample.ts lib/import/ai-format.ts lib/import/ai-candidates.ts`：exit 0。
- `git diff --check`：exit 0（本工作樹文件）；產品 typecheck／lint／test／build／瀏覽器沒有因本次文件再跑。

自己的文件提交紀錄與完整交付檔名見 FILES.md。
