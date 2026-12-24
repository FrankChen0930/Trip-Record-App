# ADR-0001：保留目前 stack 與互動

- 日期：2026-12-24
- Status：Accepted
- 決策來源：使用者確認的產品方向。

## Context

產品供多個朋友圈私用，已有旅行規劃、記帳、相簿與共同編輯能力；2027 年 1 月中旬韓國行作首次實際驗證。安全與資料模型尚有缺口，但不需要重寫產品。

## Decision

保留 Next.js／React／TypeScript／Supabase／Cloudflare R2／Vercel。保留現有 UI 與互動，只做局部調整，優先沿用免費方案與 `app/`／`features/`／`components/ui/` 結構。沒有公開註冊或商業化目標。

## Consequences

後續以漸進改進處理隔離、授權、資料與匯入問題；既有免費方案仍須確認額度與可用性。這項決策不批准部署、production migration 或任何 Phase 1+ 的詳細設計。

現況見 [Architecture](../architecture/CURRENT_ARCHITECTURE.md)，計畫見 [Roadmap](../roadmap/ROADMAP.md)。
