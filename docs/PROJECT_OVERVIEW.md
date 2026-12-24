# 專案概覽

更新：2026-12-24。Trip Record App 是供數個朋友圈私下共同規劃與記錄旅行的 Web App。產品沒有公開註冊或商業化目標；GitHub repo 目前為 PUBLIC，產品私用不代表原始碼私有。

使用者已確認：朋友圈之間與旅程之間必須隔離，朋友可以共同規劃；保留目前 UI 與互動，只做局部 UI 調整。沿用 Next.js／React／TypeScript／Supabase／Cloudflare R2／Vercel，優先使用既有免費方案，不重寫。實際雲端方案與用量尚未查證，免費並非保證。

## 現有能力

- 旅程、群組與成員管理、Google／Email 登入及舊 PIN 認領橋接。
- 規劃看板與拖曳、每日時間軸、住宿卡、票券狀態、地點探索與備選池。
- CSV／Excel 行程匯入、Google Maps 公開清單解析。
- 單一幣別記帳分帳、筆記／待辦／日記、R2 相簿與影片。
- 三主題、頁面轉場、Google Maps 與 Leaflet／OSM fallback。

程式存在不等於正式服務已驗收。目前群組／角色限制主要在 client；文件記錄 RLS 停用，正式 grants／policies 尚未遠端盤點。尚未具備可靠的朋友圈／旅程安全隔離。沒有產品 MCP、通用 JSON import、Service Worker、離線讀取或多幣別。詳見 [目前架構](architecture/CURRENT_ARCHITECTURE.md) 與 [問題清單](KNOWN_ISSUES.md)。

## 後續方向與近期驗證

AI 協助行前研究、資料輸入與初始每日行程；使用者與朋友在 app 內微調。未來方向包括 Remote MCP、ChatGPT 研究後批次匯入、JSON import、共用 Place、來源管理、住宿／航班／交通、多國、多幣別、NAVER／Kakao Map、離線唯讀、備份／還原／soft-delete 與協作權限。這些是方向，尚未完成詳細設計或實作。

2027 年 1 月中旬韓國旅程是首次實際驗證目標，不代表全部未來功能都承諾在出發前完成。本輪 Phase 0 處理復原、隔離、備份與開發基礎；目前為部分完成，仍有 Docker、雲端盤點與真實備份阻礙。

各期範圍見 [Roadmap](roadmap/ROADMAP.md)，狀態見 [Progress](phases/PROGRESS.md)，已決事項與 OPEN 問題見 [Decision log](decisions/HUMAN_DECISION_LOG.md)。Phase 1+ 由使用者與 ChatGPT 逐期確認設計。
