# B06 目的地與共用 Day 0 — 本機實作交接（2026-12-26）

只實作 B06；未提交、推送、啟動 Docker、讀取環境檔或使用遠端服務。
既有 local append upgrade 工具與 phase4 排序支援沿用，沒有重做。

## 已交付

- 新增 `supabase/phase4/20261226000200_destinations.sql` 與 matching rollback。
  既有 phase4 SQL 完全未修改。upgrade manifest 的原 files（含 digest）保持完整前綴；
  原 rollback 清單保持完整後綴。新 rollback 排在最前面。
- 私有 schema 保存旅程 Day 0 與最多 50 個有順序的國家／城市段落。
  每段包含日期範圍、語言、支援幣別、IANA 時區與地圖中心。
  日期須在旅程範圍內且依開始日期排序，同日轉換可重疊。
- RPC 重新驗證當前旅程資格、平台狀態、旅程生命週期與預期版本，鎖定旅程後一次儲存，
  無法部分套用；匿名與直接資料表操作拒絕。明確撤銷 public／anon／authenticated
  的函式預設 EXECUTE，再只授予 authenticated 必要入口。未新增角色或修改 auth／Storage。
- 規劃頁與記帳頁提供繁中目的地選擇與編輯；地圖切換中心，搜尋／附近搜尋送當地語言，
  指定語言時不再加台灣 region bias。新候選估價和新增支出預設使用選定段落幣別。
  候選估價保存原幣別，切換段落不重新標示舊估價；方案比較逐項列原幣，不混幣相加。
- Day 0 由旅程資料共用，規劃、每日行程、相簿、日誌、固定訂單日期與今天卡片使用同一規則。
  啟用時忽略裝置既有 Day 0 偏好；不自動選用某一裝置偏好，不改寫既有日期／日序。
  規劃與日誌的日期標籤也避免 UTC 解析造成裝置日期偏移。
- 未定時間以 NULL 保存、在看板獨立顯示「時間未定」；編輯未定項目不補 08:00。
- `NEXT_PUBLIC_FEATURE_DESTINATIONS` 預設 off；local layer C 與 phase1-management mock
  snapshot 啟用，搭配既有 membership／multi-currency flags。
- 新增 B06 PGlite 測試、mock backend、mock e2e、共用 UI flow、
  `tests/local/feature-b06.spec.ts`；aggregate features suite 同時包含既有 C08 與 B06。
  專用 `LOCAL_SUITE=feature-b06` 可列出一項真實堆疊測試，包含 reload、重新登入及另一位同行者。

## 實際驗證

| 命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx eslint .` | exit 0；0 errors、5 個既有圖片 warnings |
| `npm test` | exit 0；77 測試檔 passed，0 failed |
| 全部 `tests/db/*.test.mjs`，每檔 `node --test --test-isolation=none`，`xargs -P 3` | exit 0；22 檔、224 passed、0 failed、0 skipped |
| B06 PGlite 定向重跑 | exit 0；5 passed、0 failed |
| `npm run test:scripts` | exit 1；150 passed、13 failed、0 skipped，共 163 項 |
| manifests／policy fingerprints 重新產生 | exit 0；原檔順序及 digest 前綴驗證通過 |
| local B06／aggregate features、mock B06 `--list` | exit 0；分別列出 1／2／1 項 |
| `git diff --check` | exit 0 |

B06 DB 案例涵蓋 outsider、另一朋友圈、匿名、單次同行者的正常協作與跨旅程拒絕、
撤權、停權、封存、stale version、日期／排序／語言／時區／座標／幣別／NULL／列數驗證、
失敗交易完整回滾、原幣估價、未定時間、migration 重跑，以及 rollback 保留資料與撤銷入口。

scripts 失敗如下；本沙箱輸出包含 `spawnSync ... EPERM`、`listen EPERM` 與子程序
stdout 空白造成的斷言失敗。未把這些測試改成略過，也未宣稱在其他環境通過。

- shell wrapper non-TTY reports missing archive before any secret prompt
- private report refuses overwrite, open permissions and escapes; console CLI errors are JSON
- schema inspection recognizes public CREATE without emitting SQL or object identifiers
- headed demo refuses missing WSLg display before starting any server
- Playwright worker config reevaluation preserves both server ports
- actual Playwright config keeps worker project URL equal to controller server URL
- controller and reloaded worker configs preserve every project/server URL and test boundary
- bounded import plus desktop run starts exactly two isolated servers
- snapshot excludes every env file and Next loads none in development/production/test
- wrapper child has only allowlisted parent values and synthetic loopback settings
- CLI uses only the supplied file, prints only names/status, and ignores inherited credentials
- CLI exit codes: valid 0, validation failure 1 with pointer and no secret echo, usage/read 2
- all local browser suites list offline without starting an app or loading service status

## 協調者驗收與 rollback

未執行 mock 或 real-stack e2e，未驗證真實 Supabase／PostgREST、跨裝置瀏覽器或外部地圖服務。
PGlite 和 `--list` 不代表瀏覽器驗收通過。coordinator 可使用：

```sh
TRIP_E2E_PROJECTS=phase1-management npm run test:e2e -- tests/e2e/feature-b06.spec.ts --project=phase1-management
LOCAL_LAYER=c LOCAL_SUITE=feature-b06 LOCAL_APP_URL=http://127.0.0.1:3000 npm run test:e2e:local
```

既有 layer C stack 應先用現有 `npm run local:upgrade -- --layer c` 追加這一檔，再重啟 app
以載入 flag；本輪沒有啟動或升級任何 stack。需要回退時由協調者套用 matching rollback，
並關閉 destinations flag。rollback 撤銷三支 RPC 並關閉資料層開關，保留段落、Day 0 和估價原幣資料；
沒有清除或重設既有資料。五種支援幣別沿用既有金額領域：TWD、KRW、JPY、USD、EUR。
