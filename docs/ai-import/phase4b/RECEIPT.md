# Phase 4B B：重送收據

已用離線合成 HTTP 與實際 Chromium 找到第一個差異，並修正 harness 的取值來源。真 p 的新一輪尚未執行；不能據此回填上輪十二次失敗為通過。基底為 `8df2d74`，工作分支 `wt/p4b-receipt`。工具提交 `39e7a7c`：fix(perf): capture Flight receipt bytes before Chromium decoding。

## 第一個差異

舊 harness 透過 request event 保存首次 apply 的 Request，再用 `original.response().body()` 取得回應；不是從 route handler 保存上游位元組。原 route 只有目標檢查與 `continue()`，沒有 `fetch()`／`fulfill()` 或字串轉碼。`e6b72c4` 雖改成 `body().toString('utf8')`，但錯誤已在 `body()` 返回之前出現。

合成伺服器只綁定 `127.0.0.1` 隨機埠，以 `text/x-component` 回傳「首爾」、`서울`、`🧳`，刻意把「首」的 UTF-8 第一個 byte 與後續 bytes 放在不同 HTTP chunks。相同收據涵蓋內嵌、`n:`／`"$n:path"` 引用及歷史陣列；POST 也含三種文字。

| 層次 | charset 缺省 | `charset=utf-8` |
| --- | --- | --- |
| HTTP 合成 bytes | 正確 | 正確 |
| 瀏覽器 `fetch().arrayBuffer()` | 與合成 bytes 相同 | 相同 |
| 上游 `route.fetch()` 的 `APIResponse.body()` | 相同 | 相同 |
| CDP `Network.getResponseBody` | `base64Encoded=false`，body 已是亂碼文字 | 文字正確 |
| 頁面 `Response.body()` | 與 HTTP bytes 不同；UTF-8 解碼呈 `é¦–çˆ¾` | 相同 |
| 重送 `APIResponse.body()` | 相同 | 相同 |
| 正確 bytes → UTF-8 → Flight parser → 完整物件 | 與獨立合成預期相同 | 相同 |

第一個可觀察差異是 Chromium/CDP 提供回應本文時，已將 charset 缺省的 Flight bytes 解成錯誤文字。安裝版 Playwright `node_modules/playwright-core/lib/coreBundle.js` 的 `Network.getResponseBody` callback，在 `base64Encoded=false` 時執行 `Buffer.from(response.body, 'utf8')`；因此 `.body()` 回傳的 Buffer 也不是原 HTTP bytes。這不是本輪 App 發送亂碼的證據，合成瀏覽器實際消費的 bytes 正確。

24 組矩陣＝4 種攔截（無攔截、`continue()`、API bytes → Buffer fulfill、API bytes → 正確 UTF-8 string fulfill）× 3 種 Flight 形狀 × 2 種 charset。四種攔截均重現相同 CDP 差異；`continue()` 不是必要條件。Buffer 與正確字串 fulfill 都沒有改變瀏覽器消費的 bytes，但都不能修復頁面 `Response.body()` 的擷取結果。`postData()` 與 `postDataBuffer()` 均與已知 POST 原文相同，使用 `postData()` 重送後伺服器收到的 bytes 也相同。每一組矩陣另要求恰好 48 個上游 POST：每案原請求一次、顯式重送一次。另以 gzip 跑相同 24 案也通過，檢查 API 解壓後實體 bytes 與瀏覽器消費的 bytes 一致；不把它稱為壓縮後的線路 bytes。

已逐筆檢查上輪兩個 `50-resend` 的 `replay_check`：各 6 個 receipt failure 都同時出現上述錯字與正確文字，各有 6 個 database success。這與離線重現一致。上輪未保存原 HTTP bytes，不能聲稱逐 byte 證明十二次都來自同一 CDP 行為；新真 p 輪仍須完成。

## 修正與比對

- 僅 harness 的同源 server-action POST 改用一次 `route.fetch({maxRedirects:0,maxRetries:0})`。保存其 `APIResponse.body()` Buffer，再 `route.fulfill({response,body:bytes})`；不加 charset、不改 App、不修補亂碼。其他請求仍依原允許來源 `continue()`／`abort()`。上游失敗會 abort，沒有 fallback 重送。
- 首次與重載歷史收據從這個 Buffer 解碼，不再從 Chromium 的頁面 Response 取本文。顯式 replay 保持使用 APIResponse，改送原 Request 的 `postDataBuffer()`，禁用 redirect 與 retry。每次仍用既有 token／cookie 路徑與既有服務重新授權。
- Flight parser 沿 `0.a` 解析同一 JSON 契約，增加從 history action 陣列精確選擇唯一 batch 的入口。缺失、重複、不完整與未知引用仍拒絕。
- 保留完整 deep equality：pending、digest、createdIds、原文字串及任何額外欄位都比較。createdIds 另驗恰好三筆及重送一致。使用 Node `deepStrictEqual` 失敗後只輸出安全差異；沒有刪欄位、修字、Unicode 正規化或寬鬆比較。
- receipt、完整 DB snapshot、reload-history 三個檢查獨立執行，任一失敗仍執行其他檢查。重新載入後也比較歷史收據與首次、replay 兩者，並保留畫面「新增 3 筆」與完整 DB snapshot 不變。history 解析失敗時仍另外檢查重載後的 DB，結果列於 `reload_check`。

轉送會緩衝整張 Flight 回應，增加 harness 延遲並改變串流到達時點。attempt 明列 `receipt_transport=route-fetch-buffer`；此輪是收據正確性診斷，不能把耗時與舊 `continue()` 輪直接當 App 效能 A/B。authenticated 8 秒及全部 App、SQL、RLS、角色、grants、重新授權、版本與 undo 保護保持原樣。

## 證據格式

完整收據與 DB snapshot 留在測試記憶體做原物件比較；公開輸出分開保存安全投影：

| kind／source | 內容 |
| --- | --- |
| `receipt_snapshot/first` | 首次完整收據的 SHA-256 與序列化 bytes |
| `receipt_snapshot/replay` | 重送收據的完整指紋、與首次的 equal 與最多 12 個差異路徑 |
| `receipt_snapshot/reload_history` | 重載後 history action 收據的相同資訊 |
| `database_snapshot/after_apply`、`after_replay`、`after_reload` | 各完整 DB snapshot 的獨立指紋；後兩份附與 apply 的比較 |
| `replay_check/receipt`、`database`、`history` | 三個獨立通過／失敗結果 |

指紋只排序物件 keys，陣列順序與字串完全保留；排序只用於證據，不影響 deep equality。差異路徑之外僅留值的 hash／bytes，未知動態 key 顯示 `[key]`，不保存原始 Flight、POST、token、收據全文或 DB 列。另以 `receipt_transport/first` 保存來源、本文 bytes 及限制 100 bytes 的 content-type，供真 p 核對 charset。沿用每檔 4 MiB 上限；截斷／不可取得屬證據缺口，不能當通過。

## 離線檢查

採用 test-driven-development 與 verification-before-completion。新增單元測試先得到 5 pass／2 fail（缺 historyReceipt／forwardFlight）；證據測試先為 10 pass／1 fail（缺 receiptEvidence），補上實作後通過。另以真 Chromium 的舊取值路徑得到預期失敗，並以新取值路徑完成矩陣。未刪除既有測試。

最終獨立紀錄：`/tmp/trip-p4b-receipt-4ab.DkTSq6/`，`results.json` 保存命令、exit 與 log bytes。所有實跑結果如下；不是沿用前輪數字。

| 命令 | 實際結果 |
| --- | --- |
| `npm run typecheck` | exit 0，無型別診斷 |
| `npx tsc --noEmit -p scripts/import/p4a2-typecheck.json` | 最終 exit 0，涵蓋 browser harness；首次曾有 callback 的 TS7006，補上 JSDoc 契約後通過 |
| 下方變更檔 ESLint | exit 0，0 errors／warnings；最後 probe／harness 修改後另驗 exit 0 |
| `node --test scripts/import/browser-perf-auth.test.mjs scripts/import/p4a2-diagnostic.test.mjs` | exit 0，20 pass／0 fail／0 skipped／0 cancelled |
| `npm test` | exit 0，796 pass／0 fail／0 skipped／0 cancelled，以本次 Node reporter 為準 |
| `npm run test:scripts` | exit 0，247 pass／0 fail／0 skipped／0 cancelled |
| `env -u DB_TEST_URL DB_TEST_REVIEWED_SQL=1 node --experimental-strip-types --test --test-isolation=none tests/db/import-adapter.test.mjs` | PGlite，exit 0，18 pass／0 fail／0 skipped／0 cancelled；非全套 DB、非真 PG17 |
| 下方 Playwright `--list` | exit 0，Total: 1 test in 1 file；沒有啟動真 p 瀏覽器 |
| 合成 probe `--assert-legacy` | 預期 exit 1，完整相等失敗，安全差異指向 pending 的原文字串 |
| 合成 probe（一般／`--gzip`） | 各 exit 0、各 24 案；合計 48 案，原物件與已知合成預期相同 |
| `git diff --check`、工具提交前 `git diff --cached --check` | exit 0 |

```bash
npx eslint scripts/import/browser-perf-auth.mjs scripts/import/browser-perf-auth.test.mjs scripts/import/p4a2-evidence.mjs scripts/import/p4a2-diagnostic.test.mjs scripts/import/p4a2-plan.mjs scripts/import/p4a2-receipt-fixtures.mjs scripts/import/p4a2-transport-probe.mjs tests/local/p-perf-production.ts
env LOCAL_LAYER=p LOCAL_APP_URL=http://127.0.0.1:3200 PERF_MODE=development-diagnostic PERF_ROUND=50-resend PERF_OUTPUT=/tmp/trip-p4b-receipt-4ab.DkTSq6/list-output LOCAL_PERF_DEVICE=desktop-chromium npx playwright test --config=playwright.p4a2.config.ts --list
```

安裝版 Playwright Core 為 1.66.1；沒有安裝或變更套件。實跑檢查的 scripts／npm test 仍有既有 MODULE_TYPELESS_PACKAGE_JSON 警告，未改 package.json。首次一般 git add 因共用 Git metadata 唯讀而失敗；取得此 worktree 的 Git metadata 寫入權限後，工具提交成功，沒有修改其他分支。

## 空間與範圍

本 worker 實量：D free 起始 64,650,428,416 bytes，後續 64,639,614,976 bytes（高於 60 GiB 啟動線 205.141 MiB）；WSL 後續可用 764,417,417,216 bytes。這些不是測試峰值，也不能把時段差額歸因到本工作。工作樹約 848 MiB，其中既有 node_modules 約 747 MiB；沒有 .next 建置快取。本項目獨立暫存檢查檔約 205 KB，可於交接驗收後回收，影響僅離線紀錄；本輪未刪檔。既有 Docker 映像／volume 盤點與新 p 尖峰由協調者執行，worker 未呼叫 Docker，也不把未知量補成零。

App／lib／SQL／套件／環境檔相對基底沒有變更。未讀環境檔或 credentials，未執行 Next App、Docker、Supabase CLI、build、真庫、3000 或 B/C。重現及從新 p 開始的完整順序命令見 [RECEIPT_RUNBOOK.md](RECEIPT_RUNBOOK.md)。

未驗證：新 p 的 50 筆桌機首輪＋五次暖機、真 Next action 的三張收據、真 DB snapshot／network bytes 與轉送成本、真 App 畫面的原文。production、200 筆效能、日常 C、外部 MCP／模型與實體手機也未驗。本輪沒有外部請求或工具寫入，真正 MCP 的既有 `MCP_GRANT_REQUIRED` 邊界沒有變更。
