# Phase 4B：共用候選掃描試驗

只做一次查詢改寫。A 是 reviewed `app_import_read(uuid)`，prosrc MD5 `e47f7a2468fab08224dcfaf302bad3af`；B 是 `supabase/phase4b/20261228000100_import_read_ab.sql`，MD5 `7abf1fb0324e2c5c0ea49f4d31851ad8`。獨立 rollback 的函式本文逐 byte 等於 reviewed 版本；rollback 只接受 B 指紋。兩份檔案另以 `perf-only.json` 的 SHA-256 核對，從未加入 startup 或 upgrade manifest。

PGlite 已看到兩次候選掃描減為一次，值得交給協調者做 PG17 對照。這不是 200 筆問題已解決、正式模式已通過或日常 C 可升級的結論。此工作只涵蓋 spec C；沒有接通 MCP，沒有啟用工具寫入。

## 列集合、投影、順序與 snapshot

| 項目 | A | B |
| --- | --- | --- |
| 候選列集合 | version 與 places 各自讀 `trip_bucket_list`，皆為 `trip_id=p_trip`、同 adapter RLS | 同一次 table scan，仍走同一 RLS，包括軟刪除和後加的 RESTRICTIVE policy |
| version 投影 | `jsonb_agg(to_jsonb(c) order by id)`；c 為真實 table row | `jsonb_agg(to_jsonb(c) order by c.id)`；c 仍為真實 table row，不含 lateral payload 欄位 |
| places 投影 | 原 lateral payload，含 `offset 0`，另一個按 c.id 排序的 aggregate | 保留同一段 payload 與獨立 aggregate 排序；不改 NULL、零元、欄位 state 或 JSON numeric scale |
| 其他輸出 | memos／plans／items 各按 id；records 限本人、同旅程、未 undone、written_row 相等，按 changes.seq | SQL 原文保留；version 的其他四個部分、records 查詢均不變 |
| 鎖 | guard 先鎖 trips FOR UPDATE，member／participant／開關 FOR SHARE；候選 SELECT 沒有額外列鎖 | 保留全部鎖；沒有新增／移除 candidate row lock |
| snapshot | VOLATILE PL/pgSQL 的兩個 SELECT 可取不同 statement snapshot | candidates 與 places 同一 statement snapshot；不是宣稱整份 read 為單一 snapshot |

等價前提是既有應用程式寫入協定。`app_pretrip_write`、import apply／undo 先鎖同一 trips parent；直接候選寫入的 `app_pretrip.content_version` trigger 也會更新 parent，提交前須取得同一鎖。因此 read guard 持鎖期間，另一筆正常交易不能提交候選變更，兩段原候選 SELECT 的可見候選集合相同。旅程幣別仍先經原 RLS 讀一次。合併後候選 aggregate 位於 memos／plans／items 之後；這三個查詢及 return 的版本查詢仍是原來各自的 statements。

若管理者停用 trigger、繞過既有寫入協定，或另一筆交易同時以 DDL 改 policy，就不能主張 A 的跨 statement 混合快照與 B 逐 byte 等價；本試驗不支援以這些操作製造競爭。B 讓兩份候選輸出一致，不放寬任何可見列。真 PG 的 parent lock、雙 backend 競爭仍需下列 runner 實測，不能用 PGlite 序列結果取代。

owner、完整 ACL、SECURITY DEFINER、空 search_path、helper 定義由既有 `perfTransaction`／`assertPrivileges` 核對；新增 SQL 同時拒絕指紋、角色屬性或基本 EXECUTE 邊界漂移。沒有改 RLS、permission function、role、grant、8 秒限制、prepare/apply 重新授權、版本或 undo 保護。測試另比全部 policies 和 public／app_import table 的 RLS flags。

## 離線結果

完整 PGlite 原始 CSV 與每角色數值見 [PERF_PGLITE.md](PERF_PGLITE.md)。每個 size 都先比乾淨種子，再比 restrictive／soft-delete／NULL 成本／本人 records 情境；兩角色完整 version、places、records 都與 A 及 `seedOracle` 相等。version 預期用獨立 `rawVersionSQL` 讀真實列，保留 PostgreSQL jsonb 格式，沒有用 RPC 輸出產生預期。

種子反向插入候選；兩筆 records 也刻意反轉 content／ID 順序以驗 changes.seq。額外涵蓋他人私密 records／candidate_private_notes 不出現、零元、未邀請、跨旅程、同 JWT 撤權、prepare／apply 舊快照與撤權拒絕、三筆確認及相同 preview 重送、兩方向指紋拒絕、ACL 拒絕及精確 rollback。並行檔在 PGlite 序列執行，在既有 PG runner 用兩個 backend。

PGlite EXPLAIN pass 是抽出的兩段／一段候選 SELECT，在 `app_import_adapter` 與相同 JWT 下執行，和完整 read 計時分開。候選 scan／處理列數與 root shared-hit 都減半。這些 buffer 是 PGlite 引擎的計數，不能當真 PG 實體 I/O。沒有改寫 permission functions 做插樁，因此沒有 PGlite helper-call 實測數；不能由 scan 數直接宣稱每種 helper 都減半。下一個判定要看真 PG17 完整 read 的巢狀追蹤。

程式提交：`fe24b656049783b6d2ba578e7172f6531635cc15`（perf(import): trial one RLS-filtered candidate scan with guarded A/B tooling）。最終檢查結果見下方「檢查紀錄」。

## 協調者精確順序：建立新的 p

全部真庫／Docker 步驟只由協調者執行，每條 exit 0 才往下。舊 p 已拆除，不使用 RESEND_FIX 的舊連線。不要把 URL 改成 B／C，也不要操作 3000。不要 install、build、pull 映像、降低啟動門檻或刪既有資源。

1. 在本 worktree 查版本與空間。此 worker 起始實量 D 可用 64,654,557,184 bytes，WSL 可用 764,430,077,952 bytes；D 高於 60 GiB 約 219.39 MiB。沒有 `.next`；node_modules 約 745 MiB，沿用、不刪除。本輪來源與短 logs 小於 1 MiB；PGlite 為記憶體庫。真 p volume／WAL 尖峰與 Docker inventory 本 worker 未量，協調者應先查；餘裕不足就保留離線成果、停止真庫步驟。可回收的只有本輪 `/tmp/p4b-*` logs（先保留驗收證據）；其他 cache／volume 不屬本輪，不處理。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-local
git status --short
git log -2 --format='%H %s'
df -B1 /mnt/d .
du -sk node_modules docs/ai-import/phase4b supabase/phase4b
docker system df
node scripts/local/local-preflight.mjs --layer p --port 3200
```

2. 先跑一次性 PG17 新測試。既有 runner 只用 55661–55663、記憶體 volume，結束移除自己的容器；不連 p。它的摘要欄位仍沿用原 runner 的分類文字，不能把 `not_applicable_or_original_by_design` 當成本輪沒有套 B；新增檔本身明確安裝 A，切換 B，再驗 exact rollback。

```bash
node scripts/local/test-db-real.mjs import-read-ab
```

3. 建立新 p，等待 Auth 實際健康後才 seed。不得重 seed 已有資料的 p。

```bash
node scripts/local/perf-layer.mjs --layer p up
node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import { perfTarget } from './scripts/local/perf-sql.mjs';
const s=perfTarget();
let consecutive=0;
for(let i=0;i<45&&consecutive<3;i++) {
 try {
  const r=await fetch(s.API_URL+'/auth/v1/health',{headers:{apikey:s.ANON_KEY},signal:AbortSignal.timeout(1000)});
  consecutive=r.ok?consecutive+1:0;
 } catch {consecutive=0;}
 if(consecutive<3)await new Promise(resolve=>setTimeout(resolve,1000));
}
assert.equal(consecutive,3,'AUTH_NOT_READY');
console.log('PASS P_AUTH_READY');
JS
node --experimental-strip-types scripts/import/bench-real.mjs --layer p seed
node scripts/local/perf-sql.mjs --layer p snapshot
node scripts/local/perf-sql.mjs --layer p apply
```

4. 套 B 並執行計時。新工具重用 `perfTarget`（精確 p 容器、55622、PG17、authenticated 8s）與原 `perfTransaction`，不修改既有工具。baseline 在 `.local-supabase/p/phase4b/reviewed.json`，以 wx 建立，既有檔案必須完全相同。只存函式 metadata／definition，不存登入資料。直接 read 計時有相同 authenticated JWT、角色與資料；每格先做不計時暖機及完整 oracle 比對，只量下一次 RPC query 的 Node round-trip，含 JSON 傳輸／解析，沒有 role setup／DDL。樣本順序為 A/B/A/B，每版每角色兩筆，不冒稱冷啟動或充足統計。

```bash
mkdir -p /tmp/p4b-coordinator
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p apply
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p timing > /tmp/p4b-coordinator/timing.csv
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify
```

`timing` 與 `plans` 都要求起始 B，正常或失敗退出時盡力以相同 guard 還原 reviewed A，最後比完整 baseline。失敗保留 CSV 部分列，停止；若程序被強制終止，先用下方 rollback／verify 判斷，不盲目重套。計時連線拒絕 track_functions 非 none。auto_explain guard 在同一個 authenticated 交易讀取有效值與 `pg_settings.source`：statement_timeout 必須仍是 8 秒；log_min_duration 只接受未設定，或來源為 configuration file／default 的 -1 或嚴格大於 8 秒的門檻（例如 Supabase PG17 的 10000 ms）。拒絕 session／user／database 等其他來源，包含其 -1 覆寫；按 ms／s／min 換算，未知值拒絕。log_analyze／log_nested_statements 只接受未設定或 off，連伺服器層級開啟也拒絕，避免額外計時開銷。沒有停用或清除別人的設定或系統統計。

5. 另外跑 scan／buffers 和完整 read 的 helper 計數。`plans` 是同 JWT／adapter 的候選 query EXPLAIN；不是整份 read plan。`trace` 是完整 read，auto_explain 的 nested statements、analyze、buffers 打開、node timing 關閉，透過精確 p 管理員 socket 的獨立連線執行，read 仍 SET ROLE authenticated、內部仍原 SECURITY DEFINER／RLS。設定只活在追蹤連線，不使用 ALTER SYSTEM，不改 helper，不 reset stats。

```bash
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p apply
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p plans > /tmp/p4b-coordinator/plans.csv
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify
node --experimental-strip-types scripts/import/ab-read-trace.mjs --layer p run > /tmp/p4b-coordinator/calls.csv
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify
```

trace 同樣 A/B/A/B，5／50／200、兩角色；只串流解析 NOTICE JSON，不將 raw plans 或 read 內容寫檔，單 plan 1 MiB、總輸入 256 MiB 上限，單追蹤程序 30 秒外層上限，authenticated SQL 仍 8 秒。它按安裝的 SQL helper body 配對計數 member-id、active、trip-role、writable、allowed；任何一種無匹配、plan 解析失敗、scan 不符或 8 秒逾時都失敗，不填零假裝量到。這是這五種 helper 的 nested SQL 執行數，不是所有 SQL／inline expression 的呼叫總數。buffers 只加候選 aggregate roots，不加具有重疊時間／buffers 的上層 RPC 和 helper。CSV 的同一 trace scan／buffers 在每個 helper 列重複呈現，不可再跨 helper 加總；沒有輸出追蹤耗時作效能樣本。

6. 明確演練獨立 rollback，再核對 reviewed 狀態。rollback 不刪任何資料或收據。

```bash
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p apply
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p rollback
node --experimental-strip-types scripts/import/ab-read-real.mjs --layer p verify
```

若 PG17 沒有明顯改善或任何完整 JSON／權限／並行斷言失敗，停在 CSV 與失敗證據，不進下一輪 preview。若明顯改善，協調者才另在新 seed 的乾淨條件與連續匯入後條件各驗 50／200：純 preview 與另一個 write fixture 的 confirm_preview 分開，再走同旅程預覽一次→選三筆→確認→完整收據／重送。現有 `correct-real` 固定核對 reviewed 指紋，不能冒稱已驗 B，也不能為了跑 B 移除其斷言。本工作沒有提供新版瀏覽器／service-preview harness；這項是明確缺口。不要直接照舊 production 命令跑，正式建置的 mock blocker 仍在。

## 剩餘 RLS 成本的下一個設計

本輪只證明少掃一次；未證明剩餘耗時都在 RLS，也不能從上輪單次 profile 推定跨輪變慢的唯一原因。若真 PG17 nested trace 再顯示 allowed／role／active 佔主體，下一個設計是將「同 actor、同 trip、同 statement 的不變權限判斷」做成可由 planner 一次求值的 trip-scoped eligibility 關係；可見列仍須通過全部原有 row predicates 和後加 restrictive policies，不從 client GUC 或任意 actor 參數取得可信授權。這只是設計，不實作 policy／helper 變更，也不重做舊 InitPlan 試驗。

影響面先限 import adapter 在 trips、trip_bucket_list、trip_memos、trip_plans、trip_itinerary 的 SELECT；不可把同一 FOR ALL policy 的 WITH CHECK 或一般 authenticated 操作一併改掉。若進一步推廣，還須盤點 candidate_votes、candidate_private_notes、candidate_list_items、trip_plan_snapshots、activity_participation、actual_visits、import_sources、trip_member_ticket_status。依賴含 trip_members、group_members、trip_participants、trips lifecycle／legacy、app_import.state、app_phase1.state 及 maintenance policy。

等價驗收要以每個 `(session actor, role, trip, statement snapshot)` 比原 allowed 真／假／NULL，保留 SECURITY DEFINER owner／search_path／ACL、RLS flags、所有 policies 的 OR／AND 組合與 planner leakproof 邊界；不存在／隱藏旅程、跨旅程、inactive、revoked、legacy、maintenance／kill switch、其他 restrictive policy、一般 authenticated 直表及私密來源均要驗。必須包含同交易／跨交易角色切換、JWT 更換、撤權與狀態更新競爭，不使用 session 或跨 statement cache；prepare/apply/undo 每次重新判定。若等價無法證明，保留逐列 allowed。

## 檢查紀錄

| 精確命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0，0 型別錯誤，`/tmp/p4b-typecheck.log` |
| `npx eslint scripts/import/ab-read*.mjs tests/db/import-read-ab*.test.mjs` | exit 0，0 errors／0 warnings，`/tmp/p4b-eslint.log` |
| `npm test` | 沙箱先回報 91 個檔案層級通過；允許既有離線子程序後，同命令 exit 0，796 pass／0 fail／0 skipped，`/tmp/p4b-unit-expanded.log` |
| `npm run test:scripts` | 沙箱先 exit 1，223 pass／21 fail，既有子程序／loopback EPERM／空輸出；允許相同離線命令所需執行權限後 exit 0，244 pass／0 fail／0 skipped，`/tmp/p4b-scripts-expanded.log`；未改失敗案例、斷言或逾時 |
| `npm run test:db` | exit 0，PGlite 263 pass／0 fail／0 skipped，`/tmp/p4b-db.log`；沒有 DB_TEST_URL |
| `node --experimental-strip-types --test --test-isolation=none tests/db/import-read-ab.test.mjs tests/db/import-read-ab-concurrency.test.mjs` | 最後加強 RLS flags／policy snapshot 後 exit 0，9 pass／0 fail／0 skipped，`/tmp/p4b-ab-final.log` |
| `node --experimental-strip-types --test --test-isolation=none scripts/import/ab-read-trace.test.mjs` | exit 0，2 pass／0 fail／0 skipped；驗 helper body 配對、nested buffers 不重複加總與候選 SQL 抽取，`/tmp/p4b-trace-unit-final.log`；最後加入真庫 reviewed metadata proof 後重驗相同結果 |
| `node --check scripts/import/ab-read-real.mjs`、`node --check scripts/import/ab-read-trace.mjs` | exit 0，僅語法檢查，不連線 |
| `DB_TEST_URL=synthetic node --experimental-strip-types scripts/import/ab-read-run.mjs --pglite` | 預期 exit 1，`PGLITE_ONLY`，在建立庫前拒絕；未嘗試連線 |
| `git diff --check`、`git diff --cached --check` | exit 0 |

完整 DB suite 的 runner 在啟動時載入測試；最後新增 policy／RLS flags snapshot 的強化，另以上列 targeted 9/9 驗證。既有 undo／replay 回歸通過，但不把其全部通過數算成候選 B 的直接覆蓋；B 直接覆蓋完整 read、records、撤權／舊快照、prepare/apply、三筆重送／並行分支、指紋／ACL／rollback。真 PG17 分支尚未執行。

未驗證：新 PG17 runner、p up／Auth、真 read／buffers／helper counts、原有收據在 B 的真庫保存／undo、真服務預覽與連續匯入、瀏覽器／正式建置／實體手機、外部 MCP、日常 C 升級。未讀環境或憑證檔；未跑 Docker、Supabase CLI、build、install、Playwright browser，未連遠端、3000 或 B／C。沒有修改既有 SQL、權限、套件、env 或啟動清單。
