# Trip Record App

給數個朋友圈私用的旅行規劃與紀錄 Web App，支援共同規劃、每日行程、記帳分帳、筆記與相簿。保留目前 UI 與互動，沿用 Next.js 16／React 19／TypeScript／Supabase／Cloudflare R2／Vercel，優先使用既有免費方案。

目前進行 2026-12-24 啟動的 Phase 0：復原、環境隔離、備份與開發基礎。Git 備份已驗還原；Docker local Supabase、真實 DB／媒體備份與雲端盤點仍有阻礙。權限 rollout 未完成，正式 DB／RLS 尚未重新盤點；不能把現有群組畫面篩選當成安全隔離。

- [文件索引與閱讀順序](docs/README.md)
- [產品概覽](docs/PROJECT_OVERVIEW.md)、[目前架構](docs/architecture/CURRENT_ARCHITECTURE.md)、[已知問題](docs/KNOWN_ISSUES.md)
- [開發指南](docs/dev/DEVELOPMENT_GUIDE.md)、[測試指南](docs/testing/TESTING_GUIDE.md)
- [階段進度](docs/phases/PROGRESS.md)、[Roadmap](docs/roadmap/ROADMAP.md)、[Agent handoff](docs/handoff/AGENT_HANDOFF.md)
- [部署現況](docs/ops/DEPLOYMENT.md)、[備份與復原](docs/ops/BACKUP_AND_RECOVERY.md)

在 WSL 使用 `npm ci` 安裝，開發使用 `npm run dev:isolated`；先讀環境指南。不可直接套用歷史 p2b SQL、推送 inferred baseline 至正式 DB，或未經明確核准 push／deploy。公開 repo 不存 credentials、真實成員資料或備份。

歷史註記：原 v0.x README 的版本、儲存與 RLS 操作描述已過時；本頁已改為現況入口，歷史開發紀錄保留於 [STATUS](STATUS.md)。詳細 dependency 以 package.json 與 source 為準。
