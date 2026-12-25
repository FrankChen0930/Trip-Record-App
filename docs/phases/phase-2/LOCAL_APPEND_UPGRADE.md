# Local append upgrade — 2026-12-26

本輪停在本機升級基礎設施邊界，**沒有完成任何新增產品功能**。
未提交、推送、啟動 Docker、使用遠端服務或讀取實際憑證／環境檔。

## 已實作

- `npm run local:upgrade -- --layer c`：針對已啟動的本機 layer C。
  預設 app port 3000；既有設定使用其他 port 時傳入 `--port`。
- `local:up` 經由共用 start 流程，在 ready 清單為目前清單嚴格前綴時自動升級。
  start 仍負責原有 preflight、啟動與 binding 檢查；本輪沒有執行它。
- 升級同時核對 ready 清單、資料庫 `app_local.installation.plan` 與目前 manifest。
  不接受檔案替換、重排、移除、空前綴或一般的相同清單。
- 每個追加檔案使用一個交易，同交易寫入 plan 進度與 upgrade receipt。
  advisory transaction lock 與資料庫 plan CAS 阻擋過期執行者。
- 已提交的追加檔案不重跑；失敗檔案整筆回滾。
  receipt 允許恢復最後一個 DB commit 後、ready 發布前的中斷。
  全部成功後以 rename 發布 ready.json。升級不 reset、不 seed、不改 seed marker。
- 套用前驗證所有待執行 SQL 的 digest 與交易控制。既有 SQL 的外層
  BEGIN／COMMIT 移入升級交易，避免 migration 先提交而進度尚未寫入。
- generator 支援 phase4 排在 phase3 後，保留既有順序。
  已重新產生 manifests、provenance 與 B/C policy fingerprints；fingerprints 內容未變。
  比對 HEAD 的 upgrade manifest，既有 files 與 rollback 清單（含 digest）完全相同。

## 驗證

| 命令 | 實際結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx eslint .` | exit 0；0 errors、5 個既有圖片 warnings |
| `npm test` | exit 0；77 個測試檔 passed，0 failed |
| 全部 `tests/db/*.test.mjs`，每檔 `node --test --test-isolation=none`，以 `xargs -P 3` 執行 | exit 0；19 檔、209 passed、0 failed、0 skipped |
| `npm run test:scripts` | exit 1；150 passed、13 failed、0 skipped，共 163 項 |
| 新增 DB＋scripts 定向測試 | 9 passed、0 failed |
| `node scripts/staging/generate-layers.mjs .` | exit 0 |
| `node scripts/local/generate-policies.mjs` | exit 0；B/C 皆完成 |
| `git diff --check` | exit 0 |

scripts 失敗涉及既有 subprocess／CLI／Playwright config 的輸出斷言：
backup preflight-errors、reconcile、recovery；demo mock；dev currency-isolation、
e2e-ports、e2e-servers（2 項）、isolation（2 項）、staging-env-check；
import validate-import；local verify。
本沙箱已獨立重現：`spawnSync(process.execPath, ['-e', 'console.log(123)'])`
回傳 `error.code=EPERM`、`status=0`、stdout 0 bytes。
沒有宣稱這 13 項在其他環境通過，也未為此改寫既有測試或要求放寬權限。

PGlite 覆蓋：保留既有資料與 seed marker、逐檔交易進度、失敗回滾與續跑、
最後提交後恢復 ready、CAS 過期執行者、非前綴拒絕、digest 漂移、SQL
交易逸出拒絕及現有 layer SQL 外層交易相容。

## 未完成／未驗證

1. C08：所有回收桶產品行為、30 天期限、當前資格復原、引用保護、所有讀路徑排除、正式快照交易／CAS 復原。
2. B06：多目的地段落、plan／expense 預設切換、共用 Day 0、未定時間顯示整合。
3. B07：私人預設、旅程覆寫、逐欄分享及隔離。
4. B12：詳細交通 ordered legs／收合合計／未知方式修正與簡單模式整合。
5. B11：住宿空缺／重疊／換宿提醒及選用分房分攤。

上述功能的新 flags、SQL／rollback、UI、mock backend／各功能 mock e2e、
`tests/local/features.spec.ts`、`LOCAL_SUITE=features` 及所要求的權限負面案例均未新增。
沒有新產品 migration；phase4 目前只有說明文件。

真實 Supabase／PostgREST 的追加升級、reload／重新登入持久化及 e2e 未驗證。
e2e 依指示由協調者執行；不得將 PGlite 結果當作真服務驗收。
