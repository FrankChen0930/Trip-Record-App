# 整合修正與驗證紀錄

工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`，分支 `wt/p4bc-int`，修正基準 `ed40d2d`。本次受測程式提交 `2874700df6bf0fdfa086c34db67c909a457841a1`；文件提交在其後，未再修改程式。所有操作只在本工作樹，沒有 push、merge 或 rebase。

## 本次修正

- 人工 confirm 時從已保存的 preview.items、confirmableRefs 與 selection 推導完整有效操作，保存於 effective_operations；DUPLICATE 不寫入。
- execute 要求完整操作物件及筆數相同，忽略順序但保留重複次數；漏項、重複、額外項目均拒絕，不消耗確認。原 add-only、place_ref、re-auth、版本、到期、完整收據重送及 undo 保護保留。
- write-sql 的 apply/status 列出 owner、rolsuper、rolbypassrls，非 postgres owner 若有 BYPASSRLS 即拒絕；沒有改角色或既有 grants。
- 兩份 runbook 共用 [同一份新 p 命令](COORDINATOR_COMMANDS.md)，全部指向本工作樹與分支；來源版本結果另列。
- source-p 的 resumeActor 在 fixture 準備使用管理金鑰核對合成帳號、重設隨機密碼，再建立真 Auth session；工具讀取使用 caller JWT／requireMember／caller RLS。fixture 控制有管理 SQL，此行為未改，不稱整條啟動流程不用管理權限。

只改本輪 test-only phase4b2 migration；apply SHA-256 與函式 MD5 已更新於 perf-only.json。rollback 原文及 SHA-256 不變：它刪除整張新確認表，因此會一併移除 effective_operations 及自有 sequence；沒有新增需要另外 DROP 的函式。既有 A/B SQL、policy、permission functions、roles、grants、env、packages 與日常 manifests 未改。

## 本次離線檢查

所有命令 exit 0；unit／scripts／DB 都是 0 fail、0 skipped、0 cancelled。原始 log 在 `/tmp/p4bc-fix-*`，不附完整合成收據或私人 canary。

| 精確命令 | 結果 | 原始 log |
| --- | --- | --- |
| `npm run typecheck` | 無診斷 | /tmp/p4bc-fix-typecheck.log |
| `npx --no-install eslint scripts/ai-ops/write-sql.mjs scripts/ai-ops/write-sql.test.mjs tests/db/ai-ops-write.test.mjs` | 0 errors、0 warnings | /tmp/p4bc-fix-eslint-final.log |
| `npm test` | 817 pass | /tmp/p4bc-fix-unit.log |
| `npm run test:scripts` | 276 pass | /tmp/p4bc-fix-scripts.log |
| `env -u DB_TEST_URL npm run test:db` | PGlite 281 pass；不連 PG17 或真庫 | /tmp/p4bc-fix-db.log |
| `NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/write-demo.mjs --layer mock` | 通過支援操作示範；核心草案仍未完成 | /tmp/p4bc-fix-write-demo.log |
| `NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-gateway/demo.mjs --source mock` | HTTP／SDK MCP 同源、即時改名、五操作、撤權及埠釋放通過 | /tmp/p4bc-fix-gateway-demo.log |
| `git diff --check`；staged diff check | exit 0 | 本輪終端 |
| 文件 Bash 區塊逐段 `bash -n`、相對連結及命令工作樹／分支核對 | 12 區塊語法通過；相對連結存在；沒有其他工作樹或來源分支命令 | 本輪終端 |

新增四項 DB 回歸：漏項、同筆數重複項、額外項目，以及同批選中 DUPLICATE 的合法去重。前三項會拒絕、不新增候選、result 仍為 null，之後完整輸入可使用原確認成功；去重只保存 one／three 兩個有效操作，two 不寫入，重送收據相同。完整 DB suite 另保留零選取、既有候選去重、過期、換帳號、撤權、版本、完整 receipt-only 變動、undo 保護與 rollback。

寫入 mock：候選 4→7→7→4，混合批移除 2／保護 1（voted），最後 5，resendFullReceiptEqual=true、officialPlanDiff=0；B=null、coreDemoComplete=false。gateway mock 兩端讀到同一 tripId 與短碼，改名即時可見；個別撤權回 INVALID_SESSION、另一端仍可讀；移除旅程資格後兩端 FORBIDDEN，最後確認埠已釋放。這些是本機 mock，不是外部平台通過。

Node 既有 MODULE_TYPELESS_PACKAGE_JSON warning 保留，未改 package module 型別。沒有刪測試、延長 authenticated 8 秒、修改既有斷言或安裝套件。

## 新函式 owner 的實測證據

PGlite 的 tests/db/ai-ops-write.test.mjs 查詢 pg_proc／pg_roles，三個函式均為：

| 函式 | owner | rolsuper | rolbypassrls |
| --- | --- | --- | --- |
| ai_ops_p4b2_confirmation | postgres | true | true |
| ai_ops_p4b2_execute | postgres | true | true |
| ai_ops_p4b2_undo_preview | postgres | true | true |

這只證明本次 PGlite 的 owner 屬性；它是高權限 owner，**沒有證明最小權限**。真 p 本次尚未執行，協調者需保留新 apply/status 的輸出，不能推定與 PGlite 相同。日常接入前仍需另外審查低權限設計。

## 修正前的整合證據

使用者提供的協調者結果，受測 `ed40d2d`：真 p 的寫入邊界、支援操作 suite、寫入 demo 候選 5→8→8→5、混合撤回 2 筆／保護 1 筆 voted、officialPlanDiff=0；gateway demo 兩次；唯讀回歸 9/9。離線 unit 817、scripts 275、PGlite 277。本 worker 未獨立重跑那次真 p，也不將該結果當成本次 SQL 修正已通過。

## 來源分支證據

[4B.2 來源 RESULT](../phase4b2/RESULT.md) 與 [4C.0 來源 RESULT](RESULT.md) 保留當時版本、測試數字、未驗證及空間讀值。來源 branch/SHA 的對應在 [VERSIONS.md](VERSIONS.md)。它們不是本次受測 SHA，也不提供其他工作樹的操作命令。

## 本次尚未驗證

新 SQL 在真 p／Supabase Auth／PostgREST／PG17 的執行、並行與 rollback，以及真 p owner 屬性，均待協調者按 COORDINATOR_COMMANDS.md 用新 p 重驗。PGlite 並行 promise 不代表 PG17 雙 backend 鎖競爭。

create_plan_draft 保持 DRAFT_IMPORT_UNSUPPORTED，完整四站草案核心流程未完成；gateway 草案是預置樣本。真 OAuth、持久外部 grant、ChatGPT／Sites、Claude、HTTPS 部署、正式 build、瀏覽器／Playwright、日常 C 升級及備份還原均未驗證。真 MCP 仍拒絕 MCP_GRANT_REQUIRED，外部寫入仍 WRITE_TOOLS_DISABLED。

本 worker 未執行 Docker、Supabase CLI、真 p、B/C、3000、外部模型或遠端端點；未讀 env 或 credentials，沒有安裝套件或 build。mock demo 清理自身 listener；沒有本 worker 建立的真 p 待清理。
