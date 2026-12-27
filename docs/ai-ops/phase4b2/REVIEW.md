# 獨立審查與保留的失敗

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

本次整合審查針對 ed40d2d：完整操作集合、文件工作樹、owner 屬性及 fixture 管理金鑰說明均在本輪處理；新增回歸與精確檢查見 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)。草案阻擋仍保留。以下是 4B.2 來源分支的先前審查與失敗摘要，不是本次獨立複審。

## 來源分支審查證據

使用 requesting-code-review 技能的獨立唯讀 reviewer，三次檢視工作樹；未代跑測試或真 p。

| 發現 | 修正及驗證 |
| --- | --- |
| 未成功確認刷新卻重用 ID，舊 UI 事件可能確認新 body | body 不改寫；刷新核發新 ID、舊確認失效；PGlite 驗證舊 confirm 失敗、新 ID 未確認不能執行 |
| 一般 ImportService 允許 fill，超出只新增候選 | App 拒絕選取既有非 duplicate 目標；SQL 拒絕非 add/candidate/place_ref，updatedIds 非空整筆回復；去重／人工編輯／直接 RPC fill 拒絕測試 |
| 同真 p 重跑示範會遇到留下的餐廳／混合候選重名 | 重用唯一合成餐廳，保留的混合項目名稱含本輪唯一識別；同 fixture 連跑兩次驗證 |
| 任意確認 body 與保存的 preview 可能不一致 | SQL 核對 content/scope/identity/selection 與逐筆候選 payload；raw authenticated 錯綁測試 |

最終 reviewer 未再發現重要安全問題；這是靜態審查，不代表真 p、PG17 並行或核心草案通過。

本輪原始失敗 log 沒有被成功重跑覆蓋，仍在 /tmp/p4b2-*。必要摘要如下，交接不附完整 synthetic preview/private sentinel payload：

| 原始紀錄 | 原因／後續 |
| --- | --- |
| /tmp/p4b2-db-write.log | Node strip-only 不支援 parameter property；改成明確欄位與 constructor，未改斷言 |
| /tmp/p4b2-db-write-2.log | 測試 PostgREST adapter 以 positional args 將省略 p_id 的 body 誤送 uuid；改用已驗證參數名呼叫，不改真 adapter |
| /tmp/p4b2-db-write-4.log | 新回歸試圖把 NOT NULL category 設 NULL，fixture 建置失敗；改測既有候選人工名稱變動。另有 raw authenticated fill 拒絕斷言 |
| /tmp/p4b2-scripts-final-1.log | 266 pass／1 fail；新增 SQL binding 內 alias c 與 PL/pgSQL 紀錄變數同名；改 candidate_item，完整 scripts 重跑通過 |
| 首次 git add/commit | 工作樹 index 存在共用 .git/worktrees，sandbox 唯讀。自動審查允許僅此 worktree metadata 的 git add/commit 後成功，沒有改其他 checkout |

沒有刪測試、降斷言、延長 8 秒、改角色／舊 grant 或停用重授權。沒有自動審核拒絕未完成的動作。所有真庫／Docker 步驟仍未執行，由協調者負責。
