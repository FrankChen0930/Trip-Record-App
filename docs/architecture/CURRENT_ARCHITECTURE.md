# 目前架構

日期：2026-12-24。依據目前 source、Phase 0 facts 與 [Audit §4–10](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_PROJECT_AUDIT.md)。描述實作現況；雲端 DB schema／RLS／grants 尚未現場驗證。

## 組成與資料流

```mermaid
flowchart LR
    UI["Browser: React UI / App Router"] --> Q["features api.ts + TanStack Query hooks"]
    UI <--> AUTH["Supabase Auth: Google / Magic Link"]
    Q <-->|"PostgREST: anon key / user JWT"| DB[("Remote Supabase Postgres")]
    DB --> RT["Realtime: itinerary / expenses / tickets"]
    RT --> Q
    Q --> COVER["Supabase Storage: trip-covers"]
    UI --> API["Next.js on Vercel: 7 Route Handlers"]
    API --> PLACES["Google Places / saved-list parser"]
    API -->|"trip existence / object reference"| DB
    API -->|"presign / delete"| R2[("Cloudflare R2")]
    API -->|"presigned URL"| UI
    UI -->|"direct PUT media + thumbnail"| R2
    R2 -->|"public URL GET"| UI
    UI --> MAP["Google Maps JS / Leaflet + OSM / OSRM"]
```

1. 業務 CRUD 主要由 browser 直接呼叫 Supabase；feature hooks 管 Query cache／mutation。`SpreadsheetImport` 仍直接寫表，是結構例外。
2. 登入後 `AuthBridge` 依 user_id → email → PIN 認領對應全站成員，再保存 `my_member_id` 至 localStorage。首頁與成員可見性在 client 過濾，不能構成授權。
3. 照片由 browser 壓縮並產生縮圖，向 `/api/photos/presign` 取 600 秒 PUT URL，直傳 R2 後寫入 `trip_photos`；顯示以公開 base URL 加 storage_path。DB 與物件沒有共同 transaction。刪除照片先刪 DB row，再盡力清理物件。
4. Places 由 server 代理；Maps JS 在 browser 載入。無 key 或失敗時 fallback 到 Leaflet／OSM；OSRM 僅估部分交通，地圖連線不等於導航路徑。
5. Query staleTime 30 秒、gcTime 5 分鐘、focus refetch 關閉；沒有持久離線 cache。Realtime 並非全表同步。

## 檔案責任與技術

| 位置 | 現況 |
|---|---|
| `app/` | 路由、頁面組裝、providers、7 個 API handlers；部分頁面仍很大 |
| `features/<feature>/api.ts`、hooks、components | Supabase CRUD、Query／mutation、feature UI；plan／itinerary 有重複 |
| `components/ui/`、`app/globals.css` | 共用 primitives、Tailwind 4、CSS tokens、sky／postcard／aurora |
| `lib/supabase/client.ts`、`server.ts` | browser singleton；server 為無 session anon client |
| `lib/apiGuard.ts` | Origin／Referer 檢查，沒有來源時拒絕；不是使用者驗證 |
| `stores/` | Zustand 已安裝及定義 store，但稽核未找到使用端 |
| `supabase/`、`scripts/`、`tests/` | Phase 0 本機 scaffold、隔離／備份工具、PGlite 與 mock E2E；不改產品安全行為 |

依 [package.json](../../package.json)：Next.js 16.1.6、React 19.2.3、TypeScript 5、TanStack Query 5、Supabase JS、R2 S3 SDK、Leaflet、dnd-kit、xlsx。本機 Node 24.19／npm 11.17；正式 Node 版本未知。

Places handlers 為 `search`、`nearby`、`details`、`hours`、`import-list`；照片 handlers 為 `presign`、`object`。沒有旅程 CRUD 的 server 業務 API、共用 server import service、Server Actions 或產品 MCP。開發用 Ruflo MCP 與產品功能分開看待。

## 邊界與限制

- 13 張 app tables 的本機模型見 [Schema](../database/SCHEMA.md)；正式定義未知，inferred baseline 只供本機重建。
- 文件記錄 RLS 關閉；應視為存在繞過 UI 讀寫資料的高風險，但不能宣稱已遠端測得實際 policies。7 支 API 只防來源借用，未驗 session／旅程權限。
- 旅程成員由 group 推導；wish_places 為全站共用。帳務與票券仍以暱稱文字作識別。
- hard-delete、跨表部分成功、R2 孤兒物件、公開照片 URL、缺少來源與匯入追蹤均仍存在。
- 沒有多國／時區／幣別結構、NAVER／Kakao、離線能力或產品 AI。Google／OSM fallback 仍需網路。
- mock browser 測試與 PGlite 不代表正式授權、Auth、Storage 或真機驗收；詳見 [Testing guide](../testing/TESTING_GUIDE.md)。

後續只列候選範圍於 [Roadmap](../roadmap/ROADMAP.md)；MCP 同 app 承載仍是 [ADR-0005 Proposed](../adr/ADR-0005-remote-mcp.md)。
