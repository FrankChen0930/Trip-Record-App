審查對象：`feat/korea-upgrade-phase-1`，commit `b849aa9`。全程只讀，未修改檔案或存取遠端服務。`npm run test:db` 通過 **59/59**；以下發現依程式碼與指定規格判定。

1. **High — 綁定邀請可接管帶有管理權的未綁定身分**

   [SQL:146](../../../supabase/phase1/20261226000100_phase1_membership.sql:146) 允許群組管理員替本群組的未綁定成員指定任意收件信箱，未排除 `platform_role='owner'`，也未檢查目標在其他群組是否具有管理角色。[SQL:178–192](../../../supabase/phase1/20261226000100_phase1_membership.sql:178) 接受時保留該身分全部角色，只設定帳號與 active 狀態。此外，[任命 RPC:291](../../../supabase/phase1/20261226000100_phase1_membership.sql:291) 允許任命尚未綁定的成員。

   因此，若未綁定身分已持有 Owner 或其他群組管理權，本群組管理員可將它綁到自己控制的新帳號，取得超出本群組的權限。這是有前提的提權路徑，違反 §1.1、§1.3、A06。

   **建議：**具有平台或任何群組管理權的身分，只能由 Owner 經獨立確認後綁定；建立與接受邀請時都重新檢查。補上跨群組管理身分與未綁定 Owner 的拒絕測試。

2. **High — 歷史相容旗標讓新入群者取得歷史帳務、票券與編輯權**

   [SQL:37](../../../supabase/phase1/20261226000100_phase1_membership.sql:37) 將全部既有旅程設為 `legacy_group_edit=true`；[SQL:94](../../../supabase/phase1/20261226000100_phase1_membership.sql:94) 依「當前群組關係」授予編輯權，[SQL:340–357](../../../supabase/phase1/20261226000100_phase1_membership.sql:340) 再將該權限用於原始資料、帳務、歷史票券及其他內容。

   只接受「群組邀請」的新成員，即使沒有任何歷史同行關係，仍可取得上述資料與修改權；`limited` 也無法限制此路徑。這保留了 hotfix 的群組共編語義，但不符合 §1.2、§7.2、A05。文件已承認此過渡例外，不能因此視為規格驗收通過。

   **建議：**以逐趟確認的同行關係或固定的過渡授權名單保留既有權限，不讓之後新增的群組關係繼承相容權限；未確認資料維持拒絕。

3. **High — Rollback 保留資料，但恢復失效授權與舊自動認領**

   [Rollback:9](../../../supabase/phase1/20261226000100_phase1_membership.rollback.sql:9) 恢復 hotfix helpers，包括只判斷帳號綁定的 active 檢查、舊全站 admin 語義與自動 Email 認領；[Rollback:8](../../../supabase/phase1/20261226000100_phase1_membership.rollback.sql:8) 也移除新增的媒體封鎖。

   若回退期間仍有 API 存取，Phase 1 已停權者會重新取得權限，私人旅程重新受舊群組規則控制。文件要求保持 Data API 關閉，但 SQL 沒有強制此先決條件。這不符合 §7.2「回退不得重啟失效授權」。

   **建議：**回退期間保留停權、邀請認領限制及媒體封鎖，或以資料庫層的維護封鎖確保應用程式角色不能存取。新增回退後停權帳號與私人旅程的拒絕測試。

4. **Medium — 移除群組成員會洩漏未授權私人旅程 ID**

   [SQL:305–312](../../../supabase/phase1/20261226000100_phase1_membership.sql:305) 允許本群組管理員移除普通成員，再透過 SECURITY DEFINER 查詢回傳該成員仍參與的所有本群組旅程 ID，沒有套用呼叫者的旅程可見性。

   管理員即使未參加私人旅程，也能得知其存在及與目標成員的關聯，違反 §1.2 的私人旅程隱藏要求。

   **建議：**只回傳呼叫者有權查看的旅程 ID；其餘以不含識別碼的提示處理，撤銷資格交由對應主辦人。

5. **Medium — 全新申請者在審核佇列中無法辨識**

   [SQL:216](../../../supabase/phase1/20261226000100_phase1_membership.sql:216) 對全新使用者記錄的 `applicant_member_id` 為 NULL；[SQL:385–388](../../../supabase/phase1/20261226000100_phase1_membership.sql:385) 卻只從該 member 取得 nickname。

   因此全新申請者在佇列中只有申請 ID、狀態與時間，nickname 全為 NULL。審核者無法可靠確認自己批准的是誰，削弱 §1.3 審核模式的實際效果。

   **建議：**提供最少且可信的申請者識別資訊，例如經驗證的 Google 顯示名稱；必要信箱僅提供給對應審核者，避免開放全站名冊。

6. **Info — 最後一席的真正並行驗證仍未完成**

   [測試:241–253](../../../tests/db/phase1-membership.test.mjs:241) 使用同一 PGlite backend 排隊執行兩次接受，沒有兩個獨立交易同時爭鎖。文件與測試註解已正確揭露此限制。

   邀請列鎖、席次檢查與交易回復具備合理設計，但目前證據不能完成 A03「最後一席並行審核」驗收。應在隔離 PostgreSQL 補做雙 session 的接受、批准、撤銷與到期交錯測試。

其他檢查中，五張新表均有 RLS、authenticated 限定政策與直接寫入限制；內部 routines 撤銷 client EXECUTE，SECURITY DEFINER 使用空 `search_path`。一般邀請不直接授予管理角色，預覽不消耗席次或回傳名稱／信箱，audit metadata 未寫入 token 或個資。未進行 timing 量測，不能宣稱摘要比較具有固定時間保證。

**Verdict：不通過安全上線審查。** 可保留為本機草稿；應先修正身分綁定提權、歷史相容授權與回退撤權問題，再完成真正多 session 驗證。
## R6 disposition（implementation worker，本機修正）

保留以上獨立審查原文。本節記錄修正，不代表 reviewer 已重新核准或正式上線。

| 項目 | 處置與證據 | 規格 |
|---|---|---|
| 1 HIGH 管理身分綁定 | 已修正：Owner 或任何群組 admin 的未綁定身分，create／accept 均要求目前 active Owner 建立且明確確認；group admin 僅本群組無其他群組關係 plain member。admin 任命要求 active bound。PGlite 覆蓋建立拒絕、建立後角色變更的接受拒絕、Owner 明確綁定成功與未綁定任命拒絕。 | §1.1、§1.3、A04／A06 |
| 2 HIGH legacy 權限擴散 | 已修正：首次 migration 固定 legacy_trip_access(trip_id,member_id,source,created_at)，只保留遷移當下成員 production 行為；不是同行回填。開關＋仍在群組＋非 private＋快照才授權。後入群者只得 §1.2 allowlist；PGlite 覆蓋帳務／票券／編輯拒絕、快照保留與關閉開關撤權。 | §1.2、§7.2、A05 |
| 3 HIGH rollback 恢復失效授權 | 已修正：先撤表／column ACL、public 函式 EXECUTE 並安裝 restrictive 維護政策，再卸本批 policies／triggers；資料表原名全部保留，media lockdown 保留。回退結束仍封鎖。獨立 maintenance_unlock.sql 強制先重套用 Phase 1；重套用不自動解鎖。PGlite 驗證所有 public 表／舊 claim RPC 拒絕、資料保留、未重套用不可 unlock、曾有實際同行權的停權者解鎖後仍拒絕、private 邊界保留。 | §7.2 |
| 4 MEDIUM 私人 trip ID | 已修正：remainingTripIds 只含 caller 可讀 ID；固定回傳 count-free 通用 hint，不依隱藏旅程有無改變。PGlite 驗證未同行 admin 看不到 private ID。 | §1.1、§1.2 |
| 5 MEDIUM 申請者識別 | 已修正：apply 時保存 verified Google full_name/name（100 字、無名為 null，不以 email 預設）；reviewer RPC 回名稱快照＋首字***@domain。PGlite 驗證 reviewer、跨群 admin／非 reviewer 拒絕、本人無識別欄位 ACL、無名不回退 email。 | §1.3 |
| 6 INFO 真實並行 | 已提供選用 scripts/drill/concurrency-invite.sh 與操作／預期結果文件，兩個 psql sessions 共用隔離 drill PostgreSQL，涵蓋最後一席 accept／approve、revoke 交錯及鎖等待後 expiry。**未執行，不宣稱並行通過**，A03 真實並行驗收仍待 Owner。 | A03 |

每個缺陷先在原實作新增 PGlite regression 重現失敗，再修正；lib/authz、typed API 與繁中 error mapping 同步。沒有 UI／正式服務／真實 dotenv／production SQL／Git commit／push／merge 操作。production 欄位與 ACL 仍僅有 fingerprints，依賴項繼續標示未核實。操作與限制詳見 [MEMBERSHIP_INVITATIONS](MEMBERSHIP_INVITATIONS.md) 與 [MIGRATION_DESIGN](MIGRATION_DESIGN.md)。

Domain parity 補充：`lib/authz/binding.ts` 的 proof、`invitation.ts` 的 create／accept 模擬也以目前建立者與完整目標角色快照重新檢查。admin 任命 helper 現在要求目標成員；原 permission matrix 補傳 active bound 目標，所有矩陣案例保留。完整 20 檔清單與精確 ESLint 命令見 [R6 completion](MEMBERSHIP_INVITATIONS.md#r6-修正與選用雙-session-演練)。

最終指令結果：`npm run typecheck` exit 0；變更檔案的 offline `npx eslint` exit 0、0 diagnostics（完整命令見上述 completion）；`npm test` exit 0、46/46；`npm run test:db` exit 0、63/63；`npm run test:scripts` 沙箱 65/69、exit 1（synthetic spawnSync 確認 EPERM），相同命令較寬鬆本機權限重跑 69/69、exit 0。任命 helper 改簽名時的矩陣呼叫失敗已修正並全量重跑。`bash -n scripts/drill/concurrency-invite.sh` 與 `git diff --check` exit 0。無 E2E／真實並行／正式服務驗證。

狀態：前五項程式修正與離線回歸完成；第六項腳本／說明交付，實際多 session 結果待 Owner。維持待獨立複審／不得據此宣稱可安全上線。
