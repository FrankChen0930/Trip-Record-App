# ChatGPT 補測與 p 政策基準

此補測從 `f35edb1` 接續，位於 `wt/p4a1-sql`，原有 UI 提交已在分支中。`0264935..13d9d30` 僅文件差異。沒有改 SQL、schema、套件、環境或產品功能，沒有操作其他 checkout、3000、Docker 或本機資料庫。

`verify-api.mjs` 明確映射 `b → policies-b.json`、`c → policies-c.json`、`p → policies-c.json`。p 與 C 共用 upgrade manifest；phase4a1 只改函式，沒有改政策及 publication。保留完整 fingerprint 深比較和 publication 公開表數為 0 的斷言；不從 p 生成快照。單元測試覆蓋三個映射及未知層拒絕。

## 新 suite

`LOCAL_SUITE=ai-chatgpt` 適用 c／p，每次建立兩個獨立 `makeFixture()`，各有新的空白練習旅程及 test-only 帳號，最後按 fixture 的精確 UUID 清理。不使用 alpha、試用資料、mock 回應、外部網址查詢或 force click。登入沿用真 GoTrue 密碼 session，沒有驗 Google OAuth。

第一案從 `tests/fixtures/ai/chatgpt-a08.json` 讀原始文字，不重排、不修正，走「從 AI 對話加入」的 textarea 貼上。裸 JSON 和單一 json fence 都應顯示 11 候選、11 可確認、已選 0／11，確認停用。裸 JSON 選三筆後改貼 fence，驗新預覽歸零。驗全部待查、只有漢江公園顯示預估 KRW 0、景福宮／廣藏市場仍費用待查，東大門設計廣場兩個明示說法及唯一網址保留。

來源分開計數：附件明示 **2** 條；轉換後畫面應有 **12** 條來源紀錄，其中 **10** 條為系統補入的對話出處，獨立查證 **0**。測試逐條驗待查與最後查證未知，並驗 UI 明示系統補來源不代表獨立查證。這是待執行的真本機斷言，不宣稱新 suite 已通過真庫。

第二案從「載入合成範例」讀取並比對既有十筆 aiSample，驗 9 可確認、1 重複，恰好勾選前三筆。收據須為 3 匯入／6 未勾選／1 重複，「查看候選池」連到原候選池 URL。資料庫須恰好新增 3 候選，投票及正式行程不變；重載後歷史只有一批，重開收據仍相同、無複本。

兩案均比對預覽前後的候選、投票、正式行程與 import_sources 完整資料列（排序後）不變，允許既有 prepare 紀錄。第二案重載後再比對匯入結果完整快照。

截圖透過 `LOCAL_SHOTS` 儲存，固定 **390×844**、**1440×900**，每尺寸有 A08 零選取、內建範例零選取、內建範例三選取、收據，共 8 PNG。尺寸由 suite 設定；使用同一瀏覽器依序拍攝，保留 reduced motion。此 worker 沒有啟動真本機測試，尚未產生截圖。

## 協調者執行

確認 p 的 App 是這次程式碼且 reviewed SQL 狀態仍為實際 reapplied 後，依序執行，不需要重套 SQL或重建 seed：

```bash
node --experimental-strip-types scripts/local/verify-api.mjs --layer p

export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
flock /tmp/trip-e2e.lock env LOCAL_LAYER=p LOCAL_SUITE=ai-chatgpt LOCAL_APP_URL=http://127.0.0.1:3200 LOCAL_SHOTS=test-results/p4a1/ai-chatgpt npx playwright test --config=playwright.local.config.ts
```

第一個命令預期補驗 `LOCAL_API_16_POLICIES_PUBLICATION`；必須以實跑結果判定，不能把離線單元通過寫成 16/16 API 通過。第二個命令應跑 2 案及輸出 8 PNG。若協調者另要驗 C，suite 同名，改為 `LOCAL_LAYER=c LOCAL_APP_URL="$COORDINATOR_C_APP_URL"`，只在獨立授權 App 上跑。本 worker 不操作 C。

離線列案（不啟動 App、不讀取服務狀態、不連線資料庫）：

```bash
flock -w 45 /tmp/trip-e2e.lock env LOCAL_LAYER=p LOCAL_SUITE=ai-chatgpt LOCAL_APP_URL=http://127.0.0.1:3200 LOCAL_SHOTS=test-results/p4a1/ai-chatgpt npx playwright test --config=playwright.local.config.ts --list
flock -w 45 /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=ai-chatgpt LOCAL_APP_URL=http://127.0.0.1:3100 LOCAL_SHOTS=test-results/p4a1/ai-chatgpt npx playwright test --config=playwright.local.config.ts --list
```

以上兩個 --list 本次均 exit 0，各列 2 tests in 1 file。實際瀏覽器與資料庫結果、截圖尚待協調者執行。
