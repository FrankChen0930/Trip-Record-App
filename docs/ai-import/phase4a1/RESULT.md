# Phase 4A.1 A 準備交付

程式受測內容為 `2a42dcc`，分支 `wt/p4a1-sql`，基準 `13d9d30`。已完成 SQL 審查、獨立 opt-in migration／精確 rollback、p 層與 3200 runner、固定 A08 種子、四尺寸量測／權限／正確性工具及協調者手冊；**真 PostgreSQL 效能與日常 C 層升級仍未驗收**。

舊提案會更換 owner 並繞過 RLS，漏掉 Phase 4 已存在的 `recycle_visible`。新版保留 adapter owner、ACL、空 search_path、definer 屬性與全部 RLS，只重用同次 read 的旅程幣別及每列 payload。PGlite 實際驗 apply→rollback→reapply→rollback，完整 JSON／actor 來源隔離／soft-delete／額外 restrictive policy 相等；metadata 或 ACL 不符時在 commit 前中止。未修改已發布 migrations、升級 manifest、app／features、package 或環境檔。

| 已執行命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0；0 型別錯誤 |
| `npx eslint <19 個變更 JS/TS 檔>`（完整命令見 CHECKS.md） | exit 0；0 errors／0 warnings；profiling 修正另 lint 0/0 |
| `npm test` | exit 0；791 passed／0 failed／0 skipped |
| `npm run test:scripts` | exit 0；181 passed／0 failed／0 skipped |
| `npm run test:db` | exit 0；PGlite 252 passed／0 failed／0 skipped；含 reviewed migration 的新增案例 |
| `node --test tests/db/import-read-perf.test.mjs`（最後 profiling 改動後） | exit 0；1 passed／0 failed／0 skipped |
| Playwright `--list`，p-perf 桌機／mobile-pixel 各一次 | exit 0；各列出 5 案；沒有啟動瀏覽器或當成 5 passed |
| `git diff --check` | exit 0 |

尚未執行 Docker、真 PG／RLS／GoTrue／PostgREST／Storage／Realtime、3200 App／瀏覽器／函式統計、build 或 mock browser。沒有真庫 raw CSV、效能 median/max、截圖或成功 rollback 證據；不能沿用舊提案 PGlite 數字。完整 DB 套件仍走原 manifest；只有新增案例實際套 reviewed SQL，報告沒有把兩者混算。

協調者請依 [RUNBOOK.md](RUNBOOK.md) 的順序執行：preflight→up p→seed→原版 bench／browser／profile→apply→bench→rollback→verify／bench→再 apply→bench→correctness／回歸→保存 snapshots→teardown。精確 `LOCAL_SUITE`：`p-perf`、`import`、`ai-candidates`；腳本 `correct-real.mjs`、`verify-import.mjs --layer p`、`verify-api.mjs --layer p`、`verify-concurrency.mjs --layer p`、獨立 `test-db-real.mjs`。profile 使用精確 p 容器既有 socket 管理員，未確認可連線，若不符直接拒絕；不提高 authenticated 8s timeout 或授予角色權限。

A08 原封不動的 11 筆固定為既有重疊 0%；內建十筆另保留一筆批內重複。沒有 identity 的同名地點只能是可能重複，不能為了非零「確定重複率」捏造 map ID；此契約缺口已記錄。每尺寸首輪+5暖機，寫入用等價 trip copy，預覽種子四版本共用。

本機提交：`8fa52b2`（保留 RLS 的 SQL／p 層）、`305c54c`（真庫量測與正確性工具）、`2a42dcc`（p socket profiling）。文件提交不改受測程式；所有 commit 均含指定 co-author。沒有 push／merge／rebase 或變更其他分支。

只操作記憶體 PGlite，沒有碰任何真 DB、3000 程式／程序或其他 worktree；沒有對 3000 做健康查詢。最後 `/mnt/d` 可用 **64,766,001,152 bytes（約 60.32 GiB）**，仍僅略高於既有 60 GiB 門檻；Windows Get-PSDrive 與 Docker 用量未知。映像預期與 C／CLI 3.8.0 共用（未查證，預估新增 0）；p volumes 約 0.5–2 GiB、WAL／反覆種子尖峰 1–3 GiB、App／測試額外 0.5–2 GiB，均為估算。保留預檢，不清理既有資料。
