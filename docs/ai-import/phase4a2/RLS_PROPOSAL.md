# Phase 4A.2：RLS InitPlan 提案（尚未授權套庫）

本輪只交提案與記憶體 PGlite 實驗。**需要擁有者另行授權，協調者才可在可丟棄 p 驗證；不建議依本文升級日常 C。** 沒有修改既有檔案或持久資料庫的 policy／function／RPC，`supabase/`、套件、env 與 upgrade manifest 均未變；沒有操作 Docker、3000、B/C、真庫、build 或瀏覽器。`277047e` 的 row_security off 提案不採用。

## 基準與證據

已讀 owner spec `/tmp/claude-1000/s/158105110457/scratchpad/p4a2/spec.md`、主專案 AGENTS.md（本 worktree 沒有該檔）、前輪 RESULT／PERF／REVIEW／CORRECTNESS／REPRO／OFFLINE、838 列 perf-summary.csv 與 excluded-runs 內的 CSV／summary，以及 phase4a1 的 HANDOFF／RUNBOOK／SQL_REVIEW／TIMEOUT_HARNESS。前輪 `47c2328..14e8772` app＋SQL 相同，`0e65c56` 是交接基準；本輪沿用本分支既有工作。

Reviewed apply：`supabase/phase4a1/20261227000100_import_read_perf.sql`，SHA-256 `a7555fb7ab31d2c7cd57523f3ff08321a6be2398959edbc65fbcbaf3e283f435`；rollback：同名 `.rollback.sql`，SHA-256 `d9c3930f0a88f31dc0a54f1e0a7b7a3fc27e826183bfd56fbfac321bf08c36ff`。`perf-only.json` 仍是原檔；記憶體實驗實際載入並檢查 read `md5(prosrc)=e47f7a2468fab08224dcfaf302bad3af`、adapter owner、SECURITY DEFINER、空 search_path、ACL。

協調者提供的 `run-20261227-2130/logs/auto-explain-summary.txt`：200 候選 organizer 一次 read 2641 ms；402 次 allowed 相關 SQL 合計 2523 ms，1612 次 active、16952 次 member-id；digest 掃描 1228 ms、payload 掃描 1376 ms。巢狀時間有包含關係，不能相加。這支持 RLS helper 重複計算是成本來源，沒有證據把後續 dev browser 變慢歸因於 host contention。前輪手機 run2 的 1 次 57014 與 4 次 ASSERTION 保留，不能被 run3 成功抹掉；原版 200 沒有成功 JSON。OFFLINE 的 scripts 205 由當時 `offline-scripts.log` 確認，不採聊天摘要 169。

## 精確呼叫鏈與不變範圍

以下行號指本輪未變更的來源；staging upgrade 實際載入 hotfix 的 snapshot，不以舊 hotfix active 定義取代 Phase 1 最終定義。

| 位置（supabase/） | 本輪 read 的作用與求值範圍 |
| --- | --- |
| `phase4a1/20261227000100_import_read_perf.sql:10–34` | read 先 guard；14 讀幣別；15 與 19–24 分別掃候選做 digest／places；25–33 查本人 records。owner 為 NOBYPASSRLS adapter，不是表 owner。 |
| `phase3/20261226000500_import_adapter.sql:98–109` | `import_adapter` 是 adapter 的 PERMISSIVE FOR ALL policy；trips 用 `allowed(id)`，其餘列出的 12 表用 `allowed(trip_id)`。參數取自被讀列，不能直接提升成整個 outer scan 一次。 |
| 同檔 `:113–114` | ticket status 的同名 SELECT policy 透過 itinerary 列查 allowed；本次 read 沒查此表，不能算進實測次數。 |
| 同檔 `:11,81–102` | uid 是 SQL STABLE DEFINER；guard 是 PL/pgSQL DEFINER，保留 parent／member／participation／state 鎖。allowed 查 uid、active、role、writable、non-legacy、兩個開關、maintenance。 |
| `phase1/20261226000100_phase1_membership.sql:98–123` | active 掃 trip_members，WHERE 直接呼叫 member-id；group IDs 亦依 member-id／active。role 依 active、organizer、participants、group spectator 判斷；can_edit 保留 legacy snapshot 例外。 |
| `staging/snapshots/hotfix/20261225000100_hotfix_rls.sql:135–139` | 最終 member-id 的來源：相同 auth.uid 必須恰好對應一筆 member；否則 NULL。`hotfix/` 同名檔有相同定義，不能改為任取第一筆。 |
| `phase2/20261226000600_records_archive.sql:10–22` | 最終 effective_lifecycle 看 manual、completed／archived、開始／結束時區日期與 can_edit；writable 查 role 和 effective lifecycle。不是 Phase 1 舊 writable 定義。 |
| `phase4/20261226000100_recycle_bin.sql:25–29` | `recycle_visible` 是 RESTRICTIVE FOR ALL，authenticated 與 adapter 都需 `deleted_at is null`。涵蓋 bucket／itinerary／memos／expenses／wallet；plans 沒有由這段新增 recycle policy。 |
| `phase1/20261226000100_phase1_membership.sql:379–407`、`phase4/20261226000010_shared_memos.sql:5–10` | authenticated 的 phase1_allow／guard 與 memo 作者條件。adapter NOINHERIT，不會套用 authenticated 的 policy。底層 helper 的提案仍會影響這些直接使用者路徑，故不是只驗 RPC 就可核准。 |
| `phase3/20261226000500_import_adapter.sql:37–40` | `import_sources_read` 是 authenticated SELECT，依 active／trip role／author／visibility／group。read 的 records 從私有 batches／changes 取得，不是直接查這個 policy。 |

RLS 將適用的 policy 變成每列的條件；PERMISSIVE OR 後仍需滿足所有適用的 RESTRICTIVE。上述 SQL helpers 有 SECURITY DEFINER 和 SET search_path，不能當可 inline 的簡單 SQL expression；STABLE 給同一查詢 snapshot 語義，**不是 memoization 宣告**。同一旅程 read 的 JWT、member-id、active、開關、maintenance 不隨候選列變；role／writable／lifecycle 在同一固定旅程亦相同，但在一般 policy 裡依 `row.trip_id`，跨旅程查詢就不同。deleted_at、私有作者、written_row 等一定依列判斷。

Supabase 的 [RLS 效能建議](https://supabase.com/docs/guides/database/postgres/row-level-security#rls-performance-recommendations) 建議固定值用 scalar SELECT 形成 InitPlan，並要求結果不依列改變。[PostgreSQL STABLE 說明](https://www.postgresql.org/docs/17/xfunc-volatility.html) 說明查詢 snapshot；[SQL inline 條件](https://wiki.postgresql.org/wiki/Inlining_of_SQL_functions) 列出 DEFINER／SET 等限制（wiki 的版本範圍較舊，本案仍以 PG17 實際 plan 驗收）。

## 最小提案：兩個底層查詢內的 InitPlan

先不改 policy、allowed、role、writable 或 read。只把 member-id 查詢內的 UID 與 active 查詢內的 member-id 提升為各自 SQL statement 的 scalar subquery。完整 SQL 同 `scripts/import/rls-initplan-proposal.mjs` 的 `proposalSQL`：

```sql
create or replace function public.app_current_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
 select case when count(*)=1 then (array_agg(m.id))[1] end
 from public.trip_members m where m.user_id=(select auth.uid())
$$;
create or replace function public.app_is_active_member() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.trip_members
 where id=(select public.app_current_member_id()) and status='active')
$$;
```

這裡的「一次」是 **每次 helper 內部 SQL statement 執行一次**。若 allowed 被呼叫 402 次，內層 InitPlan 仍可能建立數百／數千次，不是整次 RPC 共用一次。role／writable／effective_lifecycle 的外層呼叫數仍隨候選數成長。單把 policy 改成 `(select app_import.allowed(trip_id))` 仍是 correlated SubPlan；不能宣稱是一次 InitPlan，更不能用 p_trip GUC 略過 row.trip_id。這個局部提案只驗是否值得再安排真庫試驗，不承諾 200 預覽低於 5 秒。

rollbackSQL（需先核對目標的原始定義／metadata；不可覆蓋漂移）：

```sql
create or replace function public.app_current_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
 select case when count(*)=1 then (array_agg(m.id))[1] end
 from public.trip_members m where m.user_id=auth.uid()
$$;
create or replace function public.app_is_active_member() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.trip_members where id=public.app_current_member_id() and status='active')
$$;
```

不加入 index、跨語句／session cache、IMMUTABLE、RLS override、owner／ACL／role 變更。若此提案效果不足，下一份提案才評估既有 index、row-trip keyed materialization；不得把不含 trip key 的 memoization 加進本輪。新增 index 的效益需看真 plan，不能從 helper 次數直接推算。

## 各 policy 的等價性與風險

| 邊界 | 等價理由／必須保留的驗收 |
| --- | --- |
| 全部 `import_adapter` policies（含 ticket 子查詢） | policy 字串、對象角色、USING／WITH CHECK、permissive 性質不變。allowed 的每個 trip 參數與 legacy／state／maintenance 條件不變；兩個 helper 回傳值在固定 JWT 和 SQL snapshot 內相同。ticket 及寫入路徑仍需真庫回歸，不能以本 bench 宣稱覆蓋。 |
| `recycle_visible` 與未來額外 restrictive | 列條件原樣 AND 結合；bench 另放一列已刪除、一列被額外 restrictive 擋住，獨立算預期 IDs，再比全部 JSON。不能用 trip-level guard 替代它們。 |
| authenticated 的 phase1_allow／guard、memo 作者、import_sources_read | 不更動任何 policy 或作者比對。唯一 UID 仍需 count=1，NULL、未綁定或 inactive 不變；shared memo 的 NULL 作者例外也不改。此全域 helper 變動影響不只 import，必須補完整真庫權限與寫入回歸。 |
| 私人 records／來源與 undo | batches.actor、trip、not undone、client_ref、written_row 比對完全不動；不增候選 private notes 回傳。bench 的兩人 private sources 不同、各只一筆，完整 JSON 比較含 version。沒有把整個 memo 表說成私人來源。 |
| session 中途撤權／停權 | 不跨 statement 存權限；下一次 read／prepare／apply 仍重做 guard。STABLE 和 InitPlan 都使用該查詢 snapshot；並行撤權仍由原 guard 的鎖與隔離規則決定，沒有承諾一個已開始的 statement 會讀到未提交／較新的撤權。bench 測相同 JWT 下一次 read 拒絕及 inactive。真 PG 雙連線撤權仍未驗。 |
| legacy group access | app_can_edit_trip 的 group／legacy_trip_access 例外保留，import 的 non-legacy、organizer／participant 門檻不變。bench 驗 legacy spectator 可 co-edit 但仍不能 import；不能把 legacy 編輯權提升為 import 權。 |
| row-dependent trip／列內容 | 不提升 allowed(row.trip_id)、role(row.trip_id)、lifecycle(row.trip_id)、deleted_at、私人作者或 written_row。單旅程查詢的事實不代表所有 RLS 使用者只讀一旅程。 |

等價性前提是請求的 JWT／GUC 在 SQL statement 內固定，符合現有 API 路徑；若自行在同一 statement 用 VOLATILE 函式改 request.jwt.claims，scalar SELECT 可能與原求值次數有差異，不在此等價論證內。owner、search_path、security、volatility、ACL 必須在 CREATE OR REPLACE 後逐項核對。沒有改動任何 concurrency／version／re-auth／undo 保護。

## 獨立 PGlite 實驗

```bash
node scripts/import/bench-rls-initplan.mjs --run
npx eslint scripts/import/bench-rls-initplan.mjs scripts/import/rls-initplan-proposal.mjs
```

runner 不叫 `*.test.mjs`，不會被 npm test／test:scripts／test:db glob 自動執行。拒絕非空 DB_TEST_URL；沒有 URL 參數、dotenv、Docker、檔案型 DB 或網路連線。載入既有 upgrade 與 reviewed SQL 到全新記憶體 DB。200／1000 是候選總數，各隱藏 2 列；45 個合成 members（含 40 個未綁定）明確固定，不假裝與真 p roster 相同。

計時用原本 SQL helpers、完整 reviewed read，含 set role／JWT 與序列化；每角色／尺寸先 1 次不列入，再記 3 次暖機。先 before 後 after，沒有隨機化，存在 WASM／JIT 暖機與順序偏差。計數另外把 7 個 SQL helpers 暫換成保留 STABLE／DEFINER／SET／owner／ACL 的 PL/pgSQL 包裝器，執行原 SELECT 前 nextval；這會改 planner 可見性與成本，**只屬插樁診斷，不是 pg_stat_user_functions 原生統計**。序列在每次 read 前重設；計數 pass 不計時間。回復後比全部 function snapshot（definition、owner、ACL、config、security）與全部 policy，並重驗結果。

### 2026-12-28 本輪 PGlite 結果

bench 程式提交 `e8a1e46`。兩個有效輪次 `--run` 均 exit 0。引擎自報 **PostgreSQL 19.0 (PGlite 0.6.4)、wasm32、32-bit**，不是 coordinator 的 PG17。單位 ms；actor 1 是 organizer、2 是 participant。第一個有效輪次保留全部 3 個暖機樣本：

| 候選總數 | 角色 | before 三次 | before 中位 | after 三次 | after 中位 |
| --- | --- | --- | --- | --- | --- |
| 200 | organizer | 338.237／397.455／375.586 | 375.586 | 273.317／218.868／334.436 | 273.317 |
| 200 | member | 458.306／488.109／495.838 | 488.109 | 267.838／268.374／291.753 | 268.374 |
| 1000 | organizer | 2746.168／2367.802／2435.678 | 2435.678 | 1201.775／1325.305／1313.309 | 1313.309 |
| 1000 | member | 2319.145／2536.213／2735.750 | 2536.213 | 1478.526／1496.320／1673.491 | 1496.320 |

加強「需比 EXISTS 多一個 InitPlan、每個 loops 都是 1」斷言後，最終重跑的全部暖機樣本如下；保留第一輪，沒有只挑較快的一輪：

| 候選總數 | 角色 | before 三次 | before 中位 | after 三次 | after 中位 |
| --- | --- | --- | --- | --- | --- |
| 200 | organizer | 376.280／357.266／419.608 | 376.280 | 272.564／261.423／293.006 | 272.564 |
| 200 | member | 508.954／479.464／586.173 | 508.954 | 313.723／287.669／302.045 | 302.045 |
| 1000 | organizer | 1569.657／1663.935／1661.181 | 1661.181 | 1201.066／1229.046／1210.493 | 1210.493 |
| 1000 | member | 2114.426／2036.455／2088.602 | 2088.602 | 1429.113／1451.515／1238.452 | 1429.113 |

獨立插樁 pass 的每次 read 呼叫數如下。`edit/lifecycle/writable` 三者各自等於表列數字，不是三者合計；箭頭是 before→after：

| 候選總數 | 角色 | member-id | active | role | edit／lifecycle／writable（各） | allowed |
| --- | --- | --- | --- | --- | --- | --- |
| 200 | organizer | 2831→2830 | 1604→1604 | 1203→1203 | 401→401 | 400→400 |
| 200 | member | 4013→4013 | 1604→1604 | 1203→1203 | 401→401 | 400→400 |
| 1000 | organizer | 14010→14010 | 8004→8004 | 6003→6003 | 2001→2001 | 2000→2000 |
| 1000 | member | 20013→20013 | 8004→8004 | 6003→6003 | 2001→2001 | 2000→2000 |

兩個有效輪次的全部計數與 InitPlan 輸出相同。

**這個插樁沒有重現真 p 的 16952 次 member-id，也沒有證明 helper 呼叫大幅下降。** 四格 member-id 合計只從 40867 降至 40866；不能把這 1 次差異當作效能收益的原因。計時 pass 的 SQL 與插樁 pass 的 PL/pgSQL 不同；UID inline 表達式的重複解碼亦未計數。暖機／順序偏差與 PG19／PG17 planner 差異都未排除，所以不將這組耗時差推算為真 PG／browser 加速比。探索版曾預期每個角色都減少，200 member 的反例已保留在這裡；最終保留嚴格的 aggregate 減少檢查及逐角色 allowed 次數相同檢查，沒有更動任何既有測試斷言。這個 aggregate 檢查非常小，換引擎／plan 後可能不成立；失敗時應報原值，不調低檢查以宣稱有效。

直接 EXPLAIN active helper 的內部 SQL：before 有 `InitPlan exists_1`（loops=1）；after 除它以外增加 `InitPlan expr_1`（loops=1）。不是只看到 EXISTS 本身的 InitPlan 就宣稱改善，也不把 helper 內的 InitPlan 說成整個 RPC 一次。

before／after／rollback 三個狀態均通過：

| 角色或列情境 | 200 | 1000 | 驗收 |
| --- | --- | --- | --- |
| organizer／member（各自） | 198 個可見候選、1 筆本人 record | 998 個可見候選、1 筆本人 record | ID 清單由 seed 算出，完整 JSON（含 version／places／records）逐一相等，兩人來源分別為私人 1／2。 |
| group spectator／outsider／revoked（各自） | IMPORT_FORBIDDEN | IMPORT_FORBIDDEN | 未把沒有資料與拒絕混為同一結果。 |
| deleted／額外 restrictive（各一列） | 兩列皆不可見 | 兩列皆不可見 | 有存入真列，刪除走 test capability，沒有略過 recycle policy。 |
| suspended／archived | 拒絕 | 未另測 | 保留 participation 的 inactive 身分仍拒絕。 |
| 同 JWT 撤參加權再還原 | 先成功→拒絕→成功 | 未另測 | before／after／rollback 各驗一次，沒有 session cache。 |
| legacy group co-edit | 可 co-edit、拒絕 import | 未另測 | 保留 legacy 存取差異。 |

全部 function snapshot 與 policy 完整回復。沒有聲稱此 bench 覆蓋所有 authenticated 直接表查詢、寫入、並行、undo 或所有 RPC；這些仍待真 PG17。

### 本輪離線檢查

| 精確命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0，0 型別錯誤。 |
| `npx eslint scripts/import/bench-rls-initplan.mjs scripts/import/rls-initplan-proposal.mjs` | exit 0，0 errors／0 warnings。 |
| `npm test` | exit 0，Node runner 91 pass／0 fail／0 skipped／0 cancelled（依本輪輸出，不沿用前輪數字）。 |
| `npm run test:scripts` | 沙箱首次 exit 1，192 pass／19 fail，失敗為子程序／loopback EPERM；相同命令取得所需執行權限後 exit 0，211 pass／0 fail／0 skipped／0 cancelled。只有離線 config listing，沒有啟動實際 Playwright 瀏覽器。 |
| `node scripts/import/bench-rls-initplan.mjs --run` | exit 0，上表 PGlite 結果與權限／metadata／policy 斷言。 |
| 兩個 `--emit-proposal`／`--emit-rollback` | exit 0，只印 SQL，不連庫。 |
| `DB_TEST_URL=synthetic node scripts/import/bench-rls-initplan.mjs --run` | 預期 exit 1，於 import bootstrap 前拒絕，訊息 `PGlite only: unset DB_TEST_URL`；沒有嘗試連線。 |
| 下列協調者 Node 區塊抽出後 `node --check` | exit 0，只有語法檢查，沒有執行真庫步驟。 |
| `git diff --check` | exit 0。 |

原始短 log 在 `/tmp/p4a2-rls-{bench,bench-final,unit,scripts,scripts-retry,refusal}.log`（未提交、僅合成資料，合計小於 200 KiB）；benchmark 的全部暖機值與計數已抄錄於上表。沒有新增 npm script，沒有執行 build、全套 test:db 或真 PG。現階段只能建議 owner 評估是否批准一次小型真 p 試驗，不能聲稱已解決 200 波動。

## 協調者：另行授權後的可丟棄 p 驗證

本輪尚未授權套用 helper 提案。以下是**取得授權、空間檢查通過後**才執行的順序；不要更改 C manifest。沿用已隔離且 reviewed SQL 生效的 synthetic p 與 seed，不重設既有種子，不操作 3000。p 不存在或 identity／8s 檢查不符就停止，依 owner spec 另安排 p 建立；不可換 DB URL。

1. 核對版本、SQL hash、p identity／reviewed snapshot；不跑 build。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
git status --short
git rev-parse HEAD
sha256sum supabase/phase4a1/20261227000100_import_read_perf.sql supabase/phase4a1/20261227000100_import_read_perf.rollback.sql
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-sql.mjs --layer p status
node scripts/import/bench-rls-initplan.mjs --run
```

2. 先以單一 SQL transaction 做 before→proposal→rollback 的 read／plan 試驗。整個 transaction 最後 ROLLBACK，**不留下 helper 變更**。以下產生的兩份 SQL 只有上面列出的提案／回復；沒有套用到庫。先在受保護的本輪輸出目錄保存 metadata，再由協調者透過 guarded p loopback 55622 跑；每次 authenticated read 必須顯式 SET LOCAL statement_timeout='8s'（SET ROLE 不會自動載入 ALTER ROLE 的設定）。禁止延長它來取得 1000 的成功數字。

```bash
mkdir -p /tmp/p4a2-rls-trial
node scripts/import/bench-rls-initplan.mjs --emit-proposal > /tmp/p4a2-rls-trial/proposal.sql
node scripts/import/bench-rls-initplan.mjs --emit-rollback > /tmp/p4a2-rls-trial/rollback.sql
```

下列 Node 區塊僅由協調者執行；perfTarget 先核對精確容器、loopback 55622、PG17 與 authenticated 8s，loadSeed 再核對 synthetic seed API／尺寸。它不印 credentials 或 read 內容；psql 失敗時 transaction 由連線關閉回復。不要在本輪未授權時執行。

```bash
node --experimental-strip-types --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { perfTarget, functionSnapshotSQL } from './scripts/local/perf-sql.mjs';
import { sql } from './scripts/local/common.mjs';
import { loadSeed } from './scripts/import/real-fixture.mjs';
import { proposalSQL, rollbackSQL } from './scripts/import/rls-initplan-proposal.mjs';
const s = perfTarget(), seed = loadSeed(s);
const metadata = sql(s.DB_URL, functionSnapshotSQL, {readonly:true});
writeFileSync('/tmp/p4a2-rls-trial/metadata-before.json', metadata, {flag:'wx',mode:0o600});
const f = seed.fixtures.find(f => f.size === 200);
const uuid = v => { assert.match(v,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/); return `'${v}'`; };
const stages = [['before',''],['proposal',proposalSQL],['rollback',rollbackSQL]];
const originalBodies = [...rollbackSQL.matchAll(/as \$\$([\s\S]*?)\$\$/g)].map(m=>createHash('md5').update(m[1]).digest('hex'));
assert.equal(originalBodies.length,2);
let body = `begin; set local statement_timeout='8s';
create temp table rls_original as ${functionSnapshotSQL}
create temp table rls_policies as select * from pg_policies;
do $$ begin if md5((select prosrc from pg_proc where oid='public.app_import_read(uuid)'::regprocedure))
 <> 'e47f7a2468fab08224dcfaf302bad3af' then raise exception 'REVIEWED_READ_REQUIRED'; end if;
if md5((select prosrc from pg_proc where oid='public.app_current_member_id()'::regprocedure)) is distinct from '${originalBodies[0]}'
or md5((select prosrc from pg_proc where oid='public.app_is_active_member()'::regprocedure)) is distinct from '${originalBodies[1]}'
then raise exception 'ORIGINAL_HELPER_DRIFT'; end if; end $$;
`;
for (const [stage, ddl] of stages) {
  body += ddl;
  for (const [role,actor] of [['organizer',f.owner],['member',f.member]]) {
    body += `set local role authenticated; set local statement_timeout='8s';
select set_config('request.jwt.claims',json_build_object('sub',${uuid(actor.user)},'role','authenticated')::text,true) is not null as claims_set \n\\gset
\\echo ${stage}/${role}/first_then_3_warm
\\timing on
`;
    for (let i=0;i<4;i++) body += `select public.app_import_read(${uuid(f.trip)})::text as result \n\\gset ${stage}_${role}_${i}_
`;
    body += `\\timing off
reset role;
`;
    const comparisons = Array.from({length:4},(_,i)=>`:'${stage}_${role}_${i}_result'::jsonb=:'before_${role}_0_result'::jsonb`);
    body += `select ${comparisons.join(' and ')} as same \n\\gset
\\if :same
\\echo FULL_JSON_EQUAL
\\else
\\quit 3
\\endif
`;
  }
  // Explain the inner SQL explicitly: outer function EXPLAIN hides helper plans.
  if(stage === 'proposal') body += `explain(analyze,buffers,verbose)
select exists(select 1 from public.trip_members where id=(select public.app_current_member_id()) and status='active');
`;
}
body += `do $$ declare actual jsonb; begin
select * into actual from (${functionSnapshotSQL.replace(/;\s*$/,'')}) x;
if actual is distinct from (select * from rls_original) then raise exception 'METADATA_OR_DEFINITION_DRIFT'; end if;
if exists((select * from pg_policies except select * from rls_policies)
union all (select * from rls_policies except select * from pg_policies)) then raise exception 'POLICY_DRIFT'; end if;
end $$; rollback;
`;
writeFileSync('/tmp/p4a2-rls-trial/trial.sql',body,{flag:'wx',mode:0o600});
const result=sql(s.DB_URL,body);
writeFileSync('/tmp/p4a2-rls-trial/result.txt',result,{flag:'wx',mode:0o600});
assert.equal(sql(s.DB_URL,functionSnapshotSQL,{readonly:true}),metadata);
console.log('P_TRIAL_ROLLED_BACK_METADATA_EQUAL');
JS
```

驗收：organizer／member 每版皆成功，FULL_JSON_EQUAL 共 6 次（每格全部 4 次結果都比 before 該角色首份 JSON），original metadata 完全相同；內層 plan 有額外的 member-id InitPlan 與執行一次的 loops，注意不能將它稱為整次 read 一次。若超時／漂移，保存固定短錯誤、metadata-before 與 trial.sql；現有 sql() 失敗封裝不保留 partial stdout，該部分標未知，不宣稱成功。不延長 8s，不轉測 C。此腳本以 psql 單連線／合成 claims 測資料庫，不等於真 GoTrue／PostgREST／瀏覽器驗收；before／proposal／rollback 都在同一 transaction，不驗跨連線失效。rollback snapshot 已由 PGlite 驗證，這段真 p 命令尚未實跑。

3. 如初步試驗值得繼續，仍需另一個經審查且 owner 授權的持久 p apply 工具（原始 fingerprint／metadata 前置檢查、transaction 中核對、精確 rollback），才可跑真 GoTrue prepare／apply／undo、完整新版 PG17 回歸、雙連線撤權／版本衝突、production-build 桌機／手機各輪。**本輪沒有交付或授權這種持久套用命令**；不可用既有 perf-sql apply 冒稱會套本 helper 提案，它只套 reviewed read。真 auto_explain 需協調者沿用既有隔離流程，before／proposal 同設定獨立量，包含 SQL helpers 的 nested statements，不能只用 track_functions=pl 推算 SQL helper 次數。1000 真 PG、所有 API／瀏覽器與完整寫入權限回歸均未驗證。
