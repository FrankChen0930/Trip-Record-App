# 50 筆桌機重送診斷

後續真 p 已到達重送，但首次與重送收據的文字解碼不同。UTF-8 修正與新輸出目錄 `perf-dev-resend-50b` 的重驗命令見 [RESEND_UTF8.md](RESEND_UTF8.md)；以下保留原輪指引與檢查紀錄。

協調者回報 `perf-dev-resend-fix` 的 200 筆預覽約 13.5–14.5 秒，六次 confirm_preview 皆逾時，未進入 resend。本次新增獨立 `50-resend`，用 50 筆候選驗收能到達確認的瀏覽器重送路徑；不能以本輪結果取代 200 筆失敗或正式建置效能證據。

`50-resend` 與 `200-resend` 只允許 development-diagnostic、桌機 Chromium、首輪一次加五次暖機。一般 diagnostic 計畫仍只有 `200-r1..r3`；production 計畫不變。driver 核對完整回合定義，拒絕其他 resend 名稱、尺寸、次數或裝置變更。單元測試涵蓋 CLI、driver guard、首輪／暖機及兩種模式的拒絕條件。

兩個 resend 回合共用既有 `tests/local/p-perf-production.ts`，未改斷言：預覽 11 筆、預選零筆、勾三筆、收據新增三筆、DB 只增所選三筆，其餘資料保持相同；重送完整收據與 createdIds 相等、完整 DB 快照相等、replay_diff=0；重新載入後仍可查看收據且 DB 相同。receipt 與 database 的 replay_check 分別記錄，即使收據檢查失敗仍查 DB。SQL、RPC、權限與 authenticated 8 秒限制不變。

## 協調者依序執行

沿用既有 disposable p 與 reviewed SQL，不重建、不 seed、不套 SQL。先在舊 App 原終端正常 Ctrl-C，只停止本 worktree 的 3200。新 launcher 必須在此次提交完成後啟動，以通過同 SHA、worktree 與 output marker 檢查。保留舊輸出；新目錄若已存在就停止。

測試終端：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
git status --short
git log -1 --format='%h %s'
export P4A2_RESEND50_OUT=/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-resend-50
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
node scripts/local/perf-dev-log.mjs --out /home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-resend-50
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

## 本機檢查與未驗項目

| 命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0，無型別診斷 |
| `npx eslint scripts/import/p4a2-plan.mjs scripts/import/p4a2-plan.test.mjs scripts/import/p4a2-diagnostic.mjs` | exit 0，0 errors／0 warnings |
| `npm test` | exit 0，91 個檔案層級結果 pass，0 fail／skipped／cancelled |
| `npm run test:scripts` | 沙箱內 exit 1，220 pass／21 fail（子程序／loopback EPERM 及衍生失敗）；原命令放寬沙箱後 exit 0，241 pass／0 fail／skipped／cancelled |
| 下列 Playwright `--list` | exit 0，Total: 1 test in 1 file，50-resend desktop first + five warm |
| `git diff --check` | exit 0 |

```bash
env LOCAL_LAYER=p LOCAL_APP_URL=http://127.0.0.1:3200 PERF_MODE=development-diagnostic PERF_ROUND=50-resend PERF_OUTPUT=/tmp/p4a2-resend50-list LOCAL_PERF_DEVICE=desktop-chromium npx playwright test --config=playwright.p4a2.config.ts --list
```

新增計畫測試在修改前 0 pass／1 fail（LOCAL_PERF_ROUND），修改後計畫與診斷兩檔 17 pass／0 fail。reviewed apply／rollback 的 SHA-256 仍為 `a7555fb7ab31d2c7cd57523f3ff08321a6be2398959edbc65fbcbaf3e283f435`／`d9c3930f0a88f31dc0a54f1e0a7b7a3fc27e826183bfd56fbfac321bf08c36ff`，相對 `0e65c56` 無 SQL 差異。

僅執行離線測試與 Playwright 列案；未啟動瀏覽器、App、Docker 或真 DB。50 筆真 p 的六次重送、DB 快照、重新載入收據仍待協調者執行；200 筆 confirm_preview 逾時、production-build 效能與日常 C 升級尚未解決。
