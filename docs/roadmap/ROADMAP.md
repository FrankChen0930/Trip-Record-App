# Roadmap

日期：2026-12-24。七期順序與產品方向已由使用者確認；**Phase 1+ 的詳細設計、切分與驗收條件待使用者與 ChatGPT 確認**。本文件的目標期別是排序建議，不是實作授權或出發前交付承諾。

| Phase | 目標 | 範圍摘要 |
|---|---|---|
| 0 | 可復原、可隔離的開發基礎 | Git baseline／備份、雲端盤點、容量受控的 DB／媒體備份工具、inferred local schema、PGlite、mock browser baseline、文件治理 |
| 1 | 安全、權限、登入與專案健康 | 朋友圈／旅程隔離、server authorization、登入與成員綁定、依賴／lint、錯誤處理與必要小幅 UI 修正；具體權限設計待定 |
| 2 | 資料模型與跨國基礎 | shared Place／來源管理、多國與時區、住宿／航班／交通資料需求、成員與帳務識別；schema 細節待定 |
| 3 | 共用匯入服務與 JSON import | 結構化輸入、預覽審核、批次結果、去重／重試與一致性需求；契約待定 |
| 4 | MCP server 與 ChatGPT | 帳號可用性、外部授權、Remote MCP、研究後批次資料與初始日程；同 app hosting 仍為 Proposed |
| 5 | 跨境與旅途功能 | 多幣別／匯率、NAVER／Kakao、離線唯讀、住宿／航班／交通等旅遊功能；範圍與優先序待定 |
| 6 | 整合與實際驗收 | 真實服務、手機／WebKit、多人協作、備份還原與旅途情境；2027 年 1 月中旬韓國旅程作首次實用驗證 |

各期依 [Phase process](../phases/README.md) 留下實際結果與 completion report，狀態只更新至 [Progress](../phases/PROGRESS.md)。保留目前 UI 與互動；局部調整、免費方案優先、沿用既有 stack、不重寫。

## Phase 1 candidate backlog — 待使用者與 ChatGPT 確認

按風險與依賴排序的建議；引用 [問題登記](../KNOWN_ISSUES.md) 的穩定 ID。Severity（P0–P3）與 roadmap phase 不相等。

| 建議順序 | 候選工作／先決條件 | 問題 ID |
|---|---|---|
| 1 | 先完成正式盤點、verified schema 與 DB／R2／Storage 備份還原證據；解決 Docker、pg_dump／專用 credentials 與容量邊界 | P0-2、P1-7、P2-9、KI-N2、KI-N3、KI-N4、KI-N6 |
| 2 | 與使用者定義朋友圈／旅程權限、登入／綁定、admin 與無群組旅程規則；審查取代舊 p2b 的安全切換與 rollback | P0-1、P1-1 |
| 3 | server session／旅程授權、presign 檔案限制／rate limit、照片公開 URL 隱私取捨 | P1-2、P1-8 |
| 4 | 逐條評估與修補 audit 依賴公告；釐清產品與 tooling lint 範圍、Node／env／CI 門檻 | P1-5、P2-1、P2-10 |
| 5 | 個人 memo、資料錯誤顯示、日記待存內容與跨表失敗情境；只針對必要邊界修正，後續一致性設計另定 | P2-2、P2-5、P2-6、P2-7、P2-8 |
| 6 | 照片操作列與手機首頁選單的小修、真實 OAuth／Maps／手機回歸計畫 | P1-6、P2-4、KI-N1、KI-N5 |
| 7 | 決定行前多幣別、離線、韓國地圖與過期營業時間的最低可用做法；主要功能留 Phase 2／5／6 | P1-3、P1-4、P2-3 |
| 8 | 分頁與大相簿、結清註解、非官方匯入與大型頁面維護；避免為整理而擴成重寫 | P2-11、P3-1、P3-3、P3-4 |
| 9 | 維持文件、決策與檢查結果一致；舊文件標明歷史，禁止把 expected failures 當成功結案 | P3-2 |

MCP／JSON／Place 是後續方向，不在本次治理任務實作。候選研究見 [MCP report](../research/MCP_FEASIBILITY_2026-12-24.md)；provider、版本、grant、batch schema 與 commit 流程尚未定案。
