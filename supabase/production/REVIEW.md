# Production SQL 審查範圍

本包從 `main c3c6686` 的 13 張舊 public 表出發；不能把 inferred baseline 套到 production。先停寫、保存 inventory／完整備份；實際 catalog 不符就停止，私下核對後再改 production 副本。原 local SQL 不變。

- `manifest.json` 固定 hotfix 1–5 → Phase 1（membership、existing member、triage、maintenance、usage、facts、lifecycle）→ Phase 2（currency、bookings、pretrip、money、archive）→ Phase 3 → Phase 4 → legacy bridge → media switch → AI 三檔。
- `steps/` 保留來源，移除最外層交易；runner 每一步的 SQL 與 progress INSERT 在同一交易。hash 不符拒絕，已完成不重跑。因此不把 `CREATE ROLE`、`CREATE TABLE`、`CREATE POLICY` 等一次性 SQL 改成靜默忽略既有物件。membership 另有 active／collision／extension namespace 檢查；hotfix 有表數、policy、既有 function、ACL 與 Storage fingerprint 檢查。新增 Phase 2–4 物件碰撞會報錯回滾該步，不能忽略後續繼續。
- 來源 `DRAFT`／`LOCAL ONLY` 註解是歷史來源標籤，不表示可跳過本包的實際 catalog 核對。型別、FK、UUID defaults、Auth 綁定、Storage policy／owner 必須比對 inventory；本次不曾查 production。
- Phase 1：不自動指定 organizer／participants；凍結舊同組資格。Owner 只用執行時 `--owner-user-id` 明確指定，要求唯一且 active 的 Auth 綁定，不憑舊 admin 猜測。
- Phase 2 currency：保留原 amount／payer／participants；回填 `round(amount*100)`，拒絕非有限數與 bigint 溢位。舊 schema 沒有幣別，不能從品名猜外幣；原先已換算的 TWD 數額照存，實際未換算外幣須在停寫時由 owner 私下核對。`amount_minor` 不符會停止。新增 FK／CHECK 保留版本和作者限制。
- Phase 2–4 沒有 forward `DROP TABLE`、`TRUNCATE` 或頂層刪除使用者內容。DROP policy／trigger／function 都是指定名稱的規則替換；records archive 只擴充 lifecycle CHECK。shared memos 將 import ledger 的已知 FK 改為 cascade，保留 parent/child 參照；只在日後已授權刪除旅程時清理附屬 ledger。RPC body 中的 DELETE 是原本需授權的 undo／recycle／管理操作，不是升級時執行的刪除。
- Phase 4 storage_sizes 副本改用 `trip-photos`，移除 `app_local.photo_uploads` 查詢；R2 容量仍未知，不偽造 byte／uploader。
- `legacy_bridge.sql`：僅凍結名單、仍在原組、active、非 private、仍開 legacy edit 的舊旅程，恢復原共享住宿／日誌／票券與舊候選分類。不是 participants／organizer／私人訂位資訊授權；所有 lifecycle、CAS、undo、作者 trigger 保留。未知舊帳作者保持 NULL、不可冒認編輯；舊帳可讀，新帳只有本人可寫。舊照片未知作者也不能冒認刪除。住宿保留原表、不合成付款／帳目，無重複計帳。
- `media_switch.sql`：重用原 reference URL 解碼，改用目前 `app_can_edit_trip`，不保留 Owner 全域讀取捷徑。私有 bucket、Storage RLS 與四個 restrictive hotfix guard 就緒才移除兩個維護 fence；anon fence／reference trigger／其他 policy 保留。Supabase 舊照片只讀；新照片沿原 R2 API。R2 objects 不被 SQL 變更。緊急復鎖用 `media_relock.sql`。
- AI 最後三檔由 `wt/launch-ai` 負責，未整合／未封存 hash 時全包 plan/apply/verify 拒絕；`--app-only` 只供 App 分段演練，不能當 AI 上線證明。

回復以停寫後的完整備份還原到全新資料庫為主；不自動執行會丟棄新資料的 phase rollback。執行前需獨立審查 DB／授權／資料保存變更並完成 PG17 backup/restore 演練。
