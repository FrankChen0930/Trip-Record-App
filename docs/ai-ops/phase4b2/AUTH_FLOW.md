# App 內部確認流程

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

此文件先於實作。依據：`lib/import/service.ts`、`lib/import/supabase.ts`、phase3 import adapter、phase4 review fixes。未讀環境檔，未啟動真庫。

既有 preview 的 SHA-256 綁定 actor、request（含 trip、requestId、全部內容）、snapshot、分類及 atomic。`app_import_prepare` 用 caller JWT 檢查 actor、trip、完整最新 snapshot，保存在 `app_import.previews`，一小時有效；apply 再比對完整 body、版本、權限及已成功批次。requestId 唯一鍵是 Auth user＋trip＋requestId。完整 receipt 包含 digest、pending、createdIds、committed、原文、來源和 appliedHashes；重送不可修改它。

**結論：不能只拿 preview hash 當授權。** prepare 是預覽，不表示使用者同意；selection、具體操作和確認時點沒有保存，undo 也沒有純讀 preview RPC。因此新增隔離測試用確認紀錄，僅建立新表／新函式／新物件 ACL，不變更既有 SQL、policy、角色或啟動清單。確認紀錄綁定 caller Auth user、member、trip、operation、內容、selection、完整既有 preview／undo 計畫、版本、requestId、期限及確認狀態。authorizationId 指向該紀錄；裸 ID 或 confirmed=true 均不授權。

App 或合成測試驅動先呼叫 prepare，顯示旅程、選取及變更，再**另外呼叫 confirm**。confirm 由 App 的使用者事件或明示的合成測試驅動觸發，AI 只供資料。執行入口每次 requireMember 並建立新的 context；caller JWT 的 app_import guard 在預覽、確認、執行、回傳前重查權限。真正 MCP 在任何解析前拒絕 MCP_GRANT_REQUIRED；既有對外 executeRead 對四個預留操作仍回 WRITE_TOOLS_DISABLED。沒有新增 route、MCP server、服務金鑰或模型連線。

候選沿 ImportService 和 caller JWT adapter，只有 selectedRefs 寫入。新確認執行函式鎖住紀錄，完整比對保存的 preview 和 selection，再呼叫既有 apply，同交易保存完整結果；成功後重送先重授權再讀原收據。replayed 在外層。未成功紀錄到期、版本或保護範圍改變必須重新預覽與確認。人工貼上仍預選零筆。

undo 的確認紀錄保存精確 batchId／receiptId（既有 receipt 沒有獨立 id，因此 receiptId 使用 batchId）、完整原 receipt 及僅含識別／安全理由的移除計畫。預覽只讀既有 changes 與受保護關係，不回私人內容／身分；執行先重算、比對，再呼叫既有 undo，結果不符即交易回復。已成功 undo 重送不再次刪除。

## 草案阻擋條件

既有 `trip_itinerary.candidate_id` 是同旅程外鍵，並非單純複製名稱；`app_import_undo` 的 placed 理由保護草案引用。故 A 被 B 引用時，不能硬湊候選回 N。

目前 import SQL `plan_draft` 由 DB 產生 id；同批 itinerary 只在省略 plan_id 時選取這份新草案。既有 resolve_ref 可用 preview 的 DUPLICATE.targetId 解析既有候選，但不能直接把任意既有 UUID 當 batch-local ref；Day 計算固定 date-start_date+1，沒有 day_zero。安全完成「新草案、既有候選、明確 planId、Day 0、整批交易」需要改既有 apply 或增加超出最小確認物件的寫入編排。本輪禁止改既有 SQL，因此 create_plan_draft 保持拒絕。不得用兩次獨立寫入、缺 planId、自動啟用方案或複製候選掩飾此缺口；核心 A→B→undo A 示範不能宣稱完成。

只在新 p 套 reviewed A → query B → 此測試確認物件。rollback 先刪此新物件，再 B → A，驗證指紋。這不是日常 C 起點回復或外部 grant。未授權確認紀錄、過期、切換帳號、撤權一律拒絕。未實跑的真 p 結果另列，不以 mock 代替。

## 獨立審查後的補強

獨立 reviewer 發現「刷新卻重用 ID」與「一般 import 可回填」兩項問題，已修正並加回歸。現在確認 body 不可變；未成功紀錄刷新／到期會核發新 ID 並令舊確認失效。add_candidates 在 App 拒絕選取既有目標的回填／衝突，SQL 只接受 candidate/add、拒絕 place_ref 及任何 updatedIds。SQL 另核對內容與既有 preview 的候選 payload、selection、scope 和 normalized identity 一致；不能用任意 JSON 另綁一份不同的 preview。

本輪新物件只有 private confirmations 表（含自有 identity sequence）、純讀 undo preview、confirmation prepare/read/confirm、確認後 execute wrapper。wrapper 沿用既有 apply/undo；舊函式／ACL／policy 指紋在同交易中核對不變。新函式的完整 prosrc MD5 和檔案 SHA-256 由 perf-only manifest 固定。這是測試物件的審查，不是日常 C 或外部 grant 的核准。

undo 執行時還會重新讀取保存批次的完整 receipt，比對確認時的完整物件；即使只有 receipt metadata／pending 改變而未影響 business snapshot，也回 RECONFIRM_REQUIRED。對此已加 receipt-only 變動、無刪除、重新核發 ID 後才可撤的回歸；獨立 reviewer 另檢視此補強，未發現重要問題。

## 本次完整集合修正

confirm 從保存的 preview.items、confirmableRefs 與 selection 推導有效 candidate/add 操作，存入 effective_operations；DUPLICATE 不列入。execute 比對 preview、完整操作物件與集合筆數，忽略順序但保留重複次數，因此漏項、重複項、額外項目均回 CONFIRMATION_SCOPE_CHANGED，不保存結果或消耗確認。零選取與合法去重仍可執行，原 re-auth/version/undo 及重送保護保留。

apply/status 會列出 owner、rolsuper、rolbypassrls。非 postgres owner 若有 BYPASSRLS 即拒絕；postgres 高權限仍如實記錄。這是實測權限證據，不是已證明最小權限，日常接入前仍需審查低權限設計。
