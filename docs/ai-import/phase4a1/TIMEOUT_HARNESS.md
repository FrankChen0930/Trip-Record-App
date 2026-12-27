# 57014 後繼續量測（協調者交接）

此修正只改 harness、離線測試及 p-perf suite，沒有改 SQL、套件或環境。沿用協調者現有 p 層及相同 seed；不要重跑 seed、啟動 Docker 或重設資料。原版 app_import_read 的 57014 是有效失敗證據，不能當成八秒成功耗時。

## 原版同 seed 重跑

從此 worktree 執行，先確認 SQL state 仍為 original，profiling 全輪保持原有設定：

```bash
node scripts/local/perf-sql.mjs --layer p status
LOCAL_DEBUG=1 node --experimental-strip-types scripts/import/bench-real.mjs --layer p original
LOCAL_DEBUG=1 node --experimental-strip-types scripts/import/bench-real.mjs --layer p profile-original
```

兩個量測命令若遇 timeout／failure 仍回 exit 1，但會跑完所有可量的尺寸及輪次；不能用 `&&` 串接，也不能因原版 57014 就不跑 profile。檢查每個檔案的 failure 類型、資料比對與 seed 不變條件後，再由協調者依既有 SQL review 流程決定是否推進版本。設定／權限／資料不變條件出錯仍可能立即停止。

此次協調者描述的舊路徑在 verifyReads 拋出，尚未寫 read-original.json，因此不會被新 baseline 的 wx 阻擋。重跑前若已有 **test-results/p4a1/read-original.json**，請移到另存的證據目錄，勿刪除或覆寫舊證據。要重建整個四版比對鏈時，**read-optimized-baseline.json** 也須一起另存，避免混用不同輪次的 fallback baseline；兩個 baseline 都用 wx 保護。其他 read CSV／各 label CSV、summary、functions JSON 會覆寫，想保留前次部分結果也請先另存。不要搬走或重建 perf-seed.json。

## 產物與比對

- `read-<label>.csv`／`.json`：四尺寸各 organizer／member，共八列。每列有 outcome、error_code，只有成功有 real_pg_ms／result JSON；timeout／failure 的 real_pg_ms 為 null（CSV 空白），不含 result。JSON 的 `trip`／`size`／`actor` 綁定同一 seed；耗時不參與 deepEqual。
- `read-original.json` 同時是不可覆寫的原版 baseline：每個成功的角色保留 JSON；每個逾時角色明記 timeout。原版一般 failure 不能當 equality baseline 通過。
- 原版成功者：後三版都要求成功並 deepEqual 原版。原版 timeout 者：optimized 必須成功，首份 JSON 存在 `read-optimized-baseline.json`；reapplied 必須成功且 deepEqual 該 JSON。restored／verify 可再次 timeout（comparison=`restored_timeout`），或成功且 deepEqual fallback（`equal_optimized_baseline`）。成功的回復版若無 fallback，不能宣稱相等。
- 比對結果在 comparison／comparison_error，與 RPC 的 outcome 分開，避免把成功 RPC 的耗時抹成失敗。comparison failure 設 exit 1，並保留後續角色結果。
- `<label>.csv`／`.summary.json`：全部四尺寸，每尺寸 run=0 首輪、run=1..5 暖機。explicit read、service preview+prepare、另一份等價寫入 fixture 的 preview+apply 各自嘗試；前一個 read 逾時不會阻止下一個 preview 嘗試。RPC 各步驟分列；上游失敗時不捏造未呼叫的 apply 資料。
- `profile-<label>.csv`／`.summary.json`：獨立 pass；失敗 RPC 與內部 read 都明記 timeout／failure，沒有 duration。只在 RPC 成功且函式統計 calls delta 符合已核對 SQL 路徑次數（目前均 1）才記內部 read 耗時。輪詢與次數規則更新見 RUNBOOK.md「每次內部 read 的獨立 profiling」。
- 每個 summary 及終端表按 size／step／warm 分組，列 success、timeout、failed、median_ms、max_ms；不混算不同步驟的中位數。timeout 不納入成功耗時。size 下的 steps 也保留同樣分組。

`sequence` 允許 original／restored 的 timeout 後繼續；一般 failure、比對失敗、optimized／reapplied 的任何 timeout 都停止推進。整個 sequence 如曾有 timeout，最終仍 exit 1，不能把它寫成全成功。

fatal entry 錯誤仍印固定 LOCAL_*（其他錯誤印 LOCAL_FAILED）。兩支 bench-real／correct-real 在 LOCAL_DEBUG=1 時加印 error.name 與最多 300 字元訊息，不印 stack；清除 eyJ JWT、密碼欄位及 PostgreSQL URI 密碼。已記錄的量測錯誤看 CSV／JSON，不必依賴 entry 拋錯。

## 瀏覽器 suite 的修正

原 suite 的 measured() catch 記錄後直接 throw，會停止該尺寸的剩餘輪次；寫入 fixture 的準備預覽也未量測。現在已知 action alert（包含 hidden 技術資料內的 57014）或 HTTP 錯誤會記錄失敗、返回 false，清理獨立寫入 fixture 並繼續下一輪／尺寸。另列 confirm_preview 的準備耗時；準備失敗時不能假造 confirm 成功。UI／收據／資料斷言失敗記為 ASSERTION，繼續剩餘輪次；其他未預期程式錯誤仍拋錯。保留原有成功路徑全部斷言，所有 fixture 以 finally 清理。

optimized／reapplied 的 suite 最終 afterAll 要求全部量測列成功；所有 label 的 5／15 筆 ASSERTION 都會使 suite 失敗。original／restored 的已知 action timeout／failure 留在 CSV，測試可通過，不代表效能通過。後續 POST 辨識、error_message、診斷輪次及新命令見 [BROWSER_DIAGNOSTIC.md](BROWSER_DIAGNOSTIC.md)。不要單以 Playwright passed 數取代 CSV。一次只跑一個裝置：

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
flock /tmp/trip-e2e.lock env LOCAL_LAYER=p LOCAL_SUITE=p-perf LOCAL_APP_URL=http://127.0.0.1:3200 PERF_LABEL=original LOCAL_PERF_DEVICE=desktop-chromium npx playwright test --config=playwright.local.config.ts
```

此命令需要協調者另開的 p App（3200），不可與 build／mock e2e webServer 同時在此 worktree 跑。逐版改 PERF_LABEL=optimized/restored/reapplied；手機另跑 LOCAL_PERF_DEVICE=mobile-pixel。LOCAL_SUITE 精確名稱為 **p-perf**（五案）。此 worker 未啟動 App 或瀏覽器；離線 helper doubles 不等於真 action 驗證。

其餘 apply／rollback／correct-real 與 regression 命令沿用 RUNBOOK；不要更動 authenticated 八秒限制。所有 real-local 結果由協調者回填，不能引用離線測試為真 PostgreSQL 通過。

## 此次離線驗證

harness 提交：`6ebedcc fix(perf): preserve per-size timeout evidence and read baselines`；瀏覽器 helper／交接在後續同分支本機提交。所有檢查都在指定 worktree，未啟動 Docker／App／真瀏覽器，未讀 .env 或 credentials，未操作 3000、B／C 或 SQL 檔案。

- `npm run test:scripts`：exit 0，190 passed／0 failed／0 skipped。包含完整 actor baseline 四版比對、read／prepare／apply timeout 後四尺寸六輪繼續、profiler 不將 timeout 記耗時、固定 LOCAL_* 與 debug 清除 JWT，以及瀏覽器量測 doubles 三案。
- `npm run typecheck`：exit 0，0 型別錯誤（專案原有 tsconfig.check.json 範圍）。
- `npx eslint scripts/import/bench-real.mjs scripts/import/bench-real.test.mjs scripts/import/browser-perf.test.ts scripts/import/correct-real.mjs scripts/local/perf-results.mjs tests/local/p-perf.spec.ts tests/local/perf-measurement.ts`：exit 0，0 errors／0 warnings。
- 上述 `flock ... LOCAL_SUITE=p-perf ... npx playwright test --config=playwright.local.config.ts --list`：exit 0，Total: 5 tests in 1 file。僅列案，沒有瀏覽器 pass 數。
- `git diff --check`：exit 0。

此 worktree 交付前檢查：read-original.json、read-optimized-baseline.json、read-original.csv、original.csv、original.summary.json、functions-original.json 都不存在，無本次既有產物需移開；協調者仍應以自己執行時的實際檔案為準。真 p seed 的四尺寸耗時／原版是哪個 actor 逾時／SQL apply-rollback-reapply／實際 action 失敗後繼續均未在此 worker 驗證，需協調者依上方命令回填。

## P2：資料檢查後才記成功

service preview／confirm、profile_preview／profile_confirm 及 browser 量測都先保留計時結果，等全部 UI／收據／資料斷言通過才寫成功列。資料檢查與收據重載不算進原量測耗時。斷言失敗時，每個步驟只記一筆 failure（browser 的 click_to_visible 與 server_action_http 各一筆），error_code=ASSERTION、real_pg_ms=null，成功中位數及最大值不含該次；後續六輪樣本照常收集。原始 RPC／內部 read 的成功代表該步呼叫成功，與服務整體資料驗收分列。

協調者仍需在獨立 p 層跑上述 bench-real original／profile-original 命令，以及 LOCAL_SUITE=p-perf（桌機、手機逐次跑，四版 PERF_LABEL 分開）。這次只有 synthetic doubles 的離線驗證，未操作真庫、瀏覽器或 3000。

此次 P2 檢查：

- `npm run test:scripts`：沙箱內 176 passed／18 failed（子行程 EPERM 等限制）；放寬沙箱後同命令 exit 0，194 passed／0 failed／0 skipped。
- `npm run typecheck`：exit 0，0 型別錯誤。
- `npx eslint scripts/import/bench-real.mjs scripts/import/bench-real.test.mjs scripts/import/browser-perf.test.ts scripts/local/perf-results.mjs tests/local/p-perf.spec.ts tests/local/perf-measurement.ts`：exit 0，0 errors／0 warnings。
- `node --experimental-strip-types --test --test-isolation=none --test-name-pattern='bench and profile reject|browser data assertions|browser UI assertion' scripts/import/bench-real.test.mjs scripts/import/browser-perf.test.ts`：暫換修正前兩個實作為 0 passed／3 failed；還原修正後為 3 passed／0 failed，沒有改測試斷言。
- `git diff --check`：exit 0。

## pooled backend 統計延遲修正

本次沿用工作樹既有 `779026c`，未更動 SQL。25 秒輪詢、prepare／首次 apply 的一次快照讀取及重送零次例外、等待時間與預估執行時間，見 RUNBOOK.md profiling 段落。失敗統計列保留實際 observed delta；profile 整體驗收列不再包含輪詢耗時，空耗時不進 median／max。

離線驗證：

- `npm run test:scripts`：沙箱內 183 passed／18 failed／0 skipped，子程序／loopback 受 EPERM 阻擋；允許所需子程序與 loopback 後原命令重跑 exit 0，201 passed／0 failed／0 skipped。
- `npm run typecheck`：exit 0，0 型別錯誤。
- `npx eslint scripts/import/bench-real.mjs scripts/import/bench-real.test.mjs`：exit 0，0 errors／0 warnings。
- `node --experimental-strip-types --test --test-isolation=none --test-name-pattern='profiler waits up to 25s' scripts/import/bench-real.test.mjs`：暫換舊實作時 0 passed／1 failed；還原修正後 1 passed／0 failed，原斷言不變。
- `git diff --check`：exit 0。

未執行 Docker、真庫、瀏覽器或 3000。協調者在已啟用 track_functions=pl 的隔離 p 層，依版本順序重跑（兩版分別使用正確 SQL 狀態，不以不同版本合併統計）：

```bash
node --experimental-strip-types scripts/import/bench-real.mjs --layer p profile-original
node --experimental-strip-types scripts/import/bench-real.mjs --layer p profile-optimized
```

本修正不需新增 LOCAL_SUITE。原版逾時仍應保留為逾時；修正是否能取得實際內部 read 統計，仍待上述真庫命令驗證。
