# 權限對照與回復

原始程式的三個包裝函式都是 SECURITY DEFINER、空 search_path。前輪真 p 的 owner 是 postgres、rolsuper=false、rolbypassrls=true；因此包裝函式內直接查表確實繞過 RLS。PGlite 原 owner 是 postgres、rolsuper=true、rolbypassrls=true，兩種環境不可混稱。

三個本體與呼叫鏈已逐項讀取。confirmation 呼叫 guard、read、preview、history 與 undo_preview；execute 呼叫 guard、read、apply／undo／undo_preview；undo_preview 直接讀 ledger 及 App 關聯。authenticated 沒有 private confirmations 或 ledger 權限，且其 formal-only itinerary 和 RPC-only plan 規則不同。直接改成 INVOKER 會失去功能；開放內部確認表給一般使用者會破壞隔離。因此保留 DEFINER，改用新受限角色。

| 項目 | 安裝前 PGlite 實測 | 安裝後 PGlite 實測 | 本輪真 PG17／p |
| --- | --- | --- | --- |
| 三個 4B.2 owner | postgres | ai_ops_p4b3_writer | 待協調者 |
| owner super／bypass／login | true／true／true | false／false／false | 待協調者 |
| owner INHERIT 屬性 | true | false | 待協調者 |
| 專用 membership | 無 | 僅 app_import_adapter，INHERIT=true、SET=false | 待協調者 |
| 三個函式本體／search_path | 原本體／空 | 本體完全相同／空 | 待協調者 |
| 三個函式 EXECUTE | authenticated，無 PUBLIC／anon | 相同 | 待協調者 |
| 新草案函式 EXECUTE | 不存在 | authenticated，無 PUBLIC／anon | 待協調者 |
| 一般使用者讀確認表 | false | 兩張都 false | 待協調者 |
| App 表 owner | postgres | postgres，無新角色擁有的 App 表 | 待協調者 |
| App policies／RLS flags | 原值 | 完全相同 | 待協調者 |
| 原 import functions／owner／ACL | 原值 | 完全相同 | 待協調者 |
| 回復後 | — | 定義、owner、ACL、schema／物件授權及 policy 精確回復 | 待協調者 |

新角色為 NOLOGIN、NOSUPERUSER、NOBYPASSRLS、NOINHERIT；沒有 CREATEDB、CREATEROLE 或 REPLICATION。它只透過 PG17 的單一 membership `INHERIT=true` 取得現有受限 `app_import_adapter` 權限，不能 SET 成該角色。migration 先檢查 adapter 無登入、無 super／bypass、沒有任何父角色、也不是 public 表 owner，否則整筆拒絕。給安裝者的新角色 membership 是相反方向，不會讓新角色繼承 postgres。所有建立、授權與移交 owner 都在同一交易。

沿用 adapter 的既有 `import_adapter` policy，以當下 JWT 的 app_import.allowed 做旅程條件；recycle_visible 也套用到 adapter。這不是 authenticated formal-only 規則的別名，而是已存在的內部匯入權限。新角色無表 owner／bypass，所以直接查 App 表會執行這些 RLS。測試以已撤權的 actor SET ROLE 新角色，直接 SELECT 候選與方案皆為 0，另驗合法新增／撤銷和跨旅程／未授權拒絕。

新增直接 grants 僅包含新角色的 public／ai_ops schema USAGE、兩張 private confirmation 表 SELECT/INSERT/UPDATE，以及既有 app_destinations_read EXECUTE。新角色的 public CREATE 只存在於交易內 ALTER OWNER 階段，提交前撤回。IDENTITY sequence 無需額外 grant，避免無謂權限及 NULL ACL 被展開。一般 authenticated 及 anon 沒有新 private schema/table 權限。

呼叫鏈仍包含既有 SECURITY DEFINER：guard／uid 由原 owner 執行；guard 的高權限限於鎖父列、membership/state 及檢查 JWT／權限，不把資料投影回 caller。read／prepare／preview／history／apply／undo 仍由既有 app_import_adapter 執行，使用既有 RLS。app_destinations_read 保留原 owner 與內部權限檢查。本輪不以「policy 沒變」代替這份逐層說明，也沒有重寫舊 helper。完整 owner／ACL／角色／表 owner／RLS／policy 查詢由 draft-sql apply/status 與 draft-audit 輸出。

離線證據為 owner 交接目錄的 `pglite-permissions.json`。它保存 before/after、完整呼叫鏈及 rollbackExact；不是 PG17 或真 Supabase Auth 證據。真 p 需保存 4B.2 apply/status 和 4B.3 apply/status/rollback 的輸出；獨立 PG17 runner 的雙 backend 測試與 p 的真登入示範分開判定。

精確 rollback 使用安裝當下保存的 pg_get_functiondef、owner 和 ACL，不寫死 postgres。先還原三個函式與 grants，再刪專用 RPC/schema，DROP OWNED 清除新角色 grants，最後 DROP ROLE。它保留舊確認表、所有 App 業務資料及 app_import ledger；移除新草案確認紀錄。回復後舊候選／撤銷仍可操作，已建立草案資料與收據仍留存。回復指令與順序見 COORDINATOR_COMMANDS.md；回復失敗須保留 p，不拆庫。
