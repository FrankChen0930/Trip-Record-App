# 備份與還原

只由 owner 在停寫後執行；本次 agent 不連 production。`pg_dump`／`pg_dumpall` 用相同或較新的 PostgreSQL 17 client。輸出放 repo 外私有目錄，目錄權限 0700，檔案 0600；勿上傳 Git。wrapper 不讀 dotenv，不顯示 URL／錯誤內容，不覆寫既有檔案。TOC／還原清單也留在同一私有目錄。

```bash
umask 077
read -rsp 'Target DB URL: ' launch_db_url; echo
read -rp 'Private absolute backup path: ' launch_backup_file
node scripts/prod/backup.mjs --target-url "$launch_db_url" --output "$launch_backup_file" --confirm 'TRAVEL RECORD BACKUP'
```

wrapper 保存一份同一 snapshot 的 custom schema+data dump：`public`、`auth`、`storage`、所有 `app_*`／`ai_*`、非 plpgsql extension 所在 schema。保留 owner／ACL、序列；另存 `.roles.sql`（無 role password）及 `.catalog.json`（ACL、default ACL、role membership、RLS、policy、constraint、function 清單）。dump／角色／catalog 不在同一交易；所以全程停寫且不做管理設定變更。角色檔包含 managed roles，不可整份直接套入 Supabase。

Storage dump 只含 metadata，不含物件 bytes。另由 owner 匯出 Supabase Storage 物件到私有保存位置；沒有物件副本不能宣稱完整媒體復原。R2 SQL 完全不動物件；可選用已設定私有 remote 的 `rclone copy source:trip-photos private-copy:launch-backup`（禁止 `sync`／刪來源）。保存檔數、大小；不要將真實檔名清單放 public repo。

先在私有目錄產生 TOC（物件清單），再由 wrapper 產生還原清單。以下只由 owner 對**可丟棄的新目標**執行；先關閉 API／Auth 流量，確認目標沒有使用者資料。不要使用 `--clean`，不要在原資料庫倒灌。

```bash
# fresh_db_url 只能指向已確認可丟棄的新目標；ON_ERROR_STOP 失敗就停止
psql -X --set=ON_ERROR_STOP=1 --dbname "$fresh_db_url" --file scripts/prod/restore-prerequisites.sql
pg_restore --list "$launch_backup_file" > "$launch_backup_file.toc"
# 空白 PG17 用 pg17；全新 Supabase 專案改用 supabase
node scripts/prod/backup.mjs restore-list pg17 "$launch_backup_file.toc" "$launch_backup_file.restore-list"
pg_restore --exit-on-error --single-transaction --use-list "$launch_backup_file.restore-list" --dbname "$fresh_db_url" "$launch_backup_file"
# 資料完成後補回 publication 成員；Supabase 用 supabase，僅空白 PG17 演練用 pg17
node scripts/prod/backup.mjs restore-publications supabase "$launch_backup_file.catalog.json" "$launch_backup_file.publications.sql"
# owner 先在私有位置審核此 SQL（含原 row filter），再執行
psql -X --set=ON_ERROR_STOP=1 --dbname "$fresh_db_url" --file "$launch_backup_file.publications.sql"
```

- **空白 PG17**：共用 server 的角色，或先審核建立同名角色／membership（不設登入密碼）。先備妥 PG17 的 `uuid-ossp`、`pgcrypto` 套件。前置 SQL 在 `extensions` 建立並驗證兩者與 UUID／digest 函式，另確認 `plpgsql` 在 `pg_catalog`；位置錯誤就停止，不搬移。清單略過已存在的 `public/extensions` CREATE 與這三個已驗證 extension 的宣告／metadata，保留其他 schema、自訂 extension-schema 物件、資料、owner、ACL 與序列。不要預建其他 archive schema。
- **全新 Supabase**：將上例 `pg17` 改為 `supabase`。也先執行相同前置 SQL。清單略過既有 `public/auth/storage/extensions` CREATE 和 `extensions` schema 的平台 metadata；還原 `public` App 物件與所有已備份 `app_*`／`ai_*`，保留 owner／ACL／RLS。`auth/storage` 只還原 `auth.users`、`auth.identities`、`storage.buckets`、`storage.objects` 資料，並依 users → identities → buckets → objects 排序，先於 App 資料還原以符合既有外鍵；不帶入 session、refresh token、平台 migration history、managed definitions／ACL／policy。Auth／Storage 的表、函式、trigger、角色及內部狀態由新 Supabase 建立。完整 archive 仍保留原始內容供私下核對。

兩種 TOC 清單都略過 publication 宣告／metadata／成員。還原資料後，`restore-publications` 從同份 `.catalog.json` 產生交易內的 `ALTER PUBLICATION ... ADD TABLE ONLY ...`，保留 `attnames` 欄位順序（NULL 就不指定）與 `rowfilter`（NULL 就不加 WHERE）。Supabase 模式只使用既有 publication（含 `supabase_realtime`），不建立、不刪除、不重設平台 publication；缺少 publication 或成員已存在就停止，owner 私下核對後再處理，勿盲目重跑。只有可丟棄 PG17 演練的 `pg17` 模式會建立缺少的 publication。輸出 SQL 含可信備份內的原始 filter，須私下審核，不接受外來 catalog。這一步只恢復成員；不覆寫 publication owner／選項，Supabase 平台設定仍需另核對。若交易失敗，保持流量關閉；不要刪表或刪 publication 解錯。

Supabase 還原前須由 owner 核對 Auth／Storage 版本、這四張表的 columns／constraints、角色／ownership 映射、extension 與 TOC；確認四表為空，也沒有自訂 Auth trigger 會重複新增 App rows。不可刪除 managed roles／objects，不可整份套 `.roles.sql`。核對 `.catalog.json` 與新目標的 extension 版本一致。必要清單是 `extensions.uuid-ossp`、`extensions.pgcrypto`、`pg_catalog.plpgsql`；這三者由前置 SQL 驗證，TOC 自動略過其宣告／metadata。pg_dump 不另匯出 extension-owned 函式／型別，必須先安裝 provider；自訂物件仍保留。其他 extension／平台物件若有衝突，先停止並私下審核 TOC，不能一律略過 `extensions` 下物件。角色不在 custom dump TOC，僅在另存 `.roles.sql`；不得整份套入 managed project。

Supabase 模式不還原舊 Storage policy／managed ACL。服務持續關閉，owner 須從已備份版本的 reviewed SQL 重建 App 的 Storage policy／必要 grants，核對 private buckets、RLS 與 caller 權限，再開流量。Google provider／redirect／SMTP／金鑰與物件 bytes 都不在 SQL 還原範圍，須另行設定／回存。不復用舊 session，使用者重新 Google 登入；核對 identities 仍綁定原 user UUID。managed-project 還原與這些操作仍需 owner 實測；本地 PG17 不能證明它成功。

還原後比對 schema、row counts／內容、RLS／ACL、Auth 綁定與物件清單，再啟動對應版本 App。自動 `production-restore` 演練會逐表比較所有 JSON rows（含 auth/storage）與 columns／constraints／policies／ACL／routines／extensions／publication，仍要求完整相等；失敗摘要只列 catalog 分類及資料表／序列差異數量，不列內容或私有名稱。復原到升級前備份會捨棄備份後寫入，因此先停寫並另保留現況備份，不能在原資料庫直接倒灌。舊 App 只能指向已還原的舊 schema；不可只回退 Vercel 版本。
