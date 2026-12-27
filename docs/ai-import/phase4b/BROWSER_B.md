# Phase 4B：B 版瀏覽器診斷

本工具對應 spec C.4，只跑 disposable p、3200、development-diagnostic、desktop-chromium。每回合有六次 attempt：run=0 首次，run=1–5 暖機；首次不代表冷啟動。正式建置、外部工具及日常 C 都未驗證。MCP 繼續拒絕 `MCP_GRANT_REQUIRED`，工具寫入仍未開放。

| 回合 | 起始候選 | 測量前處理 | 測量時候選 | 旅程配置 |
| --- | ---: | --- | ---: | --- |
| `p4b-50-clean` | 50 | 無匯入歷史 | 50 | 純預覽共用一份不變旅程，每次確認另建等價旅程 |
| `p4b-200-clean` | 200 | 同上 | 200 | 同上 |
| `p4b-50-after` | 50 | 同旅程連續成功確認 5 批，每批新增 3 筆 | 65 | 預覽旅程先做一次前處理；每次確認旅程各自做相同前處理 |
| `p4b-200-after` | 200 | 同上 | 215 | 同上 |
| `p4b-flow` | 50 | 無匯入歷史 | 50 | 六次各建一份新旅程；每次只在該旅程預覽一次、勾三筆、確認、收據、重送、重載歷史 |

前處理透過現有 ImportService、authenticated PostgREST、prepare 與 apply 執行；每批使用不同的合成候選名稱、新 requestId，保留前面批次及收據，不直接插入匯入結果。五批必須各新增三筆、產生一批與三筆 changes，原候選及投票、筆記、方案、行程不變；失敗就記錄並停止該 attempt 的測量。這是服務前處理，不是五次瀏覽器操作。前處理在計時之外；預覽與確認會重新授權及檢查版本，authenticated 單次 SQL 仍為 8 秒。

一般回合的 `preview` 是純預覽；`confirm_preview` 是另一個寫入旅程的預覽，不把兩個時間合成一次使用者流程。`p4b-flow` 的 `preview` 是同旅程的唯一預覽，`confirm_preview_applicable=false`，該階段保留 `not_reached`，不能算失敗或零耗時。其餘回合仍要求四個階段全成功。預覽均檢查 11 筆、零預選；確認勾三筆、只增三筆；首次、重送、重載歷史三張收據完整相等，重送與重載的完整 DB 快照相等。多張歷史收據依本次 batchId 選取。

B 版指紋固定為 `7abf1fb0324e2c5c0ea49f4d31851ad8`。driver 在回合前及 finally 核對，瀏覽器在回合及各 attempt 前後也核對。既有 reviewed 回合仍要求 A=`e47f7a2468fab08224dcfaf302bad3af`，不能用環境變數選版或放行未知指紋。兩版 SQL artifact 的 SHA 檢查仍保留。前處理服務放在獨立 Node 子程序，避開既有 Node 24／Playwright CommonJS loader 的模組互轉問題；暫時 JWT 只經 stdin 傳給本機子程序，不放在 argv、環境變數、證據或主控台。新回合只接受明確名稱，必須明填 `--out`；獨立 direct benchmark 拒絕這五個瀏覽器回合，避免跳過 driver 的 guard。

每回合的 `round.json` 記 `variant=B`、SHA、前後 prosrc md5；`sql-after.json` 與 `completion.json` 保存結束檢查，包括失敗／部分執行。attempt CSV/JSON 和 summary CSV 都帶 variant。attempt 的 `preview_trip`、`confirm_trip` 指明是否共用旅程；`preview_volume`、`confirm_volume`、`after_confirm_volume` 是 JSON 計數，包含 candidates、votes、memos、plans、itinerary、batches、changes、previews。size 是起始候選數，after 必須另看實際 65／215。前處理逐批 before／after 存在 evidence.jsonl；`read_prior_imports_completed`／`write_prior_imports_completed` 記完成批數。未到達欄位留空，不推算成已量測。資源採樣、HTTP、點擊至畫面與巢狀 RPC 時間不可相加。

## Coordinator 依序執行

沿用目前已存在的 p 及 A，不重建或 seed。**必須重啟本 worktree 的 3200 並換新 out 目錄**：舊 launcher 在 `receipt-50` 啟動時載入舊回合模組，且 marker 的 SHA／output 不符新提交。保留舊目錄。先在舊 App 原終端正常 Ctrl-C；只停止該 3200 App。以下命令由 coordinator 執行，實作者未執行任何真庫／Docker／瀏覽器操作。

測試終端先核對工作樹、原空間及 p preflight、A 的完整還原狀態。新目錄若存在就停止，換一個新路徑並同步修改後面兩個終端。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
git status --short
git log -1 --format='%H %s'
export P4B_BROWSER_OUT=/home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/browser-b-step4
test ! -e "$P4B_BROWSER_OUT" || exit 1
node --input-type=module -e 'import { preflight } from "./scripts/local/local-preflight.mjs"; if (!await preflight("p", 3200, console.log, { resume: true })) process.exitCode = 1;' || exit 1
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify || exit 1
mkdir -m 700 "$P4B_BROWSER_OUT" || exit 1
```

App 終端啟動，等待實際 Ready；不要固定 sleep 猜測。此後直到全部回合完成，不再 commit 或修改工作樹。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node scripts/local/perf-dev-log.mjs --out /home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/browser-b-step4
```

回測試終端，在同一個 subshell 套 B、執行五個回合、回復 A 並 verify。EXIT trap 在測量失敗或一般中斷時也會執行 rollback／verify；若 rollback 失敗，保留錯誤並停止其他操作，不能硬改指紋。driver 自己取得 `flock /tmp/trip-e2e.lock`，不要再外包同一把鎖。各回合完整證據留在各自目錄，不合併進舊 A 統計。下列 loop 保留各回合 exit，任何失敗使總結果失敗；其後回合仍須通過 B guard 才能開始。

```bash
(
  set -e
  export LOCAL_LAYER=p
  export LOCAL_APP_URL=http://127.0.0.1:3200
  export PERF_MODE=development-diagnostic
  export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
  export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
  node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p apply
  restore_reviewed() {
    round_rc=$?
    trap - EXIT
    set +e
    node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p rollback
    rollback_rc=$?
    node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify
    verify_rc=$?
    if [ "$rollback_rc" -ne 0 ] || [ "$verify_rc" -ne 0 ]; then exit 1; fi
    exit "$round_rc"
  }
  trap restore_reviewed EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  status=0
  for round in p4b-50-clean p4b-200-clean p4b-50-after p4b-200-after p4b-flow; do
    if node --experimental-strip-types scripts/import/p4a2-run.mjs --mode dev-diagnostic --round "$round" --out "$P4B_BROWSER_OUT"; then
      printf '%s exit=0\n' "$round" >> "$P4B_BROWSER_OUT/round-exits.txt"
    else
      rc=$?
      printf '%s exit=%s\n' "$round" "$rc" >> "$P4B_BROWSER_OUT/round-exits.txt"
      status=1
    fi
  done
  exit "$status"
)
```

正常結束必須看到 `PASS PHASE4B_EXACT_ROLLBACK`、`PASS PHASE4B_REVIEWED_EXACT`，並保留所有失敗。若終端或主機被強制中止，重新進本 worktree 手動執行上述 rollback → verify；不要先開始別的測量。最後在 App 終端 Ctrl-C 停止本次 3200。

檢閱每回合六列的資料量、所有階段的 success／timeout／failure／not_reached、write_diff=3、replay_diff=0、receipt／database／history outcome，以及三份完整收據與快照證據。B browser 結果由 coordinator 回填；直接 PG17 A/B 改善與 A 版 50-resend 的既有成功不能代替此次結果。

## 離線檢查與尚未驗證

工具與測試提交：`dbf6d9bbc4b3f8f92ad4c8e452e1c73028954a50`。本 worktree、上層及 HEAD 未提供 AGENTS.md；已依任務規則與完整 spec 執行，未讀取 owner 的 live checkout。

| 實際命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0，無診斷 |
| `npx tsc --noEmit -p scripts/import/p4a2-typecheck.json` | exit 0，涵蓋瀏覽器 harness |
| `npx eslint`（本次八個變更程式檔，見下方） | exit 0，0 errors／0 warnings |
| `npm test` | exit 0；93 pass／0 fail／0 skipped／0 cancelled，Node reporter 的檔案層級結果 |
| `npm run test:scripts` | 最終 exit 0；262 pass／0 fail／0 skipped／0 cancelled，含本次新增六案 |
| `node --test --test-isolation=none tests/db/import-read-ab.test.mjs` | exit 0；PGlite 5 pass／0 fail／0 skipped／0 cancelled |
| Playwright `--config=playwright.p4a2.config.ts --list`，五個 B id 各一次 | 各 exit 0；各 `Total: 1 test in 1 file`，只列案 |
| `git diff --check`、`git diff --cached --check` | exit 0 |
| Coordinator 三段 bash 區塊逐段 `bash -n` | 全部 exit 0；未執行命令 |

ESLint 的實際檔案參數：`scripts/import/p4a2-plan.mjs scripts/import/p4a2-run.mjs scripts/import/p4a2-diagnostic.mjs scripts/import/bench-real-p4a2.mjs scripts/import/p4b-browser-fixture.mjs scripts/import/p4b-condition-service.mjs scripts/import/p4b-browser.test.mjs tests/local/p-perf-production.ts`。

scripts 測試在早期沙箱執行曾為 238 pass／21 fail，錯誤為子程序或 loopback listener 的 EPERM 及衍生斷言；取得自動核准後使用相同完整命令重跑，最終版本為上述 262/262。既有 MODULE_TYPELESS_PACKAGE_JSON 警告仍在，沒有修改 packages 或 module type。

未執行 Docker、Supabase CLI、App、瀏覽器、build 或真庫；未讀 `.env*`／credentials，未碰 3000 或 B/C。B 版五個回合的實際瀏覽器耗時、逾時、寫入、完整收據、重送與重載歷史，以及前處理子程序的真 p 路徑仍待 coordinator 驗證。正式建置、外部 MCP、實體手機及 C 升級仍未驗證。此次沒有修改 reviewed SQL、phase4b SQL、RLS、權限、角色、grants、packages、env 或 Playwright config。
