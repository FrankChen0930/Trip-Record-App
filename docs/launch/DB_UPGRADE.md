# 資料庫升級

正式基準依 owner 指定為 `main c3c6686`，agent 未連 production。預留停寫 15–30 分鐘，尚未經 PG17／真實資料量測；備份和媒體複製另計。不需要 cloud staging。

順序見 `supabase/production/manifest.json`：hotfix 1–5 → Phase 1 完整鏈 → Phase 2 完整鏈 → Phase 3 → Phase 4 完整鏈 → legacy bridge → media switch → `ai/01_ai_connect.sql` → `ai/02_ai_confirmations.sql` → `ai/03_ai_drafts.sql`（AI 每檔另有 `.rollback.sql`，由 wt/launch-ai 交付）。不含 fixture、inferred baseline、perf A、query B 或 TEST ONLY confirmations。

安全理由見 `supabase/production/REVIEW.md`；原 local SQL 不變。Production 副本以 hash 固定，progress 須為完整前綴。每步 SQL＋progress 同一交易，5 秒 lock timeout／120 秒 statement timeout，首錯停止；已完成步驟不重跑。完整外層 BEGIN/COMMIT 會移除，其他交易控制拒絕，不更動 App 8 秒 authenticated timeout。

Owner 用執行時 `--owner-user-id`，須唯一 active Auth 綁定。舊旅程以凍結同組名單＋目前組籍維持原 App／行程／共用筆記／住宿／日誌／票券／候選存取；不建立 organizer／participants、不開私人訂位資料。撤權、停權、private、關 legacy edit 即失去相容權。舊住宿留原表，不合成帳目／付款。未知舊帳／照片作者不猜測，保留可讀，不能冒認修改／刪除；新帳只允許本人作者。

`amount_minor` 沿用原 amount 的 TWD 語意。舊 schema 沒幣別，Owner 必須先核對外幣是否已換算；未換算的舊外幣原額須先完成私下幣別對照修正，不能直接當 TWD。非有限數／溢位／ticket duplicates／orphan trips／119 欄位漂移會拒絕。

Media switch 要求私有 buckets、Storage RLS、四個 restrictive guards；只移除維護 fence，保留 caller/reference／anon 限制，Owner 也沒有全域讀取捷徑。Supabase 舊 URL／R2 keys 不重寫，SQL 不碰物件。Storage policy owner 不符會回滾該步，由 owner 私下處理。

先停寫，用 repo 外 0700 私有目錄保存 inventory／備份。完整 DB、Auth、Storage metadata、roles/ACL、app_*／ai_* 和 extension 備份／全新目標還原命令見 `scripts/prod/backup.md`；Storage bytes 需另存，R2 可選用 rclone copy。

```bash
read -rsp 'Target DB URL: ' launch_db_url; echo
read -rp 'Owner Auth user UUID: ' launch_owner_user_id
read -rp 'Private backup absolute path: ' launch_backup_file
node scripts/prod/upgrade.mjs inventory --target-url "$launch_db_url" --confirm 'TRAVEL RECORD INVENTORY'
node scripts/prod/backup.mjs --target-url "$launch_db_url" --output "$launch_backup_file" --confirm 'TRAVEL RECORD BACKUP'
node scripts/prod/upgrade.mjs plan --target-url "$launch_db_url" --confirm 'TRAVEL RECORD PLAN'
node scripts/prod/upgrade.mjs apply --target-url "$launch_db_url" --owner-user-id "$launch_owner_user_id" --confirm 'TRAVEL RECORD APPLY'
node scripts/prod/upgrade.mjs verify --target-url "$launch_db_url" --confirm 'TRAVEL RECORD VERIFY'
unset launch_db_url launch_owner_user_id launch_backup_file
```

Inventory 是 read-only catalog＋預檢，不輸出資料列；私下比對型別、FK、UUID defaults、ACL／Auth／Storage。Plan 只讀本機檔案。所有 mode 都要求明確 URL／確認字串，不讀 dotenv。密碼 URL 在 owner 主機 argv 仍可被同權限程序查看；勿將展開命令貼報告。

失敗保持停寫，先修正原因，再以同一 sealed manifest 續跑。媒體緊急復鎖用 `supabase/production/media_relock.sql`。不要倒跑整串 phase rollback 或只回退 App；先另備份現況，還原升級前備份到**全新目標**並核對，再啟動對應舊版 App。回復會捨棄備份後寫入，原 DB 保留待救。

Coordinator 依序執行（agent 不跑 Docker）：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
node scripts/local/test-db-real.mjs production-upgrade production-restore
```

演練在 disposable PG17 建 13 表舊 schema＋legacy ACL＋合成舊形狀資料，跑 inventory → backup wrapper → apply → verify → 舊成員 smoke → 全新 DB restore → 全表 JSON＋catalog equality。包含成員、行程、外幣換算文字帳／小數、住宿、R2 keys、Supabase 舊照片／封面、memos；不碰 B/C、port 3000 或真實備份。容器與合成備份在 finally 清掉。

AI 三檔整合後依序：

```bash
node scripts/prod/seal-manifest.mjs
git diff -- supabase/production/manifest.json
DB_TEST_LAUNCH_AI=1 node scripts/local/test-db-real.mjs production-upgrade production-restore
```

先審核／提交 sealed hash，才拿該 SHA 演練。App-only 演練不能代替 AI 全鏈。PG17 不能證明 Supabase managed-role 還原、OAuth、真實 R2／Storage bytes、Vercel 或外部 connector 成功。
