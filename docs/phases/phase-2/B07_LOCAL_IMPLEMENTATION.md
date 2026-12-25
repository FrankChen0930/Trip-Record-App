# B07 本機實作交付 — 2026-12-26

本輪只新增 B07，未提交／推送、未讀取實際環境檔或憑證、未啟動 Docker、未使用遠端服務。

## 行為與資料界線

- 規劃頁的「旅遊偏好設定」預設收合；沿用 UI primitives、CSS tokens、繁中標籤及手機排版。
- 節奏、出發／返回時段、每日景點數、步行接受度、交通、排隊、飲食、購物、每日預算、分組、自由活動、雨天備案全部可略過。這些是供本人描述意向的文字，每欄最多 500 字；預算提示填寫幣別，不用於帳務計算。
- 個人預設只對本人提供。旅程覆寫只寫本人在該趟的資料；空白欄位沿用個人預設。介面顯示本人有效值，但不將其傳給團體查詢。
- 分享須逐欄勾選並儲存；分享內容是當下有效值的快照。之後修改私人預設不會自動變更任何既有分享；重新儲存本次分享才更新快照。可撤銷全部分享。
- 封存／完成的旅程不能修改覆寫或增加分享，仍可移除既有分享。個人預設獨立於旅程生命週期。
- 只有當前有效主辦／同行者可讀取旅程分享，群組旁觀者、外圈與撤權者不可讀。分享來源也必須仍是有效同行者；停權／撤權來源立即從新查詢排除。單次同行者只讀受邀旅程的分享和自己的私人資料。
- 私人資料在不授權 API 角色的 `app_preferences` schema；tables 啟用 RLS，不對外給直接讀寫權。RPC 固定 `search_path=''`、驗證當前資格，明確撤銷 PUBLIC／anon／authenticated 的預設 EXECUTE 後，只授權 authenticated 使用公開 RPC。未增加角色、auth schema grants 或 Storage ALTER。
- 個人及每人每趟分開保存版本。寫入鎖定成員／旅程並做版本 CAS；旅程寫入也比對表單讀取時的個人預設版本，避免並行私人更新被意外分享。不接受外部指定資料擁有者。稽核不記偏好值或分享欄位。

## 交付

- 新增 `supabase/phase4/20261226000300_preferences.sql` 與 rollback；既有 applied SQL 未修改。Rollback 關閉及撤銷 RPC 存取，保留資料，可安全重套。
- 公開 RPC：`app_preferences_read(uuid)`、`app_preferences_shared(uuid)`、`app_preferences_write(uuid,integer,jsonb,text[],integer)`。寫入的 trip 為 NULL 時，只更新本人的個人預設。
- `features/preferences/` 包含型別、API、session-bound mutation hook 與介面。查詢沿用聚焦刷新及 20 秒輪詢，session 邊界沿用既有清理機制。
- `NEXT_PUBLIC_FEATURE_PREFERENCES` 預設 off；local layer C 與 phase1 mock e2e server 啟用。未重做升級工具；沿用既有 strict-prefix append upgrade。
- Generator 只追加新 rollback entry；forward phase4 discovery 已存在。重新產生 manifests、provenance、B/C policy fingerprints；fingerprints 無內容變更。以 HEAD 比對，所有既有 forward／rollback entry 的順序、path、digest、transaction 欄位完全相同。
- PGlite：`tests/db/feature-b07.test.mjs`。
- Mock e2e：`tests/e2e/feature-b07.spec.ts`；新增 mock RPC 支援。私人 mock tables 也拒絕直接讀取。
- 真實堆疊：`tests/local/feature-b07.spec.ts`，使用 `LOCAL_SUITE=feature-b07`（layer C）。與 mock 共用 UI 流程，包含 reload、重新登入、第二位同行者隔離、撤銷後再登入確認。已加入 `features` 聚合套件。

## 實際驗證

| 命令／檢查 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx eslint .` | exit 0；0 errors、5 個既有圖片 warnings |
| `npm test` | exit 1；77 檔，76 passed、1 failed、0 skipped |
| 全部 `tests/db/*.test.mjs`，逐檔 `node --test --test-isolation=none`，`xargs -P 3` | exit 0；23 檔，229 passed、0 failed、0 skipped |
| B07（包含於上列 DB 套件） | 5 passed、0 failed、0 skipped |
| `npm run test:scripts` | exit 1；163 項，150 passed、13 failed、0 skipped |
| generator／B/C policy fingerprints | exit 0 |
| Playwright `--list`，mock B07／local `feature-b07`／local `features` | exit 0；分別列出 1／1／3 項，沒有啟動 app 或服務 |
| `git diff --check` | exit 0 |

`npm test` 失敗在未修改的 `features/journal/r11.test.ts`：`listen EPERM 127.0.0.1`，沙箱不能監聽本機埠。
Scripts 的 13 項失敗與既有追加升級報告相同，涉及 subprocess 輸出為空或 loopback listen EPERM：backup preflight-errors／reconcile／recovery、demo mock、dev currency-isolation／e2e-ports／e2e-servers（2）／isolation（2）／staging-env-check、import validate-import、local verify。未跳過測試或改寫斷言來掩蓋限制。

PGlite 負面案例包含外人、其他圈、群組旁觀者、單次同行者的他人私人資料／其他旅程、已撤權／停權者、匿名、封存／完成限制、舊版本、非法欄位／值與缺少有效值的分享。另驗證個人預設不被覆寫改動、繼承值分享快照、撤銷、來源撤權、RPC ACL、migration replay 及 rollback/reapply 保留資料。

依指示未執行 mock 或真實堆疊 e2e，交由協調者執行；真 Supabase／PostgREST、追加升級與瀏覽器 reload／重新登入的執行結果仍未驗證。PGlite 和離線列舉不代表真實服務驗收。
