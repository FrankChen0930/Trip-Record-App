# ADR-0002：分層 dev／test 隔離

- 日期：2026-12-24
- Status：Accepted
- 證據：Phase 0 facts 與既有隔離工具／測試報告。

## Context

舊本機 dev 可能自動載入正式 dotenv。直接以正式服務 smoke test 會造成資料與費用風險；目前沒有 Docker，不能宣稱已有完整本機 Supabase。

## Decision

採三層：Docker local Supabase 作完整本機整合目標（pending）；PGlite 作離線 schema／合成資料測試；mock-backend Playwright 作 UI／payload 基線。互動 dev 使用 `npm run dev:isolated`。reset／seed／restore fail closed 且僅限 local；不讀取真實 dotenv。E2E 使用暫存 snapshot 與外部請求攔截。

## Consequences

PGlite 不模擬完整 Auth／Storage／RLS；mock 不保證持久化或授權；Chromium mobile emulation 不等於 iOS／Android 實機。Docker 與 local-only Auth key 準備好前，整合仍為 Blocked。isolated dev wrapper 不是 network sandbox。

契約與限制以 [ENVIRONMENTS](../dev/ENVIRONMENTS.md)、[Testing guide](../testing/TESTING_GUIDE.md) 為準。
