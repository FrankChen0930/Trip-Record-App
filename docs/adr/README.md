# Architecture Decision Records

ADR 保存決策狀態與理由。Accepted 不代表相關操作已完成；Proposed 不提供實作或 production 操作授權。變更已接受決策時新增 ADR 並註明 Superseded 關係，保留原始脈絡。

| ADR | 日期 | 狀態 | 主題 |
|---|---|---|---|
| [0001](ADR-0001-keep-current-stack.md) | 2026-12-24 | Accepted | 保留目前 stack 與 UI |
| [0002](ADR-0002-dev-test-isolation.md) | 2026-12-24 | Accepted | Local Supabase + PGlite + mock Playwright |
| [0003](ADR-0003-inferred-baseline.md) | 2026-12-24 | Accepted，待 verified dump 取代 | Inferred baseline 與 legacy SQL 分離 |
| [0004](ADR-0004-private-backups.md) | 2026-12-24 | Accepted | Repo 外、加密、有容量上限的備份 |
| [0005](ADR-0005-remote-mcp.md) | 2026-12-24 | Proposed | 同 Next.js app 的 Remote MCP 與 shared import service |
| [0006](ADR-0006-spreadsheet-parser.md) | 2026-12-24 | Accepted／Implemented | 官方 SheetJS 0.20.3，保留 XLSX／XLS／CSV |

產品與流程決策另見 [Human decision log](../decisions/HUMAN_DECISION_LOG.md)。Phase 1+ 設計仍由使用者與 ChatGPT 確認。
