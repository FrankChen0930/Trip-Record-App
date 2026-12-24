判定：**目前不宜將 batch A 標記為「可交 Owner 執行隔離驗收」**。R6 前五項的原始問題已有實際修正，但新增的 legacy 開關可繞過新旅程的私密資料限制，應先修正。此結論針對本機草稿驗收門檻，未評估或授權正式上線。

審查版本為 `feat/korea-upgrade-phase-1`、`cb74c84`。`npm run test:db` **63/63 通過，exit 0**；另外以純記憶體 PGlite 檢查下述邊界。未修改檔案、載入真實環境憑證或存取遠端服務。

**新增 High：主辦人可以把新旅程變成 legacy，開放其他成員的私人資料。** [開關 RPC:427](../../../supabase/phase1/20261226000100_phase1_membership.sql:427) 允許主辦人或 Owner 任意設定 `p_enabled=true`，未要求旅程具備首次遷移資格。雖然 [編輯權判斷:107](../../../supabase/phase1/20261226000100_phase1_membership.sql:107) 對「相容旁觀者」檢查固定快照，明確同行者本來就通過編輯權判斷；[資料政策:370](../../../supabase/phase1/20261226000100_phase1_membership.sql:370) 隨後只靠 legacy 旗標開放日記、票券狀態、支出寫入，以及其他人的 memo。相片更新／刪除也受同一旗標控制。

補充檢查確認：一趟快照筆數為零的新旅程，非 Owner 主辦人開啟 legacy 後，另一位同行者可讀的私人 memo 從零筆變成一筆；日記也從拒絕變成可讀。因此問題不只是文件或缺少測試，而是實際授權擴張。建議一般 RPC 僅允許關閉 legacy；若必須重新開啟，應另以不可由 client 修改的遷移資格限制旅程，並避免用單一旗標解除所有敏感資料限制。補上新旅程不得啟用，以及其他成員私人 memo 持續拒絕的回歸測試。

**新增 Low：維護鎖沒有封鎖 sequences。** [Rollback:19](../../../supabase/phase1/20261226000100_phase1_membership.rollback.sql:19) 的物件迴圈排除 `relkind='S'`，也沒有另外保存／撤銷 sequence ACL；而 [既有 hotfix:86](../../../supabase/hotfix/20261225000100_hotfix_rls.sql:86) 允許必要應用程式 sequences 保留 authenticated USAGE。合成 sequence 檢查確認 rollback 後 USAGE 仍為 true，具備該資料庫角色的 session 仍可推進序號。此次 fixture 的 public sequences 原本為零，因此既有 63 項測試沒有涵蓋此情境。這不直接開放資料列，但維護狀態並非完全不可變。建議保存並撤銷 sequence ACL，解鎖時只還原原有權限。

R6 第 1 項，**原 High 綁定提權已修正**。[建立／接受共用檢查:147](../../../supabase/phase1/20261226000100_phase1_membership.sql:147) 同時檢查目標全部群組管理角色，以及邀請建立者目前是否為 active、已綁定的 Owner；接受時於成員鎖內重查。[任命檢查:317](../../../supabase/phase1/20261226000100_phase1_membership.sql:317) 也拒絕任命未綁定成員。非 Owner 可以傳入布林參數，但該值不構成 Owner 權限；補充檢查明傳 `true` 綁定高權限身分仍被拒絕。未發現此參數可單獨提權。

R6 第 2 項，**原 High「後入群者自動繼承歷史權限」已修正，但開關產生上述新 High**。[快照建立:40](../../../supabase/phase1/20261226000100_phase1_membership.sql:40) 僅首次依旅程群組與當時成員關係填入；包含未綁定成員，沒有推測同行，也不會於重套用時擴充。快照無 client grants、已啟用 RLS，沒有 client 寫入 RPC，不能自行插入。相容權限同時要求 active、目前仍在群組、非 private、旗標及快照。明確主辦人／同行則走獨立授權，因此關閉 legacy 或移除群組關係，不會撤銷明確同行權；單獨移除同行也不會消除仍有效的相容快照權。

R6 第 3 項，**原 High「rollback 恢復失效授權」在已知表、RPC 與受保護媒體範圍內已修正**。[Rollback:18](../../../supabase/phase1/20261226000100_phase1_membership.rollback.sql:18) 撤銷表／欄位 ACL 與全部 public 函式 EXECUTE，並安裝 restrictive 維護政策；補充檢查確認 authenticated 可執行的 public 函式數為零。資料表、快照與停權狀態均保留。[解鎖:4](../../../supabase/phase1/maintenance_unlock.sql:4) 強制先重套用 Phase 1，僅回放保存的 authenticated grants，保留 anon 撤權與媒體 fence。在現有 fixture 中，完整 rollback → reapply → unlock 前後的 public 表、欄位與函式 ACL 完全一致；停權與 private 拒絕測試也通過。上述 sequence 缺口仍待補齊。Storage 的 trip-covers／trip-photos fence 保留；這不是其他 buckets、既有簽名 URL 或 R2 的全面封鎖證明。

R6 第 4 項，**原 Medium 私人旅程 ID 洩漏已修正**。[移除成員 RPC:333](../../../supabase/phase1/20261226000100_phase1_membership.sql:333) 對回傳 ID 套用呼叫者的 `app_can_read_trip`，提示固定出現且不含隱藏旅程數量。回歸測試確認未同行管理員拿不到 private ID。

R6 第 5 項，**原 Medium 新申請者不可辨識已修正**。[名稱來源:239](../../../supabase/phase1/20261226000100_phase1_membership.sql:239) 僅查詢 verified Google identity，沒有讀取其他 provider 或 `raw_user_meta_data`；名稱 trim 後限制 100 字，無名稱時不退回完整 email。[審核 RPC:413](../../../supabase/phase1/20261226000100_phase1_membership.sql:413) 先確認審核權，再回傳名稱快照與遮罩信箱。Google 顯示名稱仍是使用者可選擇的標籤，不能視為實名證明。現有 SQL／typed API 回傳文字，未發現 HTML 解譯；控制字元及未來 UI 的文字呈現仍宜納入驗收。

R6 第 6 項，**Info 真正並行驗證仍未完成**。[演練腳本:43](../../../scripts/drill/concurrency-invite.sh:43) 已提供雙 session 的接受、批准、撤銷與到期交錯情境，但本次未執行。PGlite 測試成功不能替代 PostgreSQL 多 session 爭鎖驗證。

未發現 Critical。建議先修正新旅程 legacy 啟用的 High，並補齊 sequence 維護鎖，再交 Owner 執行合成資料的隔離驗收；真正並行與正式環境 schema／ACL 核對仍是獨立待辦。

## R7 disposition（2026-12-25，implementation worker）

原審查內容完整保留；以下僅記錄本機修正與驗證，不取代獨立 re-review 或授權 Owner 套用正式 SQL。

- **High 已修正（本機）**：一般 `app_set_legacy_group_edit` 只接受 false，包含 Owner 在內皆不得以 true／NULL 啟用。`trips.legacy_eligible` 只於首次遷移固定，無 client INSERT/UPDATE grant，所有 RPC 均不修改；reapply 不擴張資格。重新開啟僅留給人類 Owner 另行核准、檢查資格與記錄原因的受控 SQL 維護，無 client 啟用入口。新旅程無法取得相容資格。
- **私人資料邊界已收窄**：memo 固定限本人，NULL 作者亦拒絕；journal、票券與私人訂房缺可靠本人／grant，所有旅程先拒絕；raw itinerary 限 activity、bucket 限 attraction，避免票券／未知筆記與訂房細節跟著 legacy 開放。固定快照成員的一般共用行程、景點、歷史帳務、相簿共編保留。activity／attraction 的 trip-level 共用 note 並非私人筆記模型，正式內容分類仍未核實。全部九張表逐表決策見 [MEMBERSHIP_INVITATIONS](MEMBERSHIP_INVITATIONS.md) 的 R7 處置，依規格 §1.2／§2.1／§7.2。
- **Low 已修正（本機）**：rollback 保存 authenticated sequence USAGE／SELECT／UPDATE 及 grant option，再撤銷 PUBLIC／anon／authenticated；涵蓋 public 與 public 表 default／ownership 所依賴的跨 schema sequences。unlock 重播原有 grants，沒有原權限者仍拒絕；合成 fixture 比對還原後 ACL，並驗證維護期間 nextval／setval／SELECT 均拒絕。
- **回歸證據**：先失敗再修正；R6 原「legacy 票券可讀」斷言依本次明確私人資料要求改為拒絕，保留其快照／後入群／撤權／共用帳務檢查；未跳過、刪除或放寬測試。原三項新增回歸連同既有測試共 25 項，完整 DB suite 為 66 項。

變更：`supabase/phase1/20261226000100_phase1_membership.sql`、同名 `.rollback.sql`、`supabase/phase1/maintenance_unlock.sql`、`tests/db/phase1-membership.test.mjs`、本文件、`MEMBERSHIP_INVITATIONS.md`、`MIGRATION_DESIGN.md`。全部未提交，未讀取真實環境檔／憑證、未連線正式服務、未執行正式 migration 或更動 Data API。

最終指定檢查：`npm run typecheck` exit 0；`npx eslint tests/db/phase1-membership.test.mjs` exit 0；`npm test` 46/46 exit 0；`npm run test:db` 66/66 exit 0；`npm run test:scripts` 原沙箱 65/69 exit 1（合成子程序重現 EPERM），獲准提升沙箱權限後以相同指令 69/69 exit 0；`git diff --check` exit 0。首次 RED 與診斷詳見 [實際紀錄](MEMBERSHIP_INVITATIONS.md)。`npm test`／DB suite 曾因等待狀態誤判短暫重疊，均正常結束；後續 suite 單獨執行。無 e2e／build。

**Open**：真正多 session PostgreSQL 驗證、production schema／ACL 與內容分類、可靠 journal/ticket/booking 作者／grant、媒體／Realtime／快取撤權與人類歷史回填仍待完成；本次未宣稱 production 安全或整個 Phase 1 完成。請協調者針對本次 diff 獨立再審。
