# C08 回收桶與正式快照復原 — 2026-12-26

本輪只實作 C08（核准規格 §6.5／§8）。未提交、推送、啟動 Docker、操作遠端服務，亦未讀取實際環境檔或憑證。

## 實作

- 新增 `supabase/phase4/20261226000100_recycle_bin.sql` 與 matching rollback；沒有修改任何已存在的 phase1–4 SQL。
- 候選、活動行程、共用／自己的備忘錄、自己未付款連結／未結清的支出，以及自己未付款的票夾項目，由原有刪除控制走 RPC 軟刪除。移除候選安排也走同一 RPC。
- 原列保留 `deleted_at`／`deleted_by`，回收桶顯示刪除時間和 30 天期限。到期不再列出或接受復原；沒有 purge job。
- RPC 重新確認目前成員資格、原所有權、旅程可寫狀態、引用與 CAS。同行資格撤銷共用旅程鎖；復原鎖定呼叫者成員列，與停權更新序列化。
- 保留共用地點與其他旅程資料。行程／備忘錄引用候選、票券／參與／足跡引用活動、付款／結清支出、付款或有訂單引用的票夾資料，會拒絕操作。支出所在旅程若已有還款，採保守帳務保護，不刪除可能已納入結算的原支出。
- 限制直接 DELETE 與直接變更 tombstone；RPC 回傳受影響 ID，避免軟刪除的 RETURNING 被 RLS 擋住。
- RLS 排除 tombstone，包含匯入 adapter 的獨立角色。正式行程、草稿 RPC、分享投影、票夾可見性／引用解析／成員 RPC，以及主辦準備狀態 view 都另外處理 definer 讀取；候選附屬資料與來源亦排除已刪除父項。
- 主辦人復原正式快照：在同一交易核對目前旅程版本，保存被取代正式版本，建立新方案與活動列，切換正式指標，新增 `restored_from` 追溯鏈。保留原方案、固定訂單、支出、個人票券、實際足跡與原 ID；失敗整筆回滾。
- 繁中回收桶 `/trip/[id]/recycle`，沿用 Card／Button／Modal 與 CSS tokens，提供載入、錯誤、空狀態、期限與復原確認。刪除及復原會刷新相關資料。
- `NEXT_PUBLIC_FEATURE_RECYCLE_BIN` 預設 off；沿用既有 flags catalog，在 local layer C 與 phase1 mock config 啟用。

## 追加升級與 rollback

沿用既有 `local:upgrade`／`local:up`、phase4 generator 與 manifests，沒有重做工具。
重新產生 manifests 及 B/C policy fingerprints。
與 HEAD 比較：原 24 個 forward entries（含 SHA／transaction）完整保留；目前 25 個，唯一追加檔為本次 C08 SQL。
原 rollback 清單完整保留在新增 rollback 後。

既有堆疊由協調者執行 `npm run local:upgrade -- --layer c`；工具仍核對嚴格前綴、逐檔交易與進度，不 reset、不 reseed。
rollback 停用私有 recycle gate 並撤銷三個產品 RPC 的 client EXECUTE，保留 tombstone、資料與讀取限制。
重新套用 forward SQL 可啟用；不做資料實體刪除或自動復活。

## 實際驗證

| 命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx eslint .` | exit 0；0 errors、5 個既有圖片 warnings |
| `npm test` | exit 0；77 個測試檔 passed、0 failed |
| 全部 `tests/db/*.test.mjs`，逐檔使用 `node --experimental-strip-types --test --test-isolation=none`，`xargs -P 3` | exit 0；21 檔、219 passed、0 failed、0 skipped |
| `npm run test:scripts` | exit 1；163 項，150 passed、13 failed、0 skipped |
| `node scripts/staging/generate-layers.mjs .` | exit 0 |
| `node scripts/local/generate-policies.mjs` | exit 0；B/C 完成 |
| `git diff --check` | exit 0 |

C08 PGlite 六組測試涵蓋五類資料、實體列保留、期限、父項先復原、全部主要讀取路徑與總額、付款／結清／足跡引用保護、跨旅程快照、復原中途失敗交易回滾、版本鏈、重複套用及 rollback。
負面角色包含 outsider、其他群組、一次性同行者的私人資料／主辦操作限制、已撤銷成員、封存旅程、anon 與 stale version；一次性同行者也有共用資料可復原的正例。

scripts 的 13 項失敗與交接文件所列相同，涉及 backup preflight-errors／reconcile／recovery、demo mock、dev e2e-ports／e2e-servers（2）／isolation（2）／staging-env-check、import validate-import、local verify。
獨立探針 `spawnSync(process.execPath, ['-e', 'console.log(123)'])` 重現 `error.code=EPERM`、`status=0`、stdout／stderr 皆 0 bytes。
未將失敗測試跳過或宣稱其已在其他環境通過。

## 協調者驗收／未驗證

本輪未啟動 app／Supabase，未執行 mock 或 real-stack e2e。瀏覽器及真 PostgREST 行為仍待協調者驗證，PGlite 不代表真堆疊驗收。

- Mock：`npx playwright test tests/e2e/feature-c08.spec.ts --project=phase1-management`。
- 真堆疊：在已升級的 layer C 上，以既有 loopback `LOCAL_APP_URL` 和 `LOCAL_LAYER=c` 設定，使用 `LOCAL_SUITE=feature-c08 npm run test:e2e:local`。
- 亦支援 `LOCAL_SUITE=features`，目前只集合 C08。
- `tests/local/feature-c08.spec.ts` 與 mock 共用 UI 操作：刪除／復原候選、行程、備忘錄、支出、票夾，正式快照復原，以及 reload／登出／重新登入後持久化。真堆疊另以 SQL 唯讀斷言核對活動指標與追溯鏈，檢查一般同行者不能復原正式版本。保留合成 fixture 供檢查。
