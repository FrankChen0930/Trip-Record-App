# ADR-0005：同 Next.js app 的 Remote MCP 與 shared import service

- 日期：2026-12-24
- Status：**Proposed — 尚未決定**
- 來源：[MCP feasibility research](../research/MCP_FEASIBILITY_2026-12-24.md)。

## Context

使用者希望 ChatGPT 研究後批次輸入旅遊資料，再於 app 微調。目前沒有產品 MCP、可信任的 server 業務服務或通用 JSON import。現有 browser CRUD 不可直接當成外部 tools。

## Proposal

候選方向是在既有 Next.js app／Vercel 承載 stateless Remote MCP，與 app JSON import 共用 server import service，沿用 Supabase。研究認為一般文字匯入不必另加 Redis、常駐主機或 LLM API。這是研究提案，沒有核准 endpoint、套件版本、schema 或 tool contracts。

## Open questions

ChatGPT 帳號是否允許自訂 MCP 與 write tools？OAuth provider／resource audience 是否互通？如何限定旅程、撤銷、審核寫入、去重與復原？Vercel plan／Fluid／runtime／Protection 是否適合？是否需要獨立 deployment？

使用者與 ChatGPT 於 Phase 3／4 決定詳細設計。研究中的 staging／RPC／grant 欄位只作候選參考；不能將本 ADR 當作已接受設計或實作授權。
