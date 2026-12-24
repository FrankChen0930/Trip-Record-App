# Overnight development report — 2026-12-25

## 1 Executive summary

交接基準：`feat/korea-upgrade-phase-1 @ 779ad84`（本輪以本機 Git 核對）。今晚 travel 合併已完成，fact sheet 中「M3 in progress／final TBD」由 `779ad84` 取代。main／origin/main 及 production baseline 仍為 `c3c6686`，沒有 push 或部署。文件 worker 只寫本報告與交接入口，未重新執行產品測試、讀取真實 `.env*`／credentials、連線外部服務或執行 SQL。

整合版已有本機功能與測試證據；**正式服務仍不可恢復：Data API 由 owner 關閉，hotfix SQL 尚未套用**。最新安全程式候選為 `hotfix-1.0-rc7 @ 9b5789c`；不是把整個 Phase 1 integration branch 直接上線。production schema 只有 fingerprints：5 MATCH、8 DIFF，逐欄仍待核實。全文沒有任何功能升級為 INTEGRATION TESTED 或 PRODUCTION VERIFIED。

證據優先序：coordinator final acceptance（`779ad84`）與最新具日期 addendum，優先於舊報告摘要。規格以 [Trip Record Phase 1–2 Spec](../spec/Trip_Record_Phase_1_2_Spec.md) 為準；以下 § 均指該規格。操作依 [Owner actions](OWNER_ACTIONS_20261225.md) 與 [Hotfix runbook](../hotfix/HOTFIX_1_0_RUNBOOK.md)，本文件不授權正式操作。

## 2 實際完成的功能

| 功能／交付範圍 | 狀態 | 本機成果與界線 |
|---|---|---|
| hotfix API／media／session 防護 | LOCALLY TESTED | 8 routes × 7 caller classes；signed media、cache 隔離、多步 mutation session guard；尚未正式部署 |
| membership／participants／invitations／applications／audit | LOCALLY TESTED | SQL 草稿、typed API、PGlite；R6／R7 修補；SQL 未套用 |
| Phase 1 管理 UI | LOCALLY TESTED | feature flag；邀請、審核、旅程設定與主辦 gate，mock browser 16 案；缺 API 項目另列 |
| multi-currency | LOCALLY TESTED | 原幣、手動匯率快照、整數結算、缺率阻擋與預估／已付／實支；未驗真 PostgREST |
| travel／today／wallet | LOCALLY TESTED | 航班、住宿、交通、私人訂單資料、今天卡；mock browser；文件上傳與離線未接 |
| offline JSON validator | LOCALLY TESTED | 18 kinds 契約、合成範例、CLI；不會寫 app DB |
| reconcile v2／cleanup-plan／off-site list 工具 | LOCALLY TESTED | 本機合成測試；owner 尚未跑真備份 reconcile；不刪物件 |
| Remote MCP | DESIGN ONLY | 可行性研究與授權 gates；沒有 MCP endpoint 實作 |

## 3 已修改的主要檔案與 commits

下列為今晚已存在的本機成果；本文件 worker 不建立 commit。路徑均已以 `ls` 核對。

| Commits／merge | 主要檔案／成果 |
|---|---|
| `e6f65e1` rc4 | [Storage preflight](../../supabase/hotfix/storage_policy_preflight_readonly.sql)、[Storage switchover 說明](../hotfix/STORAGE_MEDIA_SWITCHOVER.md)：精確 7 legacy＋emergency baseline、drift guard、cleanup／rollback |
| `e4f265e` rc5、`262b617` rc6、`9b5789c` rc7 | [API matrix](../hotfix/API_SECURITY_MATRIX.md)、[Realtime risk](../hotfix/REALTIME_RISK.md)、[R5 review](../hotfix/REVIEW_R5_HOTFIX.md)：Google-only、session／API／Realtime 防護 |
| `0925902` docs；`61a64ea` 合併 | [HOTFIX_1_0_RUNBOOK](../hotfix/HOTFIX_1_0_RUNBOOK.md)：owner 單一操作入口；整合 rc4→rc7 並延伸 Phase 1 mutations guard |
| `b849aa9` → `cb74c84` → `5562a2b` | [membership SQL](../../supabase/phase1/20261226000100_phase1_membership.sql)、[RPC 文件](../phases/phase-1/MEMBERSHIP_INVITATIONS.md)：membership 初版、R6 與 R7 修正 |
| `3432e39` | [管理 UI](../phases/phase-1/MANAGEMENT_UI.md)：flag、一次性邀請、審核、主辦設定與手機 CJK 排版 |
| `55a3771`（source `9921588`） | [AI import docs](../ai-import/README.md)、[CLI](../../scripts/import/validate-import.mjs)、[MCP research](../mcp/MCP_FEASIBILITY_20261225.md) |
| `fff2f9e`（source `1dfa1f8`） | [reconcile](../../scripts/backup/reconcile.sh)、[cleanup-plan](../../scripts/backup/cleanup-plan.mjs)、[offsite-list](../../scripts/backup/offsite-list.mjs) |
| `a3d7d3a`（source `4d9c9de`） | [multi-currency](../phases/phase-2/MULTI_CURRENCY.md)、[SQL draft](../../supabase/phase2/20261226000200_multi_currency.sql) |
| `779ad84`（source `e55769b`） | [travel bookings](../phases/phase-2/TRAVEL_BOOKINGS.md)、[SQL draft](../../supabase/phase2/20261226000300_travel_bookings.sql)：統一 harness、Phase 1 helpers、session guard、手機 sticky 遮擋修正 |

## 4 各分支及目前 HEAD

以下為本次交接相關本機分支，非 remote 已發布狀態；舊功能分支不在本輪交付範圍。

| Branch／tag | HEAD | 關係 |
|---|---|---|
| `main`／`origin/main` | `c3c6686` | coordinator 確認 production baseline；本輪 main 未動、未連 remote 重查 |
| `baseline/pre-korea-upgrade-20261224` | `c3c6686` | 本機 baseline tag |
| `feat/korea-upgrade-phase-0` | `7f42b00` | Phase 0 歷史交付 |
| `feat/korea-upgrade-phase-1` | `779ad84` | 主 checkout，今晚最終 integration HEAD |
| `hotfix/1.0-security` | `0925902` | rc7 後 docs-only；程式候選仍是 rc7 tag |
| `wt/ai-import` | `9921588` | 已經由 `55a3771` 合入 |
| `wt/reconcile` | `1dfa1f8` | 已經由 `fff2f9e` 合入 |
| `wt/currency` | `4d9c9de` | 已經由 `a3d7d3a` 合入 |
| `wt/travel` | `e55769b` | 已經由 `779ad84` 合入，不再是 TBD |
| `hotfix-1.0-rc4` | `e6f65e1` | 歷史候選 |
| `hotfix-1.0-rc5` | `e4f265e` | 歷史候選 |
| `hotfix-1.0-rc6` | `262b617` | 歷史候選 |
| `hotfix-1.0-rc7` | `9b5789c` | 最新程式 RC |

## 5 Phase 0 最終驗收狀態

Phase 0 的備份與隔離基礎已交付，但整體收尾仍有外部依賴缺口。見 [驗收表最新 addendum](../phases/phase-0/PHASE_0_ACCEPTANCE.md)；不能從上方舊 pending 段落推斷 DB drill 未做。

| 範圍 | 狀態 | 證據與限制 |
|---|---|---|
| Git baseline／還原與測試隔離 | LOCALLY TESTED | baseline／bundle 還原；真 Next runtime env canary 隔離 PASS |
| DB 備份隔離還原 | LOCALLY TESTED | owner 已回報 synthetic PASS、real public dump faithful data/schema/ACL PASS；compatibility ACL 不算驗證 |
| R2 加密備份／sample restore | LOCALLY TESTED | 1078 objects／826,024,241 bytes；5 objects sample restore PASS，非 full restore |
| Storage 本機備份完整性 | LOCALLY TESTED | 4 objects 加密／checksum／原檔比對；服務 restore 未驗 |
| production schema 逐欄 reconciliation | BLOCKED | 5 MATCH、8 DIFF；MATCH 也不證明 constraints／ACL／triggers 完整 |
| 完整 Supabase／Auth／Storage／app usability | BLOCKED | public dump 與 auth UUID stubs 不是完整 Auth 還原；外部依賴與應用可用性未驗 |
| owner 真備份 reconcile | BLOCKED | 工具完成；owner 尚未執行，DB／R2 快照約差 80 分鐘 |

真實 dump 的本機還原結果不等於正式服務整合驗收。Data API OFF、Storage private／lockdown、R2 public delivery OFF 保持；owner 先前 Dashboard 觀察是防護現況，沒有把本輪功能標為 PRODUCTION VERIFIED。

## 6 Hotfix 最新候選版本

**Latest code RC：`hotfix-1.0-rc7 @ 9b5789c`**。`hotfix/1.0-security @ 0925902` 只比 rc7 多文件。rc7 本機測試：unit 234、PGlite DB 46、scripts 18、mock e2e 133 pass／4 expected-fail／4 skip、isolated build pass；hotfix branch lint 留 28 個既有 errors。integration branch 已修 lint，不能把 integration 的 0 errors 寫成 rc7 原分支結果。

rc4 建立 production storage policy 的精確 baseline；rc5 Google-only 與 session cache 隔離；rc6 API 56 cells 及 Realtime option C；rc7 封住換帳後多步寫入。app `REALTIME_ENABLED=false`，不開 channel，以 visible-tab 20 秒 refetch；DB publication 清理仍另需 owner 決定。

[Runbook](../hotfix/HOTFIX_1_0_RUNBOOK.md) §0.1 的 HEAD/tag 相等檢查針對 **rc7 code target**；目前 branch HEAD 已是 docs-only `0925902`，不能在該 HEAD 上期待 exact tag 成功。Owner/coordinator 必須先鎖定 deployment source SHA 與文件 revision，不能默默換成 integration HEAD。

## 7 Hotfix release blockers

| Release gate | 狀態 | 尚缺證據／處置 |
|---|---|---|
| 正式欄位／constraints／indexes | BLOCKED | 8 DIFF metadata；含未知 uploader／owner 欄時停止，依 runbook §1.1 |
| preflight 與 policy fingerprint | BLOCKED | owner 跑兩份唯讀 SQL，初始 7＋1 必須 MATCH；DRIFT 不繞 guard，§1.2 |
| 候選 provenance／fresh recovery point | BLOCKED | rc7 code SHA 與 docs HEAD 分清；fresh 備份與 media gap／snapshot skew 記錄，§0–2 |
| Core／Storage SQL 與 caller matrix | BLOCKED | 尚未套用；非 admin 跨組負例、Storage 交易內 switchover／寫入矩陣，§3 |
| Preview A/B 與真 Google OAuth | BLOCKED | Dashboard inspection 完成不等於 OAuth；owner 決策後驗，§4 |
| Realtime residual | BLOCKED | DELETE metadata exposure 仍 PENDING OWNER RISK ACCEPTANCE；選 00400 或明文接受，§3.5／§5 |
| 桌面／真手機與復原演練 | BLOCKED | mock 不能代替；需 owner＋朋友、兩組非 admin、unbound／anon、實機，§5–7 |
| 遠端候選可部署性 | BLOCKED | 分支尚未 push；本輪無 push 授權。runbook §2.2 若 remote 無候選就 STOP |

Google Test users=0 **不是 blocker**；僅 `openid/email/profile` 不需 Test users，也不受該 Testing-mode 7 日期限。此為 coordinator 對先前錯誤文件的更正，非本輪外網查證。

## 8 Phase 1 功能完成矩陣

| 規格 | 功能範圍 | 狀態 | 尚缺／限制 |
|---|---|---|---|
| §1.1／§1.2 | 平台、群組、同行、旁觀角色與最小權限模型 | LOCALLY TESTED | PGlite inferred schema；未接真實服務 |
| §1.3 | 三目標×三模式、原子接受／批准、撤銷、audit | LOCALLY TESTED | 最後一席真 PostgreSQL multi-session drill 未做；UI mock 未逐一涵蓋全部組合 |
| §1.3／§7.2 | 歷史綁定與 legacy compatibility fences | LOCALLY TESTED | R6／R7 修正；owner 確認歷史 organizer／participants |
| §1.1／§1.3／§8 | hub、名冊、groups、一次性邀請、landing、批次審核 | LOCALLY TESTED | flag `NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP`；16 mock cases，不含真 OAuth |
| §1.2 | 主辦人管理同行與 visibility／歷史分享警告 | LOCALLY TESTED | 一般 Owner/admin 無 organizer bypass |
| §1.1 | 停權／封存、admin 任命、退出／移除、跨組指定旅程邀請 UI | IMPLEMENTED | 文件列出部分操作尚無專屬 E2E 證據 |
| §1.1 | 直接把既有成員加入群組 | BLOCKED | 缺受控新增關係 RPC；指定 email 邀請不等於直接加入 |
| §7.2 | legacy 待整理清單與指派 | BLOCKED | 頁面存在但缺管理讀取／assign RPC，不以空清單冒充完成 |
| §2.2 | 儲存用量卡真實統計／Owner 維護模式 | DESIGN ONLY | 用量卡只有「尚未提供」placeholder；不宣稱統計或維護模型完成 |
| §2.3 | lifecycle domain／授權限制 | LOCALLY TESTED | 純邏輯／SQL 草稿；完整 app lifecycle 操作尚未接齊 |
| §2.1 | server data layer 將 lib/authz 接入 routes | NOT STARTED | hotfix route guards 已有，但不是完整 Phase 1 data layer wiring |
| §7.2 | production reconciliation／正式 migration | BLOCKED | 依未核實欄位的 SQL 皆 DRAFT／NOT APPLIED；hotfix 先行 |

以下八張為已交付的合成 mock 手機截圖，非本輪新拍、非實機證據（§8）：

![管理入口](../screenshots/phase1-mgmt-hub.png)
![Sky](../screenshots/phase1-mgmt-hub-sky.png)
![Postcard](../screenshots/phase1-mgmt-hub-postcard.png)
![Aurora](../screenshots/phase1-mgmt-hub-aurora.png)
![成員管理](../screenshots/phase1-mgmt-members.png)
![建立邀請](../screenshots/phase1-mgmt-invitation-create.png)
![邀請頁](../screenshots/phase1-mgmt-invite-landing.png)
![待審核](../screenshots/phase1-mgmt-pending-approvals.png)

## 9 Phase 2 功能完成矩陣 (incl. 2.5/2.6)

| 規格 | 功能範圍 | 狀態 | 實際交付／剩餘 |
|---|---|---|---|
| §3.1 | 地點共用／snapshot | LOCALLY TESTED | domain functions；完整 UI／DB adapter 未接 |
| §3.2 | 多清單、候選安排／退回 | LOCALLY TESTED | domain contract；不宣稱整合式新清單 UI 完成 |
| §3.3 | 投票／排序 | LOCALLY TESTED | 純邏輯；多人 DB／UI 未接 |
| §3.4 | 個人足跡／造訪更正 | LOCALLY TESTED | 純邏輯；持久化與完整 UI 未接 |
| §4.1 | 時區、多目的地／偏好優先序 | LOCALLY TESTED | domain；完整旅程設定未接 |
| §4.2 | 多幣記帳／手動 FX／整數 base 結算 | LOCALLY TESTED | `NEXT_PUBLIC_FEATURE_MULTI_CURRENCY`；PGlite＋mock；匯率歷史 raw ISO 顯示待確認 |
| §4.2 | 預算／預估／已付／實支 | LOCALLY TESTED | domain＋最小費用入口；訂單付款事件入帳、退款／更正 audit 尚未接齊 |
| §4.3 | 時間軸／衝突／固定訂位保護 | LOCALLY TESTED | domain；完整衝突 UI／版本還原仍待接 |
| §5.1–§5.3（2.5） | 航班／住宿／交通 | LOCALLY TESTED | `NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS`；草稿 SQL、PGlite、mock；進階多段／多人同單 transaction 未完成 |
| §5.4（2.5） | 今天卡／wallet／私人 booking details | LOCALLY TESTED | 本人或明確 share 才可讀；同時需有效旅程權限，owner 無私人內容 bypass |
| §5.4（2.5） | 文件／QR／條碼檔案上傳 | NOT STARTED | 模型 file_path 不代表已能上傳或下載 |
| §5.4（2.5） | offline 文件／按裝置隔離 | NOT STARTED | 尚無可下載／斷網驗收能力 |
| §6.1–§6.4（2.6） | 18 kinds 契約／來源／補空／防重／預覽規劃 | LOCALLY TESTED | 純邏輯及離線 validator；沒有 app 寫入 transaction |
| §6.3–§6.4（2.6） | app JSON import UI／endpoint／ImportService | NOT STARTED | Phase 3 wiring，不可把 CLI pending_review 當 app 待審資料 |
| §6.2／§6.3（2.6） | MCP 授權查證與工具入口 | DESIGN ONLY | 研究可行，OAuth audience／ChatGPT plan gates 未驗 |
| §6.5（2.6） | 多方案／批次撤銷／歷史／回收桶／正式版本復原 | DESIGN ONLY | 僅部分 domain plan／version／undo 介面已本機測試；完整產品未接 |

主要說明：[Domain foundations](../phases/phase-2/DOMAIN_FOUNDATIONS.md)、[Currency](../phases/phase-2/MULTI_CURRENCY.md)、[Travel](../phases/phase-2/TRAVEL_BOOKINGS.md)。兩份 Phase 2 SQL 都是依 inferred schema 的 additive DRAFT，未套用；不可直接上 production。

![原幣支出](../screenshots/phase2-currency-expenses.png)
![多幣結算](../screenshots/phase2-currency-settlement.png)
![今天卡](../screenshots/phase2-travel-today.png)
![旅行票夾](../screenshots/phase2-travel-wallet.png)

## 10 JSON import 及 MCP 準備狀態

今日可用路徑：將 [ChatGPT import guide](../ai-import/CHATGPT_IMPORT_GUIDE.md)、[JSON Schema](../ai-import/IMPORT_SCHEMA.json) 與 [合成韓國範例](../ai-import/EXAMPLE_KOREA_TRIP.json) 提供給 ChatGPT，取得符合契約的 JSON，在 repo 執行：

```bash
node scripts/import/validate-import.mjs docs/ai-import/EXAMPLE_KOREA_TRIP.json
```

coordinator 回報範例結果 `pending_review=19`、`rejected=1`（刻意拒絕案例）。18 kinds 已納入契約。CLI 是離線驗證／規劃，不呼叫服務、不將資料寫入 app；app import UI／endpoint **NOT STARTED**。§6.1 已定六決策維持：AI 可自動新增允許的收藏／候選，正式行程與變更先確認；同地只補允許空白；多方案；來源時效主動查證；復原 C；個人偏好另行授權。不能用 validator 改寫這些行為。

[MCP research](../mcp/MCP_FEASIBILITY_20261225.md) 的既有研究結論：Next.js `/api/mcp`、stateless Streamable HTTP、Vercel mcp-handler 可作提案；Supabase OAuth 2.1 Server 為首選，但 resource／audience binding 與 refresh 後 RLS 互通 **UNVERIFIED**。Business／Enterprise／Edu 的支援已由研究確認，Plus／Pro 未確認，owner 檢查「Add custom MCP server」。本輪不重查網路，也不以研究等同現行帳號可用。

建議順序：server data layer → 共用 ImportService → grants 持久化 → OAuth 隔離互通 → read-only MCP → preview／apply。先檢查一般授權與有效 grants 交集，每次 retry／apply 重新驗；不為 MCP 另做一套匯入規則。MCP 完全未實作。

## 11 測試數量及測試結果差異

數據為 coordinator 已驗證 fact sheet 的轉錄；此 docs-only worker 未重跑。baseline 為 `c3c6686` era，interim 為較早 `d969ca1`，tonight 為 `779ad84`；各欄為當時實際案例數，不是累加，不能將測試成長解讀為完成百分比。

| Kind／驗證邊界 | Phase 0 baseline | Interim | Tonight final |
|---|---|---|---|
| unit（Node，本機／合成） | 73 pass | 462 pass | `npm test` exit 0，627 pass |
| DB（PGlite WASM、emulated auth，本機） | 8 pass | 38 pass | `npm run test:db` exit 0，81 pass |
| scripts（本機／合成） | 17 pass | 66 pass | `npm run test:scripts` exit 0，112 pass |
| Playwright（MOCK backend，本機） | 49 pass／13 expected-fail／4 skip | 134 pass；fact sheet 未提供其餘分類 | full e2e exit 0，186 pass／4 既有條件 skip／0 fail；無 expected-fail |
| typecheck（靜態） | pass | 未提供 | `npm run typecheck` exit 0 |
| ESLint（靜態） | 71 errors | 未提供 | eslint exit 0，0 errors／5 warnings（coordinator 結果；未提供完整檔案參數） |
| isolated build（本機） | pass | 未提供 | `node scripts/dev/with-isolated-env.mjs -- npm run build` exit 0 |
| dependency audit | 9 prod／25 total vulnerabilities | 未提供 | `npm audit --omit=dev`，0 vulnerabilities；total/dev 未提供 |
| runtime isolation | 基礎隔離證據 | 未提供 | `verify:isolation` PASS；真 Next runtime 排除 env-file／parent canaries |
| secret／PII scan | 未提供可比數據 | 未提供 | coordinator `git grep` scan clean；不等同永遠無 secrets |
| 真 Supabase／Google／R2／Vercel 整合 | 未完成 | 未完成 | 未完成，不能標 INTEGRATION TESTED |
| 真手機／正式功能驗收 | 未完成 | 未完成 | 未完成，不能標 PRODUCTION VERIFIED |

final full e2e（M3 worker 最後循序執行一次；本機使用者家目錄以 `$HOME` 去識別化）命令含 `LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e`，依 travel 文件另帶既有 font config。六 projects：desktop-chromium 55 pass／2 skip、mobile-pixel 56／1、mobile-iphone 56／1、currency-mobile 1、phase1-management 16、travel 2。四項 skip 是既有 mobile-only／desktop-drag 條件，沒有為求綠而增 skip 或減弱斷言。`npm run test:e2e:clean` exit 0，該 checkout 四份 server snapshots 及 Playwright 產物已清理。

歷史 D2 曾 full e2e 141 pass／2 fail／4 skip，兩個手機 plan pointer interception 後已修正；`779ad84` final 取代其失敗結論，保留歷史原因。[Travel 合併驗證](../phases/phase-2/TRAVEL_BOOKINGS.md) 有命令與證據。sandbox 內 `test:scripts` 曾 EPERM；coordinator 在 sandbox 外重跑通過，屬已知執行環境差異，不隱匿為產品測試失敗。

## 12 新發現及已修復的安全問題

| Finding | 修正／目前限制 | 規格與來源 |
|---|---|---|
| R5 High：A 在途多 await mutation 可於換成 B 後繼續 | rc7 session-generation guard；中止後續寫入／完成處理，authFetch 同 user 401 單次 retry、refresh dedup，403 不 retry；integration 延伸 Phase 1／travel | §2.1；[R5](../hotfix/REVIEW_R5_HOTFIX.md) |
| R6 High ×3：搶綁高權未綁身份、legacy 讓後加入者讀歷史、rollback 恢復已撤權授權 | `cb74c84` 修正；R7 重驗通過，保留撤權邊界 | §1.1–§1.3／§7.2；[R6](../phases/phase-1/REVIEW_R6_MEMBERSHIP.md) |
| R6 Medium ×2：private trip id 洩漏、申請者無法辨識 | 修正 projection／申請識別（必要 nickname＋masked email）；真服務仍未驗 | §1.2／§1.3；同 R6 文件 |
| R6 Info：真正多 session concurrency 未驗 | 未假稱修復；有 owner-run synthetic PostgreSQL drill，仍待跑 | §1.3；[drill](../../scripts/drill/concurrency-invite.sh) |
| R7 High：新旅程 organizer 可啟 legacy，洩漏 private memos／journals | `5562a2b` 限定 legacy；無可靠 author／authorization 的 journals／tickets／booking data 採保守拒絕，owner 待確認 | §1.2／§7.2；[R7](../phases/phase-1/REVIEW_R7_MEMBERSHIP.md) |
| R7 Low：maintenance lock 的 sequence ACL | `5562a2b` 修正；未正式套 SQL | §2.1／§2.2；同 R7 文件 |
| Google 文件錯誤：Testing-mode 被誤列 blocker | 更正：只有 openid/email/profile，不需 Test users、無該 7-day expiry；Test users=0 非 blocker。依 fact sheet 引述 Google Help article 15549945，未再連線 | §1.1／§1.3；[runbook §4](../hotfix/HOTFIX_1_0_RUNBOOK.md#4-auth--google-checklist) |
| CJK 手機排版／sticky hit area bug（非安全漏洞） | header 換行 min-height；合併後 scroll-padding／scroll-margin 避開凍結表頭與時間欄，原手機點擊斷言 PASS；無 force click／timeout 放寬 | §8；[管理 UI](../phases/phase-1/MANAGEMENT_UI.md)、[Travel 合併紀錄](../phases/phase-2/TRAVEL_BOOKINGS.md) |

## 13 尚未解決的問題

- 正式 schema 8 DIFF 逐欄、constraints／indexes／Storage owner 寫入方式未核實；所有相關 migration 依賴皆未驗，不可猜欄位。
- 真 OAuth／Supabase／R2／Vercel、真手機與多人服務驗收未做；Data API OFF 期間 app 不可用，R2 public OFF 的媒體中斷待安全 signed URLs 部署。
- hotfix 未套 SQL／部署；Realtime publication 的 DELETE residual 尚待決策；舊 signed URLs 有效期內與已下載副本無法追回。
- Phase 1 server data layer wiring、legacy 清理／assign RPC、可靠成員管理 projection、真用量及完整 maintenance model 尚未完成。
- Phase 2 travel 文件上傳／offline、多人同單 transaction、衝突 UI、版本／回收桶仍未完成；currency panel 匯率歷史 raw ISO timestamp 為待核 UI 小項，travel 的 local-time 修正不能證明 currency 同樣修好。
- owner reconcile 尚未跑；snapshot skew 約 80 分鐘需保留解讀，R2 只有 sample restore，Storage 完整服務 restore 與 Auth export／完整恢復範圍未驗。
- rc7 branch lint 28 errors 與 integration 5 warnings 需分別追蹤；hotfix candidate 與 docs HEAD 有差異，remote candidate 尚未提供。

## 14 Owner 必須決定的事項

1. 是否開始 hotfix 維護與受控驗收；code SHA／部署候選及 fresh backup／值班人選。不得以 integration 測試綠直接恢復服務。
2. Preview A（新建獨立 staging Supabase＋synthetic）或 B（先 production SQL，再以受控 production 驗收）；A 是新雲端資源，需 owner 核准。
3. Realtime：後續套 00400 publication SQL，或明文接受 residual DELETE metadata risk；app 不開 channels 不等於 DB publication 清乾淨。
4. Owner marking SQL 的合成 placeholder、legacy trips organizer／participants；接受無可靠 author 的 legacy journals／tickets／booking 保守拒絕，以及 NULL-group 舊旅程 admin-only。
5. ChatGPT 帳號是否具 custom MCP／write 權限；Supabase OAuth audience gate 不通時再決定備案，不能先降授權要求。
6. Docker 長期權限（sudo-only／rootless／docker group 的 root-equivalent 風險）；Auth export 範圍、完整 media restore 是否做、離站加密副本位置與保管。

詳列執行目的、環境、密語與失敗處理見 [OWNER_ACTIONS](OWNER_ACTIONS_20261225.md)。既定規格不重新開放表決；這些是具體營運／歷史對應或未驗證環境決策。

## 15 Owner 必須親自操作的指令

按 [OWNER_ACTIONS_20261225](OWNER_ACTIONS_20261225.md) 順序：P0 逐欄 metadata SQL 與 hotfix read-only preflight；P1 真備份 reconcile dry-run→run、cleanup-plan dry-run、off-site 清單、redirect 清理、Preview／Realtime 決策與可選 concurrency drill；P2 custom MCP 帳號 gate、Owner／legacy 對應及 Docker 長期選擇。最後才由 owner 決定進 [runbook](../hotfix/HOTFIX_1_0_RUNBOOK.md) 的正式復原流程。

Agent 不取得密語、不讀憑證、不代跑正式命令；owner 只回傳去識別化 metadata、counts、SQLSTATE、PASS/FAIL，完整私人報告與物件 keys 留在 `~/trip-record-backups/<category>/<RUN_DIR>`。

## 16 恢復正式服務的最短安全路徑

1. **Runbook §0**：鎖定 rc7 code target／docs revision、值班人與 fresh encrypted recovery point；確認 Data API OFF、media private／lockdown、R2 public OFF。正式操作需 owner 決定。
2. **§1.1–§1.2**：取 schema metadata、核實 8 DIFF 及完整相依，跑兩份 read-only preflight；DRIFT／未知欄位就 STOP，先交 coordinator 修候選，不直接套 inferred baseline。
3. **§2.1–§2.2、§4**：只核變數名稱與 scope、鎖部署 provenance；選 Preview A/B、exact redirect alias；遠端無已授權候選則 STOP。本文件沒有 push／merge 授權。
4. **§2.3、§3.1–§3.2**：Data API OFF 下 owner 核准正確 production-config rc7 app，套 Core RLS 並驗 caller-role matrix；不能用 postgres/admin 成功取代跨組非 admin denial。
5. **§3.3／§3.3a**：Storage 按原 runbook 在單一交易內 switchover、完整讀寫矩陣再 COMMIT；不得先解除 lockdown。§3.4 legacy cleanup 可稍後另做。
6. **§3.5／§4／§5.1**：Realtime 00400 或風險接受必須有明文決策；OAuth／redirect／fixtures／rollback gate 齊備後，才由 owner 開受控 Data API 窗口。
7. **§6**：立即桌面、真手機、非 admin 跨組／unbound／session switch、media／OAuth smoke。未全部驗收不能稱正式服務已恢復；故障按 **§5.2／§7** OFF、media relock、再 rollback。
8. **§8**：收尾 redirect／證據、reconcile／off-site；Phase 1／2 草稿 SQL 與 feature flags 另排，不列為 hotfix 最短路徑。

## 17 磁碟空間、記憶體及暫存清理狀態

約 04:10 曾因過多 worker 同時跑 e2e **OOM，5 個背景 workers 被殺**；部分工作恢復後完成，coordinator 回報無資料遺失。當時併行策略超出共享機器資源；其後限制 ≤2 writers 且 e2e 循序一次一份；同 checkout 仍維持 single writer。機器約 6 CPU／11 GiB RAM，未提供當前 free-memory 量測，不能宣稱記憶體已全面健康。

coordinator 最後資源紀錄：Windows D: free 約 74.5 GB，仍高於 50 GB 停止門檻；這是歷史快照，非本文件 worker 重量測。大量寫入前 owner 重新 `df -Pk /mnt/d`。WSL 內顯示的巨大 free 不代表 host 可寫額度。

`/tmp` isolated workspaces 約 0.7 GB 是今晚盤點值。M3 integration 已 `npm run test:e2e:clean` exit 0；其他 checkout／今晚殘留的 `trip-record-isolated-*` 尚不能宣稱全部清掉。只於各自 checkout 用既有 cleaner、確認無活躍使用者後清理自己建立的快照；不廣泛 `rm -rf /tmp/*`、不碰其他 workers 或私人備份。成功／failed／partial dumps 與 owner 選擇保留的 plaintext staging 都不自動刪除；cleanup-plan 只提議，off-site-list 不傳輸。

## 18 下一輪可自主繼續的工作

在 coordinator 明確分派範圍下，僅做離線、合成、本機工作：

- 盤點 server data layer 與現有 route guards 的接線差距，按 §2.1 擬具可 review 的實作／負例清單；不假設 production 新欄位。
- 以 §6 契約設計共用 ImportService 的 transaction／preview binding／idempotency／approval／receipt 介面，維持 app import 未接的誠實標記。
- 核對 currency rate history 時間顯示、travel conflict UI／成員移除與文件／offline 的依賴，產出 scoped backlog；沒有新增產品決策。
- 整理 warning／hotfix lint 差異、文件舊狀態與 final acceptance 的日期鏈；owner 回傳 sanitized schema 後再作 reconciliation review。

此清單是可授權候選，不啟動新 writer、daemon 或背景 jobs；e2e 共享機器限制維持，禁止自主 production SQL／部署／push。

本輪文件交付檢查：`git diff --check` exit 0；三份新報告各以 `git diff --no-index --check /dev/null <report>` 檢查，exit 1 僅表示新增檔案有差異、沒有 whitespace 診斷；49 個相對連結目標以 `ls` 核對存在，18 個指定章節、12 張截圖嵌入、60 個狀態欄位檢查通過。僅五份文件新增／更新、未 stage／commit；產品測試未重跑，以上產品結果皆為 coordinator 的既有驗證紀錄。
