# Playwright 載入與子程序錯誤紀錄修正

本次只修工具；production 真庫路徑仍受原有 `LOCAL_PERF_PRODUCTION_IMPORT_USES_MOCK` 保護。`--list` 成功只證明載入及註冊成功，不代表 production 或真 p 量測通過。未改 App、reviewed SQL、RPC、permissions、套件或環境檔；authenticated 8 秒、重新授權、版本與撤銷檢查均保留。

## 原因與修改

在 Node `v24.19.0` 的 Playwright loader 重現：package.json 沒有 `type=module`，`.ts` 設定檔依 CommonJS 處理。原設定檔靜態匯入 `p4a2-plan.mjs`，經 Playwright 同步 `registerHooks` 的 require 路徑，`isRequire` 將它轉為 CommonJS。測試圖稍後以原生 ESM 載入同一模組時，named export 連結失敗，報 `does not provide an export named 'assertRoundTarget'`；`No tests found` 是隨後結果。不是原檔缺 export，也不是 DB、登入或畫面斷言失敗。

設定檔改為原生 `import('./scripts/import/p4a2-plan.mjs').then(...)`；Playwright 等待匯出的 configuration promise，先完成 ESM 載入，再執行同一個 target guard 和設定。沒有複製 guard、改全專案 module type、強迫舊 loader、改套件或關閉檢查。另把 attempt 檔案與 evidence writer 的建立移到 test callback，避免 `--list` 寫入或覆蓋量測證據。

子程序原先僅保留符合固定格式的 marker，SyntaxError 與堆疊全被丟棄。現在 `execution.json` 各保存 stdout／stderr 最後 8192 bytes，附 bytes／truncated，以及 exit_code／signal／error_code／markers。UTF-8 逐串流解碼，完整行先清除 JWT、含帳密 URL、Bearer 與 token／password 等欄位，再截尾；超過 16384 bytes 的單行整行省略，避免截在敏感值中間。等待 `close`，確保 pipe 已讀完；spawn 失敗仍寫出 error code，並移除 signal listeners。marker 最多 100 行，每行最多 300 字元。原始完整輸出不寫入磁碟。

## 離線驗證

新增回歸測試先在原實作確認失敗，再驗證修正。四個案例涵蓋跨 chunk／UTF-8 的清除與截尾、尾端 SyntaxError／No tests found、spawn error，以及兩裝置×兩模式的真 Playwright `--list`。列案後輸出目錄仍為空，沒有啟動服務或瀏覽器。

| 命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p scripts/import/p4a2-typecheck.json` | exit 0 |
| 下列變更檔 ESLint | exit 0；0 errors／0 warnings |
| `npm test` | exit 0；91 pass／0 fail／0 skipped（Node reporter 的檔案數） |
| `npm run test:scripts` | exit 0；232 pass／0 fail／0 skipped |
| `--list`：兩裝置×兩模式 | 各 exit 0；各 `Total: 1 test in 1 file` |

```bash
npx eslint playwright.p4a2.config.ts tests/local/p-perf-production.ts scripts/import/p4a2-run.mjs scripts/import/p4a2-output.mjs scripts/import/p4a2-child.test.mjs
```

沙箱的子程序 pipe／spawnSync 曾回 EPERM 或空輸出；允許相同離線測試所需的子程序及暫時 loopback listener 後通過，未削弱斷言。小型完整 log 留在 `/tmp/p4a2-fix-*.log`；repo 不納入 raw log。

## 協調者重跑順序

既有 `/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev` 失敗證據完整保留，由 coordinator 自行歸檔。本次用新的 `perf-dev-loader-fix`，不刪除或覆蓋舊輪。不重建、seed 或重套 SQL；沿用目前已套 reviewed SQL 的 p。空間、安全前置檢查失敗就先停止；不要因此降低門檻或改目標。

1. 測試終端確認版本與 SQL。以下新目錄若已存在就停止，另選全新目錄。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
git status --short
git log -1 --format='%h %s'
export P4A2_DEV_OUT=/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-loader-fix
test ! -e "$P4A2_DEV_OUT" || exit 1
mkdir -m 700 "$P4A2_DEV_OUT"
node scripts/local/perf-sql.mjs --layer p status
node scripts/local/perf-sql.mjs --layer p snapshot
cp .local-supabase/p/perf-snapshots/snapshot.json "$P4A2_DEV_OUT/reviewed-functions.json"
```

status 必須是 applied；driver 仍逐輪檢查 reviewed MD5、PG17、authenticated 8 秒及 `track_functions=none`。不需要開 profiling。

2. 先列案，兩種模式各兩裝置；不需要啟動 App，也不需要先建立 PERF_OUTPUT 子目錄。

```bash
export LOCAL_LAYER=p
export LOCAL_APP_URL=http://127.0.0.1:3200
export PERF_ROUND=200-r1
for PERF_MODE in development-diagnostic production; do
  for LOCAL_PERF_DEVICE in desktop-chromium mobile-pixel; do
    PERF_MODE="$PERF_MODE" LOCAL_PERF_DEVICE="$LOCAL_PERF_DEVICE" PERF_OUTPUT="$P4A2_DEV_OUT/list-$PERF_MODE-$LOCAL_PERF_DEVICE" node node_modules/@playwright/test/cli.js test --config=playwright.p4a2.config.ts --list || exit 1
  done
done
```

3. 若舊 p App 還在，先在它原終端正常 Ctrl-C，只停本工作樹的 3200。marker 綁 SHA，提交後必須重啟這個 App。App 終端執行並等 Ready：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
export P4A2_DEV_OUT=/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev-loader-fix
node scripts/local/perf-dev-log.mjs --out "$P4A2_DEV_OUT"
```

4. 測試終端逐行執行、各自記 exit code；不得並行，不與 build 或 profile 同跑。

```bash
export PERF_MODE=development-diagnostic
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
node scripts/import/p4a2-run.mjs --mode dev-diagnostic --round 200-r1 --out "$P4A2_DEV_OUT"
node scripts/import/p4a2-run.mjs --mode dev-diagnostic --round 200-r2 --out "$P4A2_DEV_OUT"
node scripts/import/p4a2-run.mjs --mode dev-diagnostic --round 200-r3 --out "$P4A2_DEV_OUT"
node scripts/import/p4a2-analyze.mjs --out "$P4A2_DEV_OUT" > "$P4A2_DEV_OUT/analysis.json"
node scripts/local/perf-sql.mjs --layer p status
```

兩裝置×三輪應各有六個 planned attempts；failed／not_reached 都保留。若子程序失敗，先看 `<round>/<device>/execution.json` 的 stderr_tail／stdout_tail，再與 attempts／activity／resources／Next logs 對照，不直接宣稱 DB 或寫入失敗。安全前置失敗先停止處理；一般量測失敗依原 runbook 保留其餘輪。完成後在 App 終端正常 Ctrl-C。

尚未驗證：修正後 real-p 的三輪瀏覽器、RAF／RPC／DB diff／收據與重送、採樣成本、磁碟尖峰；production 真庫效能仍 BLOCKED。此次未執行 Docker、Supabase CLI、build、App、真瀏覽器或真 DB，未動舊失敗證據、B/C 或 3000。
