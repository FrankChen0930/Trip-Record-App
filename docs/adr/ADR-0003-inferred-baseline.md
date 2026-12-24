# ADR-0003：本機 inferred baseline 與 legacy SQL 分離

- 日期：2026-12-24
- Status：Accepted；預期由 verified pg_dump baseline 的新 ADR supersede。

## Context

七張核心表沒有原始 DDL，歷史 p*.sql 不構成完整 migration chain。未取得 production schema dump；p2b 尚未核准且存在授權缺陷。

## Decision

以 `supabase/migrations/20261224000000_baseline_inferred.sql` 重建 13 張本機 app tables，標明 INFERRED、NOT VERIFIED、LOCAL ONLY。八份歷史 SQL byte-identical 移至 `supabase/legacy-migrations/`，保持唯讀、排除 replay。新 migration 使用 timestamp 名稱。

## Consequences

基線不是正式 schema、備份或授權邊界；未知的 defaults／nullability／FK 不得當作 production 事實。p2b 禁止原樣執行；p9 真實資料 rewrite 不進合成 seed。不得把 inferred baseline 推上正式 DB。

取得經授權的 dump 後比對並在隔離 local Supabase 驗證，再以新 ADR 記錄取代及 history reconciliation。步驟見 [Schema](../database/SCHEMA.md)。
