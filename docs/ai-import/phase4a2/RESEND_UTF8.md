# Flight 收據 UTF-8 解碼修正

協調者在 `fb36b12` 的 `perf-dev-resend-50` 完成六次 preview／confirm_preview／confirm，write_diff=3；重送 DB 檢查成功、replay_diff=0、完整快照相同，但 receipt equality 失敗。保存的 `browser-desktop-chromium.evidence.jsonl` 首次收據顯示 `é¦–çˆ¾`，重送顯示 `首爾`。舊證據保留，不能補稱收據通過。

`tests/local/p-perf-production.ts` 原本對瀏覽器 Response 與 APIResponse 分別呼叫 `.text()`。現在兩者都經 `flightResponseText`，先 `await response.body()` 取得 Buffer，再明確 `.toString('utf8')`。Flight 參照解析、完整收據與 createdIds equality、DB 完整快照、replay_diff=0、重載收據斷言均保留；沒有正規化欄位或字串。

新增合成單元測試使用 `首爾 서울 café 🧳 e\u0301`：先證明相同 UTF-8 bytes 分別經 latin1／UTF-8 的舊 text 路徑會不同，再證明兩個 response 的 body 路徑都保留原字串、組合字元與整張收據。測試也核對兩個 body 都有被讀取。SQL、RPC、權限、authenticated 8 秒、App 與套件均未修改。

## 協調者依序執行

沿用既有 disposable p 與 reviewed SQL，不重建、不 seed、不套 SQL。先在舊 App 原終端正常 Ctrl-C，只停止本 worktree 的 3200。新 launcher 必須在此次提交完成後啟動，以通過同 SHA、worktree 與 output marker 檢查。保留舊輸出；新目錄若已存在就停止。

測試終端：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
git status --short
git log -1 --format='%h %s'
export P4A2_RESEND50_OUT=/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-resend-50b
test ! -e "$P4A2_RESEND50_OUT" || exit 1
node --input-type=module -e 'import { preflight } from "./scripts/local/local-preflight.mjs"; if (!await preflight("p", 3200, console.log, { resume: true })) process.exitCode = 1;' || exit 1
node scripts/local/perf-sql.mjs --layer p status || exit 1
```

確認 status 仍為 applied、preflight 通過且 3200 空閒，再建立輸出目錄；前置條件失敗時停止，不降低空間門檻。

```bash
mkdir -m 700 "$P4A2_RESEND50_OUT" || exit 1
```

另開 App 終端啟動，等待 Ready：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node scripts/local/perf-dev-log.mjs --out /home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-resend-50b
```

回測試終端執行唯一量測命令，再查 SQL 狀態。兩個命令各自記 exit code，量測失敗也保留全部輸出：

```bash
export LOCAL_LAYER=p
export LOCAL_APP_URL=http://127.0.0.1:3200
export PERF_MODE=development-diagnostic
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
node --experimental-strip-types scripts/import/p4a2-run.mjs --mode dev-diagnostic --round 50-resend --out "$P4A2_RESEND50_OUT"
echo "50-resend exit=$?"
node scripts/local/perf-sql.mjs --layer p status
echo "SQL status exit=$?"
```

driver 仍查 reviewed MD5、PG17、authenticated 8 秒與 track_functions=none，收集有大小上限的 server logs、資源與 DB activity。只跑桌機，不跑 direct bench 或 build。結束後在 App 終端正常 Ctrl-C。

驗收 `50-resend/summary.csv` 與 `50-resend/desktop-chromium/browser-desktop-chromium.{attempts.json,evidence.jsonl}`：六次皆 preview／confirm_preview／confirm／resend success，write_diff=3、replay_diff=0，resend_receipt_outcome 與 resend_database_outcome 皆 success，resend db_diff 全部 unchanged=true。HTTP 200 不能代替收據與 DB 驗收。三輪矩陣分析器不納入此專項；不要合併到 200 筆效能統計。

## 離線結果與未驗項目

| 命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0，無型別診斷 |
| `npx eslint scripts/import/browser-perf-auth.mjs scripts/import/browser-perf-auth.test.mjs tests/local/p-perf-production.ts` | exit 0，0 errors／0 warnings |
| `npm test` | exit 0，91 個檔案層級結果 pass，0 fail／skipped／cancelled |
| `npm run test:scripts` | 沙箱內 exit 1，221 pass／21 fail（子程序／loopback EPERM 及衍生失敗）；放寬沙箱後原命令 exit 0，242 pass／0 fail／skipped／cancelled |
| `node --test --test-isolation=none scripts/import/browser-perf-auth.test.mjs` | exit 0，5 pass／0 fail／skipped／cancelled |
| 下列 Playwright `--list` | exit 0，Total: 1 test in 1 file；僅列案 |
| `git diff --check` | exit 0 |

```bash
env LOCAL_LAYER=p LOCAL_APP_URL=http://127.0.0.1:3200 PERF_MODE=development-diagnostic PERF_ROUND=50-resend PERF_OUTPUT=/tmp/p4a2-resend50b-list LOCAL_PERF_DEVICE=desktop-chromium npx playwright test --config=playwright.p4a2.config.ts --list
```

另以記憶體中的舊 `.text()` 實作執行相同測試，4 pass／1 fail，新增 UTF-8 案失敗；修正實作為 5 pass／0 fail，沒有改斷言。reviewed apply／rollback 的 SHA-256 仍是 `a7555fb7ab31d2c7cd57523f3ff08321a6be2398959edbc65fbcbaf3e283f435`／`d9c3930f0a88f31dc0a54f1e0a7b7a3fc27e826183bfd56fbfac321bf08c36ff`，相對 `0e65c56` 無 reviewed SQL 差異。

本次未執行 build、App、瀏覽器或真庫操作。UTF-8 修正後的六次真 p 收據與 DB 驗收仍待協調者依上方命令完成；200 筆逾時、production-build 效能與日常 C 升級仍未解決。
