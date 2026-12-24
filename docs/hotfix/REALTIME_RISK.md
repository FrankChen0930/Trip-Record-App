# Hotfix 1.0 B4 — Realtime risk and decision

2026-12-25。**App 採 C：停用全部 Postgres Changes 訂閱；敏感 publication 是否移除尚待 owner 決策／執行。PENDING OWNER RISK ACCEPTANCE** 適用於任何仍保留 publication DELETE 暴露的選項，包括只部署 app C、未移除 publication 的情況。先前「owner accepted」文字不構成本批完成證據；本文件取代該狀態。Data API 目前 DISABLED，但不能假設此開關會停用獨立 Realtime service。

## 證據與文件可信度

依 task 提供的風險前提：Postgres Changes 對 authenticated INSERT/UPDATE 按 SELECT RLS 檢查；DELETE 不經相同 row RLS 過濾、可能向任意 authenticated subscriber（含 unbound）送出 old primary key／事件 metadata。完整 old row 需要 REPLICA IDENTITY FULL；但 FULL **不保證** RLS 表會送 full old row，Supabase 的實際限制須另核實。不要以 UI 的 trip filter、私有 channel、只訂閱 INSERT/UPDATE 或 Data API OFF 推定服務端 DELETE 零暴露。

**UNVERIFIED-from-docs**：網路明確禁止。已離線查 `node_modules/@supabase/realtime-js/README.md` 與 `src/RealtimeChannel.ts`／`RealtimeClient.ts`，只看到 client event types、private channel／JWT 的一般授權說明及 old/new payload decode，未找到上述伺服器端 DELETE RLS 與 replica identity 保證。官方待 owner 查核頁：[Supabase Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)（未連線、非本次核實的引用）；Production publication、relreplident、RLS 下實際 payload 皆 **UNKNOWN**。

規格來源同 [B1 matrix](API_SECURITY_MATRIX.md)：hotfix checkout 缺指定規格／SCHEMA 文件，唯讀採 sibling `my-trip-app/docs/` 正式文件。決策依 spec §0.1（保留較窄權限）、§2.1(2,6)（Realtime 亦需隔離／登出停訂閱）、§11.1（未授權資料外洩阻擋）。spec §1.2 的 Phase 1 細分同行權限尚未在 hotfix 宣稱落實；無新 production 欄位假設。

## 全部訂閱 inventory

盤點 app/components/features/lib/stores 的 `.channel(`／`postgres_changes`；僅下列2個channel、3個 table listeners。現在 source 保留分支供將來審查，但 `lib/realtimeConfig.ts` 的唯一 `REALTIME_ENABLED=false` 使所有分支在 subscribe 前返回。

| Source / channel | Table / event / filter | Payload用途／敏感度 |
|---|---|---|
| `features/itinerary/hooks/useItinerary.ts` / `trip-realtime-${tripId}` | public.trip_itinerary / `*` / `trip_id=eq.${tripId}` | invalidate itinerary；高：行程、地點、時間與 note，PK 亦能關聯旅程活動 |
| 同 channel | public.trip_member_ticket_status / `*` / 無 filter | 由 new/old itinerary_id 判斷 invalidate，只有 PK 時保守重抓；極高：姓名、票券連結／狀態。client callback 不會阻止 payload 已抵達 |
| `features/expenses/hooks/useExpenses.ts` / `exp-${tripId}` | public.trip_expenses / `*` / `trip_id=eq.${tripId}` | invalidate expenses；極高：付款人、分攤、金額 |

`features/auth/AuthBridge.tsx` 在非 /login protected routes 先完成 session → claim／恰一列 member → store user_id/id 一致才 render children；unbound 不 mount 受保護 hooks。登出／換人會 cancel queries、clear cache、removeAllChannels。/login 可繞過 children gate，但本來只呈現登入畫面。現在兩 hooks 另外直接檢查 memberId（查詢 enabled 和 channel gate），即使單獨 mount unbound hooks 也不開 channel、不開始 query；有效帳號失去 member 後 React effect cleanup。

其他 public tables 的 publication **無法從 app source 推論**，同樣須 inventory：

| 分類 | Tables | 風險 |
|---|---|---|
| 極高身份／關係 | trip_members、group_members、groups | 個資、綁定與群組關係／名冊；DELETE UUID可供關聯 |
| 極高私人內容 | trip_expenses、trip_member_ticket_status、trip_memos、trip_journals | 帳務、票券、私人文字 |
| 高旅行與媒體 | trips、trip_itinerary、trip_accommodations、trip_photos、trip_bucket_list | 日期、位置、訂房／媒體 reference、收藏備註 |
| 高收藏關係 | wish_places | 公共地點本身不是秘密，但 found_by／備註／來源具私人關係 |

共13 app tables 均列入 optional owner SQL。欄位語意來自 inferred source；SCHEMA fingerprints 的 DIFF 不容許假設額外欄位。publication draft 只使用 catalog／表名，不依這些未驗證欄位。

## 選項比較與實作

| 選項 | 更新方式／影響 | DELETE residual／狀態 |
|---|---|---|
| A 保持 realtime | 即時；需 owner 檢查RLS及payload | 未解；PENDING OWNER RISK ACCEPTANCE |
| B 從 publication 移除敏感表、只對其 refetch | 需要核准明確 allowlist、同步 app/table 設定；所有13表都含關係資訊，目前無必要保留表 | 移除哪些表即保護哪些；其他 retained sensitive tables 仍 PENDING OWNER RISK ACCEPTANCE |
| **C hotfix 停用 app realtime（採用）** | 單一常數；行程／票券／住宿 bundle、費用在可見時20s輪詢，回前景強制抓；既有 mutation invalidate 保留 | app 不收事件，但 hostile subscriber 可繞開 app。配合 owner 移除13表才切斷這些表的publication exposure；未移除前 PENDING OWNER RISK ACCEPTANCE |
| D Phase 1 authorized Broadcast | server 驗證目前會員／trip關係，只發最少 invalidation，私有channel授權＋撤銷；額外server/SQL設計及測試 | 不能只換 transport 名稱或 private=true；必須先停用原 Postgres Changes publication exposure，才可宣稱隔離 |

`travelRefreshOptions`：`refetchOnWindowFocus:'always'`（不受全域 false／staleTime30s影響），`refetchInterval:visibleRefreshInterval`（document visible才20,000ms，hidden／SSR為false），`refetchIntervalInBackground:false`。TanStack Query 自身在 hidden/focusManager unfocused 時不執行 interval；重新 visible/focus 會 fetch並重新評估interval。僅觀察中的 enabled queries 執行；unmount停止。若 query已離線，由 React Query網路策略暫停。不是每20秒保證可達的硬即時；兩個 session 間正常最長約20秒＋網路延遲，回到前景強制更新。媒體 signed URL 的14分鐘refresh是獨立既有機制，並非新增背景資料輪詢。

沒有新增 UI／依賴、改三主題／BottomTabs。旗標改 true 是未來程式變更，**不能直接當 owner 權限核准**；必須重審 publication／RLS／DELETE 與 Phase 1 設計。

## Owner SQL draft（OPTIONAL、NOT APPLIED）

1. Data API 保持 OFF，執行 `preflight_readonly.sql` 新增的 `pg_publication`／`pg_publication_tables`／`pg_publication_namespace`／`relreplident` inventory。所有 public tables都列 replica identity與published boolean。記錄 catalog，不取列資料；確認其他 publication／服務是否也轉送這些表，及是否有既存 subscriber。
2. core hotfix及媒體安全 gate 依部署文件先完成；部署 C app。Owner 審查 `20261225000400_realtime_publication.sql` 完整交易後才選擇執行。草稿只允許 postgres、既存 core private schema；拒絕 FOR ALL TABLES或 schema-scoped publication，避免誤改整體publication。不存在 publication 為安全 no-op（仍保存空 snapshot），之後新建／重建 publication 會因 OID drift 拒絕。
3. 目標為13表；只移除實際 published targets，不改其他表、row、ACL、replica identity或publication options。獨立私有 `app_hotfix_realtime_1_0.publication_restore` snapshot（不擋 core schema DROP）記第一次的 publication OID與target membership，revoke client permissions，重跑不覆寫原狀。未取得 owner 接受／執行結果前不標成修復正式風險。
4. owner 執行 postcheck並確認13表全不在 publication，再用 unbound／cross-group hostile subscribers（不帶UI filter）驗證對這些表收不到 INSERT/UPDATE/DELETE，包括重新連線、既存connection；app兩個同組session以 refetch 在20秒內或回前景看見正常編輯。真 Supabase server／replication延遲與cache需實測；本機PGlite不模擬WAL delivery。
5. 若不執行SQL，或因scope drift拒絕，維持 **PENDING OWNER RISK ACCEPTANCE**；不能由先前文件的「Accepted residual」自動核准。

Rollback：API OFF，owner 審查 `.rollback.sql`，**在 core rollback 之前執行**。只 add 原 snapshot 有的表，保留未相關表、冪等；缺 snapshot／publication OID變更／schema或all-tables scope改變／原表消失則拒絕，整體rollback。不重建／猜測 publication、不修改 replica identity。恢復後 DELETE 風險重新存在，必須另列 PENDING OWNER RISK ACCEPTANCE；app可繼續C，無需為此重開訂閱。snapshot保留在獨立私有schema供再次撤回／重跑，不自動清理；不會阻止core rollback的 `DROP SCHEMA app_hotfix_1_0`。

## 本機測試證據

- `lib/realtimeConfig.test.ts: hotfix realtime flag disables channels for every caller, including bound members`：actual常數關閉、所有bound/unbound × trip combinations。
- `travel refresh polls visible pages every 20s, never hidden or server pages; focus forces refresh`：actual interval helper／options。
- `<itinerary|expenses>: flag=<false|true>, member=<unbound|demo-member> gates actual subscription and refresh query`：執行真hook source，mock React/query/DB；8種組合，驗unbound永不開channel、false完全不註冊table、query disabled／actual bundle queryFn、cleanup；true分支只作guard測試，不改正式常數。
- `tests/db/realtime-publication.test.mjs`：實際PGlite catalog DDL，移除／兩次forward／兩次rollback／重跑、非目標表保留、client無snapshot權限、absent publication／OID drift、FOR ALL TABLES／schema publication拒絕、無snapshot拒絕；Realtime rollback → core rollback 不受metadata schema阻擋。PGlite非Supabase replication或正式schema證據。

回滾整合回歸曾以修正前共用schema重現：`cannot drop schema app_hotfix_1_0 because other objects depend on it`（exit1）；獨立metadata schema修正後通過，未使用CASCADE或改core rollback。

仍待：owner catalog／官方docs確認、publication決策與SQL執行、hostile subscriber真實驗收；Phase 1 Broadcast設計。精確整體command結果會補入 acceptance，舊歷史測試記錄不代表本批結果。
