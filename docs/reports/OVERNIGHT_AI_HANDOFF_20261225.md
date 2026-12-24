# Overnight AI handoff — 2026-12-25

這份摘要供**沒有 repo 存取權的 ChatGPT** 接手。下列為 coordinator 已驗證 fact sheet 與 repo 文件的轉錄，不是本文件 worker 的遠端重驗。正式產品規格為 `docs/spec/Trip_Record_Phase_1_2_Spec.md`；不能依舊 README／STATUS 摘要改寫既定行為。

## 目前狀態

Trip Record 是私人邀請制旅行紀錄 app：Next.js App Router／React／TypeScript／Supabase／R2；繁體中文 UI，沿用 components/ui、CSS tokens、sky／postcard／aurora 三主題及手機 BottomTabs。現行文件記錄 Next.js 16.5.3；舊工作說明的 16.1.6 非現行依據。

**Production 仍在維護，Data API 由 owner 關閉。** Storage buckets private、emergency lockdown 保留，R2 public delivery OFF；Auth／Storage／R2／Realtime 不會因 Data API OFF 全數停止。hotfix SQL 是先行安全基線，但尚未套用；Phase 1／2 SQL 都是未與正式逐欄 schema reconciled 的草稿。13 張 public 表 fingerprints 只有 5 MATCH／8 DIFF；constraints、額外 uploader／owner 等不得推測。

目前 integration branch `feat/korea-upgrade-phase-1 @ 779ad84`，今晚 travel merge 已完成，不再是 TBD。`main = origin/main = production baseline = c3c6686`，baseline tag `baseline/pre-korea-upgrade-20261224` 指同 SHA，均未動；所有今晚成果 local only，未 push／部署。

## 今晚改變了什麼

| 範圍 | 狀態 | 可用內容／限制 |
|---|---|---|
| hotfix rc4→rc7 | LOCALLY TESTED | 精確 Storage policy drift guard／switchover；Google-only；session cache 隔離；8 routes × 7 callers＝56 cells；換帳後多步 mutation guard。SQL／真服務未驗 |
| Phase 1 membership／invitation | LOCALLY TESTED | 平台／群組／同行／旁觀、三目標×三模式、申請／批准／audit／legacy fences；SQL＋PGlite，沒有真 multi-session drill |
| 管理 UI | LOCALLY TESTED | feature flag、hub／名冊／groups／一次性邀請／landing／批次審核／主辦設定；16 mock cases。直接加群、legacy assign 缺 API；用量只是 placeholder |
| multi-currency | LOCALLY TESTED | 原額＋幣別、手動 FX 快照、整數 base 結算、缺率阻擋、planned／prepaid／actual；mock＋PGlite，非真 PostgREST |
| travel 2.5 | LOCALLY TESTED | 航班／住宿／交通／票夾／私人 booking details／今天卡；flag 下 mock＋PGlite；文件上傳／offline 未開始 |
| domain 2.1–2.6 | LOCALLY TESTED | 地點、清單、投票、造訪、預算、時區、來源、import planning 純邏輯；不能說完整 app 功能都接好 |
| reconcile v2 | LOCALLY TESTED | 可離線辨識 legacy URL、unsafe／prefix／shared、兩種 inventory、snapshot skew、私人明細；owner 尚未跑真備份 |
| app import UI／endpoint | NOT STARTED | CLI 不會寫 app，不存在 app 待審 inbox 接線 |
| Remote MCP | DESIGN ONLY | 只有研究與建議次序，沒有 endpoint／OAuth／tools 實作 |

旗標：`NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP`、`NEXT_PUBLIC_FEATURE_MULTI_CURRENCY`、`NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS`。未完成正式 schema／SQL 驗收前不啟用於 production。

安全 review：R5 High 的 A 在途操作於換 B 後續寫，rc7 已以 session generation 修正，integration 延伸至 Phase 1／travel。R6 三 High（高權未綁身份搶綁、legacy 後加入者歷史、rollback 復活撤權）與兩 Medium（private trip id leak、申請者不明）由 `cb74c84` 修正，R7 重驗；R7 新 High（新 trip 可啟 legacy 洩私密 memo／journal）與 Low（maintenance sequence ACL）由 `5562a2b` 修正。無可靠作者／授權的 legacy journals／tickets／booking data 保守拒絕，等 owner 確認。CJK 手機 header 換行／sticky 表頭遮點擊也已修，保留原斷言，不用 force click 或放寬 timeout。

Google 文件已更正：只有 `openid/email/profile`，**Testing／External、Test users=0 不構成 blocker，不需 Test users，也沒有該 7 日期限**。Dashboard 已檢視 Google-only、signups ON（首次 Google login 所需）、manual linking OFF、anonymous OFF；真 OAuth 尚未驗。不要再要求 owner 為這三個 scope 加 Test users。

## 分支與候選

- `hotfix/1.0-security @ 0925902` 是 docs-only 後 HEAD；最新 **code RC** 是 `hotfix-1.0-rc7 @ 9b5789c`。rc4=`e6f65e1`、rc5=`e4f265e`、rc6=`262b617`。部署不能混用 docs HEAD／integration HEAD；runbook §0.1 exact tag 檢查要先由 coordinator 鎖定 target。
- `wt/ai-import @ 9921588` → merge `55a3771`；`wt/reconcile @ 1dfa1f8` → `fff2f9e`；`wt/currency @ 4d9c9de` → `a3d7d3a`；hotfix → `61a64ea`；`wt/travel @ e55769b` → `779ad84`。以上都已合入 integration。
- membership 初版 `b849aa9` → R6 `cb74c84` → R7 `5562a2b` → UI `3432e39`。不要求 ChatGPT 無 repo 情況下自行重建 diffs。

## 測試與 recovery 證據的界線

Final `779ad84`（coordinator 已跑）：typecheck exit 0；eslint 0 errors／5 warnings；unit 627 pass；PGlite DB 81 pass；scripts 112 pass；full mock Playwright 186 pass／4 既有條件 skip／0 fail，六 projects；isolated build exit 0；prod dependency audit 0 vulnerabilities；Next runtime env-file／parent canary isolation PASS，git grep secret／PII scan clean。文件 worker 沒有重跑。Phase 0 baseline：unit 73、DB 8、scripts 17、mock e2e 49 pass／13 expected-fail／4 skip、lint 71 errors、audit 9 prod／25 total。Interim：462／38／66／134。

**全部產品測試都是 LOCAL**：Node／PGlite WASM＋emulated auth／MOCK browser backend／isolated build。沒有真 Supabase／Google／R2／Vercel integration，沒有實體手機；任何功能都不能標 INTEGRATION TESTED 或 PRODUCTION VERIFIED。rc7 自身的測試為 234 unit／46 DB／18 scripts／133 e2e pass＋4 expected-fail＋4 skip，lint 28 既有 errors；不能套 integration 的數字替代。

Owner 已完成 encrypted public DB backup 的 synthetic／real local restore：faithful data／schema／ACL PASS；外部依賴／app usability 未驗、不是完整 Auth restore。R2 1078 objects／826,024,241 bytes 已加密驗證、5 objects sample restore PASS，非 full restore；Storage 4 objects 備份完整性 PASS，非服務 restore。DB 與 R2 約 80 分鐘 snapshot skew；reconcile 尚待 owner 跑。

約 04:10 因多 worker 同時 e2e OOM，5 workers 被殺，恢復工作後 coordinator 回報無資料遺失。機器約 6 CPU／11 GiB RAM；其後 ≤2 writers、同 checkout single writer、e2e 一次一份。D: 最後快照 free 約 74.5 GB（低於 50 GB 就停大量寫入）；當前 free memory 未量測。integration e2e cleaner 已 exit 0；今晚 `/tmp` isolated workspace 盤點約 0.7 GB，其他 checkout 殘留不可宣稱全清。

## AI import 今天怎麼用

現有交付：`docs/ai-import/CHATGPT_IMPORT_GUIDE.md`、`IMPORT_SCHEMA.json`、`EXAMPLE_KOREA_TRIP.json`。讓 ChatGPT 按 guide／schema 產出 JSON，owner 下載至本機，在 repo 執行離線 CLI：

```bash
node scripts/import/validate-import.mjs docs/ai-import/EXAMPLE_KOREA_TRIP.json
```

範例回報 pending_review 19／rejected 1（刻意拒絕案例），契約涵蓋規格 18 kinds。**pending_review 是 CLI 規劃結果，不是 app 中已建立的資料或任務**。目前不能把 JSON 貼 app 自動匯入；app UI／endpoint／共用 ImportService 接線列 Phase 3，NOT STARTED。

規格 §6.1 的六項已定決策：允許收藏／候選自動新增，正式行程／既有內容更改先預覽確認；確定同地只補允許空欄、衝突交人；獨立多方案；來源／日期／過期提醒與主動 MCP 查證；回收桶／批次撤銷／重要歷史／正式版本復原；個人偏好另授權。不能因尚未接線而改成較寬鬆規則。

## MCP 可行性與順序

既有 2026-12-25 研究認為可放同一 Next.js `/api/mcp`，用 stateless Streamable HTTP／Vercel mcp-handler；無需另 LLM API 或常駐個人電腦。Supabase OAuth 2.1 Server 為首選，但 **resource／audience binding、refresh 與 user-scoped RLS 互通 UNVERIFIED**；不得接受泛用 audience 作補救。研究確認 Business／Enterprise／Edu 可用性，Plus／Pro 未確認；owner 親自檢查 ChatGPT Plugins → `+` → **Add custom MCP server** 及 workspace 權限，不能保證任何特定帳號。

工程次序：server data layer → 共用 ImportService（preview／approval／apply／transaction／idempotency／receipt）→ scoped grants／expiry／revocation → 隔離 OAuth 互通 → read-only MCP → preview／apply。一般身份權限與 grant 每次交集驗證，不能讓 MCP 成為第二套匯入或越權入口。未實作，不承諾帳號、成本或 API 平台最新狀態；本文件沒有外網重查。

## Owner 下一步與決策

1. **P0**：Supabase SQL Editor 只讀列出 8 DIFF tables columns／pg_constraint defs／pg_indexes；跑兩份 hotfix read-only preflight；只回 sanitized metadata／counts，不傳 rows／dump。
2. **P1**：本機真備份 reconcile dry-run→run（DB backup passphrase，無雲端 credentials）；cleanup-plan dry-run、off-site list（不刪、不傳輸）。完整 encrypted off-site copy／restore 仍由 owner 決定。
3. **P1**：可選移除兩筆 localhost redirects；保留 production slash entry，no-slash 等 hotfix 後移；Preview exact alias，禁止 wildcard。選 Preview A＝新獨立 staging＋synthetic，或 B＝先 production SQL 再受控驗收；選 Realtime 後續 00400 publication SQL 或明文接受 residual DELETE metadata risk。
4. **P1／P2**：可選 sudo Docker synthetic concurrency drill；確認 custom MCP 帳號資格；Owner marking SQL placeholder 私有對應、legacy organizer／participants、legacy 保守拒絕與 NULL-group admin-only；決定 Docker sudo-only／rootless／docker group 長期路徑與 Auth export／完整 recovery scope。
5. **恢復正式服務僅 owner 決定後**：依 `docs/hotfix/HOTFIX_1_0_RUNBOOK.md` §0→§1→§2／§4→§2.3→§3 core／caller gate／單交易 Storage matrix→§3.5→§5 受控 API 窗口→§6 真 OAuth／跨組／實機→§8 收尾；失敗 §5.2／§7 OFF／media relock／rollback。remote 無 rc7 候選先 STOP，不自行 push／merge。不要順便套 Phase 1／2 草稿。

## 下一輪風險與工作邊界

優先等待 schema metadata、Preview／Realtime 決策；可另授權離線盤點 server data layer 與 ImportService 接口、currency 匯率歷史 raw ISO 顯示（仍待確認）、travel conflict／文件／offline backlog。完整管理 API、用量、maintenance model、版本／回收桶仍有缺口，不能說全規格完成。

硬性規則：Traditional Chinese；PUBLIC repo；不讀／載入／印任何真實 `.env*` 或 credentials；不接 production Supabase／R2／Google／Vercel；網路只有明確允許時才可用 npm registry；不 commit／push／merge、不自動部署／SQL、不弱化／刪／skip tests；synthetic data only。不碰未追蹤 user tooling。已有 runtime isolation 不代表可裸跑 dev/build 讀 dotenv。共享機器 e2e 在最後最多一次，再 cleaner；不重啟 background jobs／daemon。

Repo 內完整交付：[開發報告](OVERNIGHT_DEVELOPMENT_REPORT_20261225.md)（含矩陣與 12 張合成截圖）、[Owner actions](OWNER_ACTIONS_20261225.md)（完整 SQL／copyable commands／密語類型／失敗處理）。無 repo 的 ChatGPT 可直接按本摘要協助 owner 排序；若需要完整指令，請 owner 提供 Owner actions 的相應段落，不猜 SQL 或正式 metadata。
