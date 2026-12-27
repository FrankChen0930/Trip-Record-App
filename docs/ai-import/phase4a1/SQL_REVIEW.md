# Phase 4A.1 A：SQL 審查

基準 `13d9d30`；`git diff --stat 0264935 13d9d30` 只有交接文件及測試報告，app 程式相同。此工作只準備可丟棄的 p 層，沒有操作 Docker、3000、B/C、遠端服務或日常試用資料。正式環境與日常 C 層升級仍不建議進行；先取得本手冊所列真庫結果。

已讀 owner spec 全文、UI_REDESIGN.md、交接 RESULT.md／TRY_AI.md／A01_A08.csv／perf/FINDING.md／MCP_PLAN.md、a08 全部文字。worktree 內及向上到專案目錄未找到 AGENTS.md。使用 verification-before-completion 技能；未委派其他 agent。

## 實際提案與採用範圍

`277047e` 新增的原始提案確實存在於 `docs/ai-import/proposed/app_import_read_perf.sql`，含獨立 APPLY／ROLLBACK；不是 migration。`PERF_GAP.md`、`scripts/import/bench-read-perf.mjs`、`proposed/pglite-read-perf.json` 是那份提案的來源與 PGlite 證據，不能轉記為此版結果。

原提案**不採用**。它以 guard owner 取代 `app_import_adapter`，設定 `row_security=off`，用一次 `allowed(p_trip)` 代替原 RLS。這不只影響假想的未來 policy：`supabase/phase4/20261226000100_recycle_bin.sql` 已有 `recycle_visible AS RESTRICTIVE ... TO authenticated,app_import_adapter USING(deleted_at IS NULL)`，涵蓋候選、備忘與行程。提案沒有補上這個條件，因此會讓已刪除資料重新進入快照／version／places，也可能重新帶出相關 records。原 PGlite 效能 fixture 沒有已刪除列，未覆蓋此差異。一次 trip-level allowed 不能替代這項逐列限制。

新版本只改 `public.app_import_read(uuid)` 的本體：保留 adapter owner、所有 policies、原 locking guard 與每個 records 條件。把幣別透過原 RLS 讀到函式區域變數一次；把 Phase 4 payload 的純 JSON 表達式移到 LATERAL，`OFFSET 0` 阻止攤平，候選每列只組一次。未修改原 `app_import.payload(c)`，因此 trigger／寫入／撤銷的 helper 行為仍由原函式提供。沒有新 helper、RPC、表、policy、角色或 grants。

## 重複運算鏈

1. `app_import_read`（Phase 3 `20261226000500_import_adapter.sql`）先 `guard(p_trip)`，再以 adapter 的 RLS 讀候選、memos、plans、itinerary；這四份完整列資料與 trips.version 只用來算 version。
2. places 另掃候選一次；原本在 mapIds、officialBranchId 各呼叫 payload 一次，23 個欄位的 value、locked 各一次：SQL 原始碼共有每候選 48 個求值位置（實際次數仍取決於 planner、NULL／CASE 分支，不能當成 EXPLAIN 實測）。
3. Phase 4 `20261226000800_review_fixes.sql` 覆寫 payload，保留 candidate.price_currency 優先、缺少時讀 trips.base_currency；price 非 NULL 且缺幣別時，一次 payload 可查 trips 兩次。這些 trips SELECT 同樣走 adapter RLS。
4. adapter 的 `import_adapter` policy 呼叫 `app_import.allowed(trip_id)`；allowed 是 stable definer，逐次檢查 UID、active member、trip role、writable、legacy、兩個開關及維護鎖。
5. `app_trip_role` 在 Phase 1 membership 判 organizer、trip_participants、group spectator；多次用 `app_current_member_id()`。後者在 hotfix 以同一 auth.uid 對應唯一 trip_members；Phase 1 的 active helper另檢查 status='active'。
6. 最終 `app_trip_writable` 來自 Phase 2 `20261226000600_records_archive.sql`，呼叫 role 與 `app_effective_lifecycle`；後者依 manual_lifecycle、lifecycle、目的地時區、日期與 app_can_edit_trip 判斷。不是只看 Phase 1 初版 lifecycle 判斷。`STABLE` 不等於自動 memoize。
7. `guard` 鎖 trip FOR UPDATE、當前 member／participation、import.state、phase1.state；拒絕缺 JWT／非 active／非 organizer 或 participant／不可寫／legacy／開關關閉／maintenance。這些鎖和 guard 一行都未移除。

同一函式呼叫、同一 JWT、同一 p_trip 的 role／writable／lifecycle／member／開關／幣別屬旅程共用事實，但它們仍可能是其他 RLS 條件的一部分。此版只重用幣別，**沒有把 allowed 的結果寫入 GUC 或跨請求快取，也沒有跳過逐列的 allowed**。幣別讀取與候選有同一 trip 篩選，guard 鎖住該 trip，資料來源與執行身分相同。下一次 read／prepare／apply 都重新 guard 及讀取。

逐列／逐欄必留：候選與其他快照表的每項 RLS（尤其 deleted_at）；records 的 `b.actor=app_import.uid()`、`b.trip=p_trip`、`not ch.undone`、client_ref 與 written_row 對當下可見列比較。sources 只隨本人 records 回傳；不查別人的 import_sources。`candidate_private_notes` 與投票不在 read 回傳內容中。memos 本身在現有 adapter 下是旅程資料，不能把 memos 全部說成個人記錄；個人 provenance 隔離靠 batches.actor。23 欄的 value、state（unknown fallback）、locked（只對 JSON 空字串為 true）、NULL/missing、候選排序皆保留。

## 執行權限對照

| 項目 | 已發布原版 | 277047e 提案 | 此版／rollback |
| --- | --- | --- | --- |
| 使用者路徑執行角色 | PostgREST authenticated + auth.uid JWT；進函式切為 adapter | authenticated；進函式切 guard owner | 與原版相同 |
| read function owner | app_import_adapter（NOLOGIN/NOSUPERUSER/NOBYPASSRLS/NOINHERIT） | 動態取 guard owner；要求 owner/bypass RLS，實際名稱須 catalog 核對 | 不改 owner；前置檢查拒絕 owner／角色屬性漂移 |
| SECURITY | read DEFINER；payload INVOKER | read DEFINER；payload INVOKER 但呼叫時已是高權限 owner | read DEFINER；原 payload 保留 INVOKER |
| search_path | 固定空字串 | 固定空字串 | 固定空字串，proconfig 原樣 |
| EXECUTE | PUBLIC/anon 撤銷；authenticated 有 EXECUTE；owner 與 catalog 既有 ACL | restate authenticated、adapter；owner 變更也會重寫 ACL 的 owner 參照 | 無 GRANT／REVOKE；原 proacl 原樣保留 |
| RLS／row_security | adapter 逐列 RLS；函式無 row_security override | `row_security=off` + trusted owner bypass，並非等價逐列過濾 | 所有原 RLS 留下；不設定 row_security |
| 回傳欄位 | version、places、records；places 原 23 欄；records 含本人來源 | key 相同但可見列集合會因 bypass 改變 | 同原版 key、列、欄位與排序；沒有私密欄位擴張 |

guard／allowed／uid 與 public permission helpers 原有 definer owner 不修改；它們的實際 proowner、proacl、proconfig、prosecdef 一併 snapshot，避免用文件推定目標庫權限。原提案 rollback 重述 grants／owner，不能保證自訂 ACL 完全還原。本版 migration 不改它們；rollback 精確還原 Phase 3 read 本體，保留原 metadata，工具再以 `pg_get_functiondef + proacl + proowner + proconfig + prosecdef` 完整比較，任何差異在 COMMIT **之前**中止。

## 安裝與隔離

只新增 `supabase/phase4a1/20261227000100_import_read_perf.sql`、獨立 `.rollback.sql` 與 `perf-only.json`（SHA-256 核對）。未改已發布 SQL 或 staging upgrade／hotfix manifests；p 的初始 schema plan 與 C 相同，**也不會自動載入此修正**。只有 `perf-sql.mjs --layer p apply` 可透過此新 manifest 套用。原本 local:up／local:upgrade 的 C-only 防線保留。

p 使用 project `trip-record-local-p`、`.local-supabase/p`、API 55621、DB 55622、App 3200；只允許 loopback。SQL 工具核對 generated project_id、DB URI、精確容器 `/supabase_db_trip-record-local-p`、DB 綁定、PG17、authenticated 的既有 8s timeout。它不提供自訂 URL 或 project 參數。另將獨立 PG regression runner 的 55621–55623 改為 55721–55723，避免撞 p；該 runner 不使用 p/B/C 的 DB。

apply／rollback 都有原 prosrc fingerprint、adapter owner／security／config 前置條件；遇未知版本直接拒絕，不猜測。工具保存完整原始 snapshot，apply 後比 metadata；rollback 在同一 transaction 內比完整定義與 metadata。snapshot 僅函式定義／權限，不含登入 session 或密碼。腳本的 profile-on 只在 p 額外要求管理員啟用 track_functions=pl（不改 timeout 或函式權限）；Supabase 的 postgres login 不需取得 superuser：profile 工具只以精確 p 容器 Unix socket 的既有 supabase_admin 執行，先檢查 current_user 與 rolsuper；若此 socket／管理員不符或不可用，該量測必須標記未驗證，不可擴權 authenticated。

## 驗證邊界與契約缺口

新增 DB 案例實際載入新 manifest 的 apply／rollback transaction，核對 organizer／participant 完整 JSON 相等、兩人個人來源不同、spectator／uninvited／revoked／跨旅程拒絕、空值／零元／不同幣別、soft-delete 與額外 restrictive row policy、四次切換 metadata 完整回復。它在 PGlite 與獨立真 PG regression runner 都可執行。其他原 DB suites 沿原 manifest；不能宣稱它們全都套了提案。

A08 原文沒有 map_ids 或 official_branch_id。不得為了製造可確定重複而改固定輸入或把名稱相同當成同一地點。此輪主矩陣固定 existing overlap **0%**，11 筆皆為新候選；內建十筆範例保留其一筆批內重複。若要量非零的「確定既有重複」比例，需另立帶可驗證地點 identity 的合成 fixture，不能冒稱仍是原封不動的 A08。此版不擴充契約。

真 PostgreSQL 速度、PostgREST、GoTrue、Storage／Realtime、3200 瀏覽器、函式 statistics 權限與磁碟尖峰尚待協調者執行；未用 PGlite 速度代替。HTTP action timing 是完整 Next action request/response（包含網路／序列化／streaming），不是純 server CPU；click-to-visible 另列。內部 read 需以獨立 function-statistics profiling pass 量，避免輪詢時間污染 service／HTTP action 計時；若 stats 缺失或併入其他呼叫，直接失敗，不虛構每次耗時。
