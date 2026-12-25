# B12 詳細交通 — 本機實作（2026-12-26）

本次僅實作 B12；未提交、推送、操作服務或讀取 credentials／`.env*`。

- 追加 `supabase/phase4/20261226000400_detailed_transport.sql` 與 matching rollback。
  既有 phase4 檔案未修改；generator 沿用既有 phase4 排序，只追加 rollback 項目。
  重新產生 manifests／provenance／B、C policies。既有 forward entries（含 digest）
  逐項相同，rollback 原清單為新清單完整後綴；policy fingerprints 無內容變更。
- `transport_segments` 保存有序 JSON 路段、詳細開關及簡單模式選填分鐘。
  `app_save_transport` 一次交易保存整條路線；鎖旅程與既有紀錄、檢查當前資格、
  operations fence、writable lifecycle、版本及路段白名單。RPC 明確 revoke
  PUBLIC／anon／authenticated，再只授權 authenticated。新欄位只能透過 RPC 寫入。
- 簡單模式只需選方式；日期時間、費用及班次可略過。詳細模式支援步行、列車、
  等候與轉乘等路段、增刪與點按排序、起訖站、營運商、路線、班次、月台、出口、
  時間來源及查證日期。收合與展開共用同一陣列合計，未知分鐘使總時間保持未定。
  私人座位、個人票價與票券連結沿用既有私人資料流程。
- `NEXT_PUBLIC_FEATURE_DETAILED_TRANSPORT` 預設 off；local layer C 與
  phase1-management mock server 啟用。沿用現有 local strict-prefix append upgrade，
  未重寫 upgrade 工具、未 reset／reseed。
- 日檢視／規劃／試算表匯入不再回退機車；新旅程不再有隱含機車預設。
  未選方式顯示「交通未定」。既有已儲存的明確方式保留；歷史資料若已被舊版寫成
  「機車」，因缺少選擇來源，無法安全判斷是否本人選過，未推測批次改寫。
  旅程預設及現有行程的批次交通選項可改成「交通未定」。
- rollback 停用新 RPC，保留路線資料、驗證約束與避免隱含機車的修正；搭配關閉 flag。
  重套 migration 恢復 RPC，不丟棄資料。

## 驗證

| 命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx eslint .` | exit 0，0 errors／5 個既有圖片 warnings |
| `npm test` | exit 0，79 個測試檔 passed，0 failed |
| 每檔 `node --test --test-isolation=none tests/db/*.test.mjs`，`xargs -P 3` | exit 0，24 檔、233 passed／0 failed／0 skipped |
| `npm run test:scripts` | exit 1，150 passed／13 failed／0 skipped，共 163 項 |
| B12 model／API 與 journal 定向測試 | 11 passed／0 failed |
| 真實 local suite `feature-b12`，`--list` | exit 0，1 test／1 file |
| 真實 local suite `features`，`--list` | exit 0，4 tests／4 files |
| manifest prefix／rollback suffix 比對 | 完全相同，只追加 B12 |
| `git diff --check` | exit 0 |

scripts 13 個失敗與既有 subprocess／CLI 輸出相關：backup preflight-errors、
reconcile、recovery；demo mock；dev currency-isolation、e2e-ports、
e2e-servers（2 項）、isolation（2 項）、staging-env-check；import validate-import；
local verify。獨立重現 `spawnSync(process.execPath, ['-e', 'console.log(123)'])`
回傳 `error.code=EPERM`、`status=0`、stdout 0 bytes。未放寬權限或改寫這些斷言。
另修正 manifest 追加數量及 features suite 的清單預期，並補上既有 journal 測試
對 B07 flag-off 元件的 stub，使完整 unit suite 可執行。

PGlite 覆蓋路段順序、簡單模式、未知方式、原子版本衝突、非法資料、outsider、
其他圈、one-off 正向與跨旅程拒絕、撤銷／停權、anon、封存、重套與 rollback。

## 協調者驗收

- mock：`tests/e2e/feature-b12.spec.ts`（phase1-management project）。
- 真實 stack：`tests/local/feature-b12.spec.ts`，`LOCAL_SUITE=feature-b12`、layer C；
  亦已納入 `LOCAL_SUITE=features`。共用 UI flow 驗證未選方式的韓文站名、簡單選擇、
  步行／兩段列車／轉乘／等候、點按排序、收合合計、reload、fresh login 持久化，
  真實測試另以同行成員登入讀取。
- 本次未執行瀏覽器 e2e、真實 Supabase 追加升級或真實持久化驗收，依指示交協調者。
  PGlite 與 `--list` 不代表上述流程已在真實 stack 通過。
