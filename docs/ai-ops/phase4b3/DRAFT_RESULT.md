# 副線 B 結果

已新增隔離的受限 owner 修正、專用原子草案交易、App 內部接線、權限 audit、四站示範及 PG17 雙 backend 測試。起點 `007241b`，工作樹 `my-trip-app-wt-4ab`、分支 `wt/p4b3-draft`。完整輸入／交易契約見 [CONTRACT.md](CONTRACT.md)，權限與回復見 [PERMISSIONS.md](PERMISSIONS.md)，新 p 全套指令見 [COORDINATOR_COMMANDS.md](COORDINATOR_COMMANDS.md)。

PGlite／mock 已實際建立全新「第三天｜雨天室內備案」，不是預置草案：Day 3 的 10:00 首爾工藝博物館、12:00 安國站周邊室內餐廳（店家待選）、14:00 東大門設計廣場、17:00 星空圖書館。重新建立 mock caller session 後，既有本機 HTTP 和官方 SDK MCP client 均從 list_drafts 找到 Receipt 的 draftId，get_itinerary 讀到 Receipt 的四個 stop ID；正式行程與 active plan 保持原值。

A 的三個候選因草案引用而全部保護，刪除 0、保護 3，未謊報刪除。list_activity 仍列本人 A，undoableCount=0、protectedCount=3。重載後草案四站與正式行程保持原值。獨立批次撤 3、混合撤 2／保護 1。另一趟新合成旅程撤草案本身成功；修改站點與 active plan 受保護。

三個 4B.2 本體不改，owner 轉給新角色；PGlite 實測 super/bypass/login 均 false，無 App 表 ownership，只繼承既有受限 import adapter。一般使用者仍不能讀寫確認表。撤權 actor 直接以新角色查 App 候選／方案皆 0 筆。原 App policy、舊 import functions／owner／ACL 的 snapshot 相同。完整 audit 的 rollbackExact=true；新 schema、role、函式及 grants 可移除，業務與 ledger 資料保留。

測試另覆蓋 Day 0 開／關、跨月、首末日、越界、重疊、同旅程／未回收參照、缺確認、同 ID 換內容、過期、版本、預覽後設定改變、確認後撤權、換帳號、未授權、無 active plan 不自動啟用、額滿、雙視窗、完整收據重送。注入第二站失敗時，plan、站點、batch、result、trip version 和資料完全回復。rollback 後原 add／undo 行為與原資料保留。

本輪真 p、Supabase Auth／PostgREST、PG17 owner／ACL 實測、雙 backend 鎖競爭及真登入後雙 client 示範均待協調者。PG17 測試在 PGlite 明確 skip，不能稱並行已驗。PG17 分支已寫出獨立 backend PID、pg_blocking_pids 等待證據、首次尚未提交時的同請求重送、兩人搶最後名額及唯一 ledger 檢查。協調者需按命令實跑後才判定。

外部／正式 MCP 的拒絕保持；這輪沒有外部 OAuth、Sites、Claude、部署、模型呼叫、build 或瀏覽器驗收。未讀 env／credentials，未安裝套件，未操作 Docker／Supabase CLI／真庫／3000／B/C，也未改任何既有 SQL 或日常 manifests。副線 A 在別的 worktree，本輪沒有碰 app/api、scripts/ai-gateway 或 ai_connect。

精確檢查結果、提交 SHA 和原始摘要存於 owner 交接的同名 DRAFT_RESULT.md／logs；本文件下方於最終檢查後填入本輪結果。

## 本輪提交與檢查

程式提交：`ad68d8d` — feat(ai-ops): isolate draft transactions and restrict confirmation owners。末行有指定 Co-Authored-By；文件提交接在其後。沒有 push／merge／rebase。

| 命令／項目 | 實際結果 |
| --- | --- |
| npm run typecheck | exit 0，無診斷 |
| npx --no-install tsc --noEmit -p scripts/ai-ops/tsconfig.json | exit 0，無診斷 |
| COORDINATOR_COMMANDS.md 列出的變更檔 ESLint | exit 0，0 errors／0 warnings |
| npm test | exit 0，819 pass，0 fail／skip／cancelled |
| npm run test:scripts | exit 0，278 pass，0 fail／skip／cancelled |
| env -u DB_TEST_URL npm run test:db | exit 0，PGlite 290 pass，0 fail，1 skip（PG17 專屬案例） |
| 最後新增斷言後，ai-ops-draft.test.mjs 定向重跑 | exit 0，9 pass，0 fail，1 skip；成功後過期重送、實際跨旅程候選也驗過 |
| draft-write.test.mjs 定向重跑 | exit 0，2 pass，0 fail／skip |
| draft-audit.mjs | exit 0；完整 call chain／schema/table ACL 對照，rollbackExact／oldFunctionsExact／policiesExact 均 true |
| draft-demo.mjs --layer mock | exit 0；coreDemoComplete=true，HTTP／MCP Receipt ID 相等、A 撤 0／保護 3、獨立撤 3、混合撤 2／保護 1、草案撤 2、正式行程差異 0 |
| git diff --check；文件 Bash 語法與連結 | exit 0 |

完整 suite 在最後補強到期／跨旅程斷言前執行；其後定向套件、audit、mock、typecheck、ESLint 均另跑，沒有把 PGlite skip 當 PG17 通過。首次 scripts 為 275 pass／1 fail（舊安裝缺新 RPC 時覆蓋原確認錯誤），修正後完整 278 pass。初次 audit 另找出不必要 sequence grant 令 NULL ACL 展開；移除後精確回復。原失敗 log 仍保留，交接附摘要，不用成功結果覆蓋歷史。

Git 最初因共用 worktree metadata 為唯讀而無法建 index.lock；自動審核允許只寫此分支的 Git metadata 後，本機提交成功。這不是測試遭 sandbox 阻擋，本輪測試沒有 EPERM／EROFS 限制。

migration SHA-256：`f5a579ac149b8a46cdc5ec2a169eaf2e67d9902d64e938457bfb64370ec48ae2`；rollback SHA-256：`118314fa4192128454256cd1e501f845a0e9eec6ded060e813629b117d00ebd1`。owner 目錄 sql/ 的副本與 repo 相同。下一步由協調者依序建新 p、收 owner/ACL 證據、跑既有 suite／新四站示範／PG17 雙 backend，然後反向回復與 teardown；本輪沒有需本人追加授權的外部操作。
