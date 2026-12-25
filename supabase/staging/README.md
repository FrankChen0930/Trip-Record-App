# Staging 分層基線

**STAGING-ONLY, reproduces insecure legacy ACL; apply only to an isolated staging project with synthetic data; never to production**

Production 結構證據僅以 [SCHEMA](../../docs/database/SCHEMA.md) 的 owner fingerprints 為準；八表 reconciliation 是本機 RC8 形狀校正。所有表的 defaults／constraints／indexes、Phase 1/2/3 新表與欄位、extension ACL 超出 fingerprint 的細節均為 **production UNVERIFIED**。
本目錄只供新的隔離 staging。A 故意重現不安全 legacy ACL；建置期間 Data API 必須 OFF。Production 維持 owner 已停用的 Data API，不得套本目錄。權限及 migration 決策依產品規格 §2.1、§7.2。

| Layer | Manifest | 累積順序／限制 |
|---|---|---|
| A | `legacy_baseline.json` | staging extension adapter → reconciled 13 表／六 anon policies → legacy grants／僅 itinerary publication →既有 Storage baseline |
| B | `hotfix_baseline.json` | A → urgent itinerary drop → 00100 core → 00500 legacy cleanup → 00600 ticket UNIQUE → 00200 media（外包 transaction） |
| C | `upgrade.json` | B → Phase 1 membership／00500–00900 operations → Phase 2 currency／travel bookings → Phase 3 import ledger |

00400 是可選 publication sweep，manifest 的 `optional` 記錄其 hash／rollback 與位置：00600 後、00200 前；預設 init 不執行它。若 owner 選用，應分段執行並在 core rollback 前還原其 snapshot。00300 Storage cleanup 需要獨立、真實存在的 own/other caller fixtures；不自動納入 B。B 保留 emergency lockdown，不代表媒體已完成服務驗收。C 另有 `phase1_media_pending`，不能移除它假裝 Phase 1 媒體已接通。維護 unlock SQL 不納入自動流程。

## 單一來源與重建

`snapshots/` 是 `generate-layers.mjs` 逐 byte 產出的副本，**不得手改**。來源是本 checkout 的目前 reconciled baseline 與 RC8 SQL。`provenance.json` 保存來源相對路徑、SHA256、來源 HEAD 與 dirty 狀態；各 layer manifest 保存完整累積 file list、SHA256 及 rollback list。來源 HEAD `fb1af820c2a9ae201789b075bc8d04bab2074006` **含未提交工作**，不可把 HEAD 當作完整 RC8 candidate 的內容識別。發布驗收必須另記 coordinator 核准的 hotfix branch candidate SHA＋diff／SQL checksum；不能用 phase-1 integration branch 的 SHA 冒充。

由 coordinator 在本機指定唯讀來源目錄重建（不接雲端）：

```sh
node scripts/staging/generate-layers.mjs .
node scripts/staging/generate-seed.mjs
node scripts/staging/generate-health.mjs
npm run test:db
```

先生成 manifest，再生成 health fingerprints。`seed.sql` 由現有 `supabase/seed.sql` 產生：移除 synthetic PIN、空封面改 NULL、兩位未綁定者補 example.test email；保存來源 hash，不複製另一份手寫資料集。種子必須在 Phase 1 snapshot 前；重建 C 要先 B→seed→C。固定合成 Auth users 不是 Google identities，不可把這些假的 user IDs 當真 OAuth actor。

八表欄位／constraints／indexes 依 owner metadata reconciliation；groups、group_members、trip_memos、trip_journals、wish_places 僅 fingerprint，defaults／完整約束 **UNVERIFIED**。uuid-ossp 安裝於 extensions 是 staging adapter；正式函式 schema／有效 ACL、services 與 catalog 版本仍須 owner gate。未複製任何 production rows。

## 演練與健康檢查

`tests/db/staging-layers.test.mjs` 重用 `bootstrapServices` 與 PGlite 的 uuid-ossp／pgcrypto，建立明示 service stubs；不把 stubs 套到真 Supabase。驗證 A→B→safe rollback→B→C、種子重跑、住宿唯一鍵、legacy 票券無虛構 UNIQUE、anon grants、policy drift、文字 payer/participants 保留，累積 schema 的 ledger 重試／安全撤銷，以及 reset→B→C 重建。

B rollback：relock → 00500 rollback（core guard 仍在）→00600 rollback→00200 rollback→core fail-closed rollback。保留 RLS／anon revoke／私有 ACL snapshot，不自動還原 legacy ACL，也不撤回 urgent publication drop。reapply 只跑 manifest B 相對 A 的五檔，不重建 A。C rollback 先保存 receipts／安全撤銷匯入，再依 Phase 3 ledger→Phase 2 bookings→currency→Phase 1 00900→00800→00700→00600→00500→membership 各自 rollback 的資料 gates；不能直接拿 B rollback 套 C。需要丟棄合成資料時使用 staging-reset。

`health.sql` 只支援 **B＋seed**，read-only：13 表 RLS、anon table/column/RPC grants、完整 public/Storage policy fingerprint、publication、Storage private／RLS／anon caller 與合成筆數下限。Fingerprint 由本機 catalog 生成；真 PostgreSQL deparse 差異須 review，不能繞過。新增 unknown policy、缺 seed 或 C 狀態均 fail。筆數只比下限，不輸出 rows；精確 seed counts／歷史帳務不變另由 DB test 驗證。它不驗 Google OAuth、R2 bytes、JWT delivery、Realtime websocket 或 Data API 開關。

操作流程見 [setup](../../docs/ops/STAGING_SETUP_RUNBOOK.md)、[reset/recovery](../../docs/ops/STAGING_RESET_AND_RECOVERY.md)。
