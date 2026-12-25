# 備份／演練 CLI 與文件一致性稽核（2026-12-25）

> 本文件保留 BK1 原 worktree 的稽核證據；本 checkout 的 WTB4 整合、RC8 手動衝突解決及最新檢查結果見 [Staging 整合報告](../ops/STAGING_IMPLEMENTATION_REPORT.md)。

範圍：`scripts/backup/`、`scripts/drill/` 與 docs 中的 CLI 範例。僅合成資料、離線驗證；不讀真實 dotenv／憑證，不連正式服務、不執行 Docker 演練。保留未提交變更。

依據：正式規格 [§7.2.1、§7.2.6–7](../spec/Trip_Record_Phase_1_2_Spec.md#72-舊版遷移順序) 要求合成資料、核對媒體索引、隔離還原及保留差異，不直接清除無引用物件；A12 與 §11.1 要求區分本機契約驗證及正式驗收。本次修正不宣稱 production schema 已逐欄驗證，hotfix SQL 仍為先套用的安全基線，Data API 保持停用。

## 報告名稱與錯誤契約

報告 basename 為 `^reconcile-[a-z0-9]+(?:-[a-z0-9]+)*\.json$`，含副檔名總長最多 64 字元。禁止大小寫混用、斜線、反斜線、連續或尾端連字號及副檔名以外的點。標準名稱：R2 照片 `reconcile-photos.json`；Storage 封面 `reconcile-covers.json`。相容接受 `reconcile-r2.json`、`reconcile-storage.json`。既有報告不覆寫。

Reconcile 失敗維持 aggregate JSON，增加固定 `code` 和安全 `hint`；不含 exception message、私有路徑、key、row、憑證或 SDK metadata。Node 與 shell 都保留 `state`、`exit_code`。其他 backup CLI 保留原本的文字錯誤格式；共用 `errorResult()` 同時提供 code/hint，供 reconcile 使用。

| 穩定 code | exit code（沿用既有分類） | 安全提示的含義 |
|---|---:|---|
| INVALID_REPORT_NAME | 28 | 改用標準 basename，總長 ≤64 |
| REPORT_EXISTS | 28 | 換新名稱，保留原報告 |
| TARGET_PERMISSION | 22；路徑越界為 28 | 檢查 owner、symlink、存取權；目錄 700／檔案 600 |
| TARGET_NOT_PRIVATE | 23 | 檢查目錄 700／檔案 600 |
| ARCHIVE_DIR_MISSING | 20 | 指定既有私人備份集合 |
| MANIFEST_MISSING | checksum manifest 為 21；reconcile inventory input 為 28 | 確認既有 inventory／checksum manifest |
| DUMP_MISSING | 21 | 確認集合內既有 public.dump.gpg |
| CHECKSUM_MISMATCH | 24 | 檢查本機輸入完整性 |
| DECRYPT_FAILED | 25 | 檢查密語與加密輸入完整性 |
| INSUFFICIENT_SPACE | 26 | 檢查兩側 reserve 與 byte budget |
| TTY_REQUIRED | 27 | 在互動 terminal 執行 |
| INVALID_ARGUMENT / CONFIG_INVALID | 28 | 檢查必填旗標、值及設定 |
| UNEXPECTED_ERROR | 70 | 私人錯誤細節不輸出 |

以上 numeric exits 不重新編號；原本同為 28 的情況以 code 區分。一般 ENOENT／格式錯誤維持 CONFIG_INVALID；manifest 與 dump 的已知位置提供更精確分類。權限與容量檢查未刪除，既有目錄權限不自動放寬。

## 逐組稽核結果

| 腳本／群組 | 結果與修正 |
|---|---|
| reconcile.mjs / reconcile.sh | 修正只接受字母的 basename；Node／shell 增加安全 code/hint。保留 root 子目錄限制、每層 symlink／owner／700、報告 600、禁止覆寫、checksum、工具及容量檢查。新增名稱邊界、權限、symlink、錯誤碼及不洩漏資料測試。 |
| hotfix deployment / runbook | 除名稱外，舊例仍傳 --config、缺 DB snapshot time。改 --backup-root、明確 primary DB 時間，舊 normalized inventory 須由 owner 補已記錄時間。換 dump 必須同步改時間。 |
| OWNER_ACTIONS P1 / MEDIA runbook | 照片名統一 photos；封面名統一 covers 並加入完整 fenced 指令。註明 owner 已將 reconcile 目錄設 700，各層仍須驗證。install 指令明列 media／reconcile 中間層，避免 install -d 只對末層設 700、缺失的中間層變成 755。 |
| r2-readonly-inventory.mjs | samples 0–50、credentials/out 成對參數；預設不變。文件 inventory 目錄補上 mkdtemp 實際產生的 random suffix。 |
| r2-credentials.mjs / r2-client.mjs | R2 bucket 原有 3–63 小寫英數與連字號格式抽為共用函式，reconcile CLI 使用相同規則；端點與憑證解析檢查保留。 |
| r2-inventory.mjs / r2-download.mjs | List/Get 行為與檔名不變；共用純參數驗證：config、明確 target、manifest 或 relist、budget、concurrency 1–8。文件參數相符。 |
| storage-backup.mjs | 固定 trip-covers、storage-inventory.json／storage-objects，inventory 與 download 模式保留；download budget／concurrency 由共用解析先驗證。 |
| capacity-plan.mjs / preflight.mjs | 必填 manifest／estimated bytes、budget 與數值範圍納入共用純驗證；雙磁碟 50 GiB 檢查保留。 |
| media-archive.sh / media-flow.mjs / media-archive.mjs | 抽出實際 command parser；encrypt input/manifest/target/budget、restore config/target、verify remove-staging/input、chunk 10 KiB–2 GiB。維持新空 archive／restore target、同批 sibling staging 與 ciphertext/receipt 校驗。文件範例相符。 |
| cleanup-plan.mjs / offsite-list.mjs | planner 必須 dry-run，days ≥0；offsite 必須 output。保留 private parent、root containment 與不覆寫。清單與 planner 仍無網路操作。 |
| db-public-backup.sh / restore-drill.sh | 以前置純函式驗證原本 shell 契約：config 排第一、backup/verify/gpg-selftest、budget、dump-dir、port 49152–65535、keep／preserve-owner-acl。保留缺 server binary 時的原有安裝提示順序。 |
| manifest.mjs / verify.mjs / config-cli.mjs | CLI schema 共用；verify 的 objects-root／成對 row count flags、config bridge 的私人 fd 檢查保留。沒有對應文件參數差異。 |
| db-dump.mjs / encrypt.mjs / decrypt.mjs / restore-drill.mjs | retired CLI 僅離線 dry-run 或拒絕執行，文件使用現行 shell 入口；restore-drill.mjs 的 USTAR helper 與本機目標 guard 不變。 |
| lib.sh / common.mjs / private-dir-cli.mjs | 共用權限、容量、路徑及工具函式。private-dir-cli 是內部 helper，沒有公開文件 CLI 範例；700/600 與 umask 回歸保留。 |
| archive-preflight.mjs / backup-files.mjs / objects.mjs / manifest helpers / dump-inspect.mjs / drill-report.mjs | 內部檔案、COPY、校驗與報告 helper；無文件旗標差異。dump 缺檔增加 DUMP_MISSING code，仍為原 exit 21。 |
| drill.sh / runner.mjs / concurrency-invite.sh | 共用實際子命令驗證，拒絕 status/preflight 等命令的多餘參數及 unknown flags；real 必須指向 public.dump.gpg；usage 補既有 --schema-catalog。驗證在 sudo／Docker 前執行。 |
| compare-schema.mjs / readiness.mjs / report.mjs / stream.mjs / prerequisites.sql / verify.sql | compare-schema 的單一 file 或 stdin 參數文件相符；其餘為內部 readiness、去敏、串流、SQL helper，無公開旗標差異。 |

`docs-cli.test.ts` 掃描 docs 中 fenced bash/sh/shell 的 backup/drill 呼叫，解析引號與續行、以固定合成值替代私有變數，不 eval、不執行命令。未知變數／入口直接失敗，旗標與值交給正式入口共用的 parser／validator。另以 mutation 案例驗證錯誤名稱、kind、bucket、必填旗標、未知旗標、數值範圍及 shell 參數順序確實被拒絕。檔案權限、symlink、容量與輸出檔名另由既有合成 filesystem 測試及新增 reconcile 測試覆蓋；文件契約通過不代表 owner 的私人檔案已通過 preflight。

## 驗證紀錄

執行環境：workspace-write 沙箱、既有 node_modules symlink；無 build、e2e、production 操作、套件安裝或 git commit/push/merge。

| 命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| 下列完整 ESLint 命令 | exit 0，無診斷 |
| `npm test` | exit 0，57/57（runner 回報），0 skipped |
| `npm run test:scripts` | exit 1；108/117 passed、9 failed、0 skipped。新增 5 個測試全通過；既有子程序／listen 測試受沙箱 EPERM／空輸出限制 |
| `node --experimental-strip-types --test --test-isolation=none scripts/backup/docs-cli.test.ts` | exit 0，4/4，0 skipped；檢查 41 條實際 fenced CLI 範例 |
| `bash -n scripts/backup/db-public-backup.sh scripts/backup/media-archive.sh scripts/backup/reconcile.sh scripts/backup/restore-drill.sh scripts/drill/concurrency-invite.sh scripts/drill/drill.sh` | exit 0 |
| `git diff --check` | exit 0 |

```sh
npx --no-install eslint scripts/backup/{capacity-plan,cleanup-plan,cli-options,common,config-cli,dump-inspect,manifest,media-archive,media-flow,offsite-list,operator-options,preflight,r2-credentials,r2-download,r2-inventory,reconcile,storage-backup,verify}.mjs scripts/backup/{docs-cli,reconcile}.test.ts scripts/drill/runner.mjs
```

初次 lint 命令誤將 `.test.ts` 展開為 `.test.mjs`，exit 2；修正檔案清單後完整 lint 通過。後續變更的 operator/reconcile/doc test 亦分別 lint，皆 exit 0。

Reconcile shell 缺值煙霧測試回 exit 28、`INVALID_ARGUMENT`；Node 的不合法報告名煙霧測試回 exit 28、`INVALID_REPORT_NAME`；輸出均為 code/hint 彙總 JSON、不含輸入私有路徑。

沙箱限制證據：合成 `spawnSync(node --version)` 回 `error.code=EPERM`；scripts/dev 的 loopback 測試明確回 `listen EPERM 127.0.0.1`。未為取得綠燈弱化、跳過或刪除測試，也未提升權限重跑。

scripts suite 的 9 個失敗位置：

- `scripts/backup/preflight-errors.test.ts:86`：shell 子程序 stderr 空字串。
- `scripts/backup/reconcile.test.ts:75`：CLI 子程序 stderr 空字串，無法解析 JSON。
- `scripts/backup/recovery.test.ts:164`：schema-mode 子程序 stdout 空字串。
- `scripts/dev/currency-isolation.test.ts:26`、`scripts/dev/e2e-ports.test.ts:28`、`scripts/dev/e2e-servers.test.ts:36`：loopback listen EPERM。
- `scripts/dev/isolation.test.ts:27`、`:58`：子程序 stdout 空字串。
- `scripts/import/validate-import.test.ts:111`：子程序 stderr 空字串。

待辦：coordinator 在允許子程序及 loopback listen 的離線測試環境重跑 scripts suite；owner 依 P1 的既有私人輸入執行 dry-run／reconcile。真實 inventory／dump 完整性、未驗證 production 欄位、正式還原／播放驗收仍不由本輪合成測試代替。

## 變更檔案（31）

- `docs/hotfix/HOTFIX_1_0_DEPLOYMENT.md`
- `docs/hotfix/HOTFIX_1_0_RUNBOOK.md`
- `docs/ops/MEDIA_BACKUP_RUNBOOK.md`
- `docs/reports/BACKUP_CLI_AUDIT_20261225.md`
- `docs/reports/OWNER_ACTIONS_20261225.md`
- `scripts/backup/capacity-plan.mjs`
- `scripts/backup/cleanup-plan.mjs`
- `scripts/backup/cli-options.mjs`
- `scripts/backup/common.mjs`
- `scripts/backup/config-cli.mjs`
- `scripts/backup/db-public-backup.sh`
- `scripts/backup/docs-cli.test.ts`
- `scripts/backup/dump-inspect.mjs`
- `scripts/backup/manifest.mjs`
- `scripts/backup/media-archive.mjs`
- `scripts/backup/media-flow.mjs`
- `scripts/backup/offsite-list.mjs`
- `scripts/backup/operator-options.mjs`
- `scripts/backup/preflight.mjs`
- `scripts/backup/r2-credentials.mjs`
- `scripts/backup/r2-download.mjs`
- `scripts/backup/r2-inventory.mjs`
- `scripts/backup/reconcile.mjs`
- `scripts/backup/reconcile.sh`
- `scripts/backup/reconcile.test.ts`
- `scripts/backup/restore-drill.sh`
- `scripts/backup/storage-backup.mjs`
- `scripts/backup/verify.mjs`
- `scripts/drill/concurrency-invite.sh`
- `scripts/drill/drill.sh`
- `scripts/drill/runner.mjs`
