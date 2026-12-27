# Phase 4A.2 交付位置

交付目錄：`/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/`。

先讀 RESULT.md；建議暫緩日常 C 升級。Reviewed SQL 的權限、資料與回復證據通過，但 200 筆 dev 診斷仍有波動／逾時，production 真匯入受環境檢查阻塞，逐列 RLS 沒有已驗證的修正。只有 owner 能決定是否授權 p-only guarded production 路徑、RLS 設計、典型 5–50 筆的 C 升級評估，以及釋放 Windows D 空間；本交付不給 GO。

ROUNDS.csv 保留全部 browser CSV 的 102 列（54 實測、48 排除佔位）；FAILURES.md 分列每輪首測／暖機、HTTP、median／max、成功／逾時／其他／未到達。50 筆重送 DB snapshot 相同、replay_diff=0；完整收據 equality 仍因首次 response 擷取 mojibake 失敗，未弱化斷言或補稱通過。

SQL_COVERAGE.md 已依 logs/test-db-real-reviewed.log 填真 PG17 247/247 與逐組 proofs；PGlite 原／reviewed 各 254/254 為 worker 紀錄。真 p correct-real 5/5、獨立 oracle 最終零差異、保留資料與收據的升級／p DB restart／精確 rollback 演練均有證據；首次 oracle Auth readiness 失敗仍保留。總通過數不代表所有案例都呼叫新版 read。

RESOURCES.md 列 D free 換算與採樣，最低觀測餘裕約 132 MiB；未 build，沒有 build 峰值。UPGRADE_ROLLBACK.md 明標 C 未執行，C guard 入口與私密備份還原驗證仍待另安排。VERSIONS.md 列每輪 SHA、固定 SQL 雜湊及 coordinator 現在的唯讀驗收命令；已完成真庫不需重跑。RECORDS_AND_4B.md 保留前輪手機第 2 輪重建、205 vs 169 與 Phase 4B 對照。

文件工作開始時分支 wt/p4a2-prod、HEAD 944e22f，基底 0e65c56；這次提交只新增本檔。未改 App／SQL／RPC／permissions／套件／環境檔，未讀憑證，未跑 Docker／build／Playwright／真庫，未碰 3000 或 B/C，未 push／merge／部署。p 由協調者拆除；C／B 完整、3000 仍 13d9d30、試用旅程 7 為協調者確認。
