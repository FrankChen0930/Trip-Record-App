# Phase 4B 交接入口

受測程式為 `wt/p4b-int` 的 `92d63bc`，基底 `8df2d74`。本次文件提交只新增本入口。

先讀 [一頁結果](/home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/RESULT.md)，再讀 [示範](/home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/DEMO.md)、[契約](/home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/CONTRACT.md)、[收據](/home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/RECEIPT.md)、[A/B 與五輪瀏覽器](/home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/AB.md)、[版本、檢查與協調者依序命令](/home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/VERSIONS.md)、[空間](/home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/SPACE.md)、[正式模式設計與成本](/home/frank/trip-record-handoffs/phase4b-read/run-20261228-0115/PROD_MODE_DESIGN.md)。這些是機主本機檔案，公開 repo 不保存其旅程證據；搬移時須連同交付目錄保留。

唯讀入口可在本機試用，真 p 新版九項驗收通過；摘要旅程 `timezone=null` 仍待本人接受或另案補安全摘要投影。四種操作與限制亦見 [repo 契約](../ai-ops/phase4b/CONTRACT.md)／[未來寫入契約](../ai-ops/phase4b/FUTURE_WRITES.md)。

收據已改從上游 bytes 擷取，50 筆 reviewed A 六次完整回歸通過。B 單次候選掃描令真 PG17 的 200 筆直接 read 中位約 1141→559 ms；B 的 200 筆開發模式瀏覽器 preview 暖機中位仍約 4.4–4.9 秒，最大約 5.4 秒。正式模式未量，不能據此核准日常 C。B SQL 未加入 startup／upgrade manifest。

p 已由協調者拆除；舊 RESEND_FIX 與仍假設 p 存在的 worker 命令不能直接沿用。若需重跑，使用交付 VERSIONS.md 的全新 p 順序，由協調者執行。真正 MCP 仍回 `MCP_GRANT_REQUIRED`，工具寫入未啟用；沒有外部 ChatGPT／Claude 連線、模型呼叫或遠端註冊。

本輪未升級日常 C、未 build、未驗正式產物效能／外部工具／實體手機。C 仍需專用升級入口、備份還原驗證與本人另行授權。未 push／merge／部署，沒有改 RLS、權限函式、角色、grants、reviewed SQL、套件或環境檔。
