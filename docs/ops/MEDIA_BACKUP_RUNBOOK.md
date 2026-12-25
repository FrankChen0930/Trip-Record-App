# Owner media backup runbook

Run from an interactive WSL terminal in this worktree. Production-touching commands
are for the **owner only**. Leave Data API disabled; all database references below
read the existing encrypted dump locally. No application env file is read.

## R2：一次設定（互動式 WSL terminal）

```bash
cd /home/frank/projects/travel-record-project/my-trip-app
umask 077
BACKUP_ROOT="$HOME/trip-record-backups"
CONFIG="$HOME/.config/trip-record-backup/backup.env"
CREDS="$HOME/.config/trip-record-backup/r2-credentials.gpg"
```

Owner 已有 AES256 GPG 憑證檔，**不要覆寫或解密到磁碟**。解密內容為四個
`KEY=VALUE`：`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_ENDPOINT`
（`https://<account>.r2.cloudflarestorage.com`）、`R2_BUCKET_NAME`。
共用模組只在記憶體解析，無 source/eval；密語由 tty 隱藏輸入，經 fd 3 給 GPG，
不放 argv/env/log。Buffer 盡力歸零；JavaScript／SDK 字串無法保證抹除。
GPG 使用獨立暫存 home、`--no-options --no-symkey-cache --pinentry-mode loopback`。
憑證密語與**媒體封存密語可以不同**，兩者各自保存在密碼管理器。

R2 工作使用的 `backup.env` 只需非秘密設定 `BACKUP_ROOT=/absolute/private/path`；
保留需要的非秘密 DB 設定／`R2_PUBLIC_URL`。移除舊 `R2_ACCOUNT_ID`、`R2_BUCKET`、
`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`，這些舊設定現在會被拒絕。
設定檔必須在 repo 外、mode 600；root／run 目錄 mode 700。不要把真實值貼到對話。
Storage covers 如需 service-role key，是下方獨立 owner 工作，R2 流程不需要它。

Token 維持 **Object Read、單一 bucket**，不要求擴權。雲端只可能呼叫
`ListObjectsV2`／`GetObject`（允許 `HeadObject`，目前未使用）。不查詢 bucket 清單、
CORS 或 lifecycle；權限拒絕時停止，不改權限。

## 1. Inventory → review summary

```bash
node scripts/backup/r2-readonly-inventory.mjs --credentials "$CREDS" \
  --out "$HOME/trip-record-backups/r2" --samples 8
```

預期：物件數、總 bytes、分類、抽樣讀取、D: 尖峰容量計畫與 PASS/STOP。
輸出私人 `inventory-<timestamp>-<random>/manifest.jsonl` 與 `summary.json`（600）。
在自己 terminal 依剛產生的目錄填入下列路徑，勿選部分／失敗的 inventory。

```bash
INVENTORY="$HOME/trip-record-backups/r2/inventory-<timestamp>-<random>"
cat "$INVENTORY/summary.json"
RUN="$BACKUP_ROOT/media/$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 700 "$BACKUP_ROOT/media" "$RUN"
# 只有在 review summary、確認尖峰空間足夠後，選擇本次 byte cap；範例 8 GiB。
BUDGET=8589934592
```

Console 只有統計；個別 key 只留在私人 600 檔案。不要 `cat manifest.jsonl`、
上傳私人檔案或將其加入 Git。下載前與下載串流中都重新檢查 **D: `/mnt/d` 與目標
filesystem**，需保留 50 GiB + 尚未寫入 bytes。未掛載、無法量測或不足皆停止。
Archive 前仍須容納 staging + 加密副本 + tar/GPG overhead；inventory 的尖峰估算
與 `capacity-plan.mjs` 為保守計畫，不能拿歷史可用空間當目前值。

## 2. Download（可續傳）

```bash
node scripts/backup/r2-download.mjs --credentials "$CREDS" --config "$CONFIG" \
  --manifest "$INVENTORY/manifest.jsonl" --target "$RUN/r2-objects" \
  --concurrency 4 --max-bytes "$BUDGET"
```

省略 `--credentials` 即使用上述預設路徑。預設 concurrency 4，接受 1–8。
每次重試先對 byte budget 扣除完整物件大小，最多三次 application attempts，
SDK 不另做隱藏重試。預期 `downloaded/resumed/bytes_written/attempted_bytes`、百分比，
最後 `download verified`。下載會產生私人正規化 `$RUN/r2-inventory.json`，供 archive、
capacity-plan 與 reconcile 共用；這份檔案包含 bucket/key，不要公開。
單次預算不足可停在部分完成狀態；重跑**同一指令、同一 inventory、同一 target**
會重新 hash、跳過已驗證檔案，未完成 `.partial` 從整個檔案重新下載。

32-hex ETag：驗 size + MD5；multipart／其他 ETag：驗 size，記錄 SHA256 receipt，
續傳時重驗該 SHA256。這是本機一致性，不代表 multipart 的遠端 SHA256 已獨立驗證。
Get 帶 If-Match；遠端物件若改變，停止並建立新 dated inventory/run，不混用快照。
必要時可將 `--manifest ...` 改為 `--relist`（額外 List 呼叫），使用**全新 RUN**。
既有 normalized inventory 不吻合時拒絕繼續，避免把不同 inventory 混為同一備份。

## 3. Archive + encrypt chunks

```bash
node scripts/backup/capacity-plan.mjs --config "$CONFIG" --target "$RUN" \
  --manifest "$RUN/r2-inventory.json" --max-bytes "$BUDGET"
bash scripts/backup/media-archive.sh encrypt --config "$CONFIG" \
  --input "$RUN/r2-objects" --manifest "$RUN/r2-inventory.json" \
  --target "$RUN/r2-encrypted" --max-bytes "$BUDGET"
```

此處輸入兩次的是**媒體封存密語**，不需 R2 憑證、不連雲端。預期 chunks/count/bytes、
`checksums + decrypt listing verified`。逐一物件與 receipts 先驗證，再建立 deterministic
USTAR chunks（每塊 tar ≤2 GiB），直接 stream 到 AES256 GPG，沒有明文 tar 中繼檔。
保留 `SHA256SUMS`、`archive-manifest.json`（含每物件 SHA256）、summary、file lists 與全部 chunks；
private manifests／lists／receipts 都為 600。單一物件超過 chunk 上限會拒絕，停止人工處理。
Archive 中斷時保留原目錄與 staging，改用全新空目錄，例如 `$RUN/r2-encrypted-retry-1`；
後續指令也改用該目錄。不得覆寫已完成 chunks。

## 4. Verify → 5. sample restore

```bash
bash scripts/backup/media-archive.sh verify --config "$CONFIG" "$RUN/r2-encrypted"
bash scripts/backup/media-archive.sh sample-restore "$RUN/r2-encrypted"
```

Verify 重新 hash 所有 ciphertext，實際解密每塊並比對 tar listing 與私人 manifest。
接著 sample-restore 再驗證，隨機選**一塊**解密至 archive 內新建的 mode 700 暫存目錄，
從該塊隨機抽最多五個物件，核對 size + manifest SHA256；成功／失敗都清掉這個暫存目錄。
預期 `checked_objects` 與 **`restore verified (sample)`**。
這只證明該抽樣本機還原，不能寫成全量還原／R2 回傳／媒體播放已驗收。

全量本機還原（新、空、private 目錄；保留所有原備份）：

```bash
bash scripts/backup/media-archive.sh restore --config "$CONFIG" \
  --target "$RUN/r2-restored-full" "$RUN/r2-encrypted"
```

解密全部 chunks，逐一比對每物件 SHA256；預期 `restore verified (full local)`。
先確認能容納全量明文與 50 GiB reserve。全量失敗會保留部分還原目錄供檢查；
重試使用新的空 target。仍不包含上傳 R2 或 app 播放驗收。

## 6. Optional staging cleanup（明確 opt-in）

只在上面 verify／sample restore 成功且已另存可還原加密副本後，owner 可選擇：

```bash
bash scripts/backup/media-archive.sh verify --config "$CONFIG" \
  --input "$RUN/r2-objects" --remove-staging "$RUN/r2-encrypted"
```

指令會**再次**完成 ciphertext checksums + decrypt listing，全部通過才移除與 archive
manifest 記錄完全相符的同層本機 staging 目錄。缺少 `--remove-staging` 永遠不刪 staging。
遠端物件、encrypted set、inventory、DB 備份一律不受影響；此操作不是 SSD 安全抹除，
也不保證 Windows VHDX 自動縮小。預期 `local plaintext staging removed`。

## Stop conditions and costs

TTY 不可用、空密語／不符、GPG 失敗、格式／權限／路徑錯誤、MD5／SHA256／listing
不吻合、雲端權限拒絕、If-Match 失敗、byte budget 超過或任一磁碟 reserve 不足都停止；
保留完成檔案與原備份，釐清後依上述續傳或 fresh archive 指引處理。不要用刪遠端資料
或擴權解決失敗。不要同時跑其他大量寫入工作，外部程序仍可能消耗空間。

費用估算：R2 egress 免費；標準 storage 的 Class B GET 次數約為待下載物件數
（加 inventory 抽樣與 retries），Class A List 約 `ceil(objects/1000)`／次盤點。
使用既有 JSONL 下載預設不重新 List。實際以帳單與 storage class 為準；其他月份用量、
免費額度餘額與非標準 storage 可能的 retrieval 費不在本工具能力範圍。本次 implementation
只測合成資料，未連雲端、未下載真實媒體。Owner 實跑後才更新狀態矩陣。

## Supabase Storage covers

這是獨立 owner 工作：執行前才於私人 config 補上 `BACKUP_SUPABASE_URL` 與
`SUPABASE_SERVICE_ROLE_KEY`；R2 流程不使用這兩個設定。使用後移除 service-role key。

```bash
node scripts/backup/storage-backup.mjs --config "$CONFIG" --target "$RUN/covers"
node scripts/backup/capacity-plan.mjs --config "$CONFIG" --target "$RUN/covers" \
  --manifest "$RUN/covers/storage-inventory.json" --max-bytes "$BUDGET"
node scripts/backup/storage-backup.mjs --config "$CONFIG" --target "$RUN/covers" \
  --manifest "$RUN/covers/storage-inventory.json" --download \
  --concurrency 2 --max-bytes "$BUDGET"
bash scripts/backup/media-archive.sh encrypt --config "$CONFIG" \
  --input "$RUN/covers/storage-objects" --manifest "$RUN/covers/storage-inventory.json" \
  --target "$RUN/covers/encrypted" --max-bytes "$BUDGET"
bash scripts/backup/media-archive.sh verify --config "$CONFIG" "$RUN/covers/encrypted"
```

List recursively through Storage API only. The `--manifest` download command also
serves as resume; it does not overwrite or relist the inventory. Remove the service
role key from config **after** the downloads finish. Encryption and local reconcile
need no service role key. Do not enable Data API to resolve a Storage access failure.
No cloud integration in this runbook has been executed by the implementation worker.

## Reconcile against the already verified DB backup（A3，本機一次性）

只讀 owner 已驗證成功的新 primary dump（2026-12-24T18:38Z），不連 DB、R2
或 Supabase，不需要公開網址、憑證或 service-role key。Data API／R2 Public
Development URL 保持 disabled。下列路徑只在 owner 私人 terminal 填入，不貼回對話。
不再傳 `--config`；使用明確的非秘密 `--backup-root`。

```bash
BACKUP_ROOT="$HOME/trip-record-backups"
DB_SET="$HOME/trip-record-backups/database/<DB_DIR>"
INVENTORY="$HOME/trip-record-backups/r2/inventory-<INVENTORY_DIR>"
REPORT_DIR="$BACKUP_ROOT/reconcile/<REPORT_DIR>"
install -d -m 700 "$BACKUP_ROOT/reconcile" "$REPORT_DIR"
# 舊 JSONL 沒有 bucket metadata；從 owner 既有紀錄填入，工具不讀雲端憑證。
BUCKET='<R2_BUCKET>'
# 先驗 inputs、700/600 權限、checksum、本機工具與雙磁碟 50 GiB reserve；不問密語。
bash scripts/backup/reconcile.sh --backup-root "$BACKUP_ROOT" --dump-dir "$DB_SET" \
  --kind r2 --manifest "$INVENTORY" --bucket "$BUCKET" \
  --db-snapshot-time '2026-12-24T18:38:00Z' \
  --target "$REPORT_DIR" --report reconcile-photos.json --dry-run
# owner 的 one-shot reconciliation：相同參數，移除 --dry-run。
bash scripts/backup/reconcile.sh --backup-root "$BACKUP_ROOT" --dump-dir "$DB_SET" \
  --kind r2 --manifest "$INVENTORY" --bucket "$BUCKET" \
  --db-snapshot-time '2026-12-24T18:38:00Z' \
  --target "$REPORT_DIR" --report reconcile-photos.json
```

第二支指令要求互動 TTY，隱藏輸入 **DB dump 的 GPG 密語**（可與媒體密語不同）。
SHA256 → GPG decrypt → `pg_restore --data-only --table=trip_photos` → COPY parser
全部走 pipe，沒有明文 SQL staging。只處理 dump 中實際出現並通過欄名檢查的欄位。
Production `trip_photos`／`trips` 指紋為 DIFF；逐欄 catalog **尚未驗證**，工具不推測
額外欄位，缺少 `id,trip_id,url,storage_path,is_storage` 時停止，不當成零筆資料。

`--manifest` 也接受媒體流程的
`~/trip-record-backups/media/<MEDIA_DIR>/r2-inventory.json`。舊版 normalized JSON
沒有時間時，須另傳 `--inventory-snapshot-time '<ISO_TIME_FROM_OWNER_RECORD>'`；
不可用物件 lastModified 或檔案 mtime 替代。舊 JSONL 使用私人 `summary.json` 的
`generatedAt`（盤點完成時間），標示 `inventory_time_source=inventory_completion`。
新版 inventory 記錄 provider、bucket、盤點開始 `snapshotTime`。舊 JSONL 的 bucket
標示 `bucket_verification=owner_attested`；新版由 manifest 核對。metadata 與 `--bucket`
不符、物件混 bucket/provider、重複 key、數量或 bytes 不符均拒絕。

無 `--legacy-origin` 時，任何 HTTPS URL 的原始 path 解碼後通過 hotfix 共用安全函式
即可作候選引用；先檢查 raw path，避免 URL parser 抹掉 traversal。可加
`--legacy-origin 'https://<FORMER_PUBLIC_ORIGIN>'` 限制候選 R2 URL 的來源；不需要啟用
舊公開入口。來源只按 `legacy_origins.r2_dev_like/configured/supabase_storage/other_external`
彙總，不列 hostnames、URLs、keys 或 row ids。任意安全外部 URL 可能是假候選，須由
owner 檢查私人報告，不代表已確認 R2 所有權。

Console 僅彙總 JSON，重點欄位：

| 欄位 | 解讀 |
|---|---|
| `unsafe_references` | key／URL path 有 traversal、反斜線、絕對路徑、query/hash 等不安全內容；不當成可簽名 key |
| `trip_prefix_mismatch` | key 含 `trips/<trip_id>/...` 旅程前綴，但與該 row 的 trip_id 不符 |
| `trip_prefix_status` / `trip_prefix_not_applicable` | legacy key 無該 scheme 時標示 not_applicable；缺 trip_id 為 unverified，不猜測 |
| `shared_references` | 同 provider/bucket/key 被多筆 row 引用的 key 數，含同旅程與跨旅程 |
| `duplicate_references` | 各旅程內超過第一筆的重複引用數；沒有 trip_id 不臆測重複 |
| `missing_originals` / `missing_thumbnails` | R2 唯一候選原檔／可推導圖片縮圖不在 inventory 的 key 數；影片不推導縮圖 |
| `orphan_objects` / `orphan_thumbnails` | 本次快照無引用的 R2 原檔（含 video／其他）與縮圖；不得據此刪除 |
| `video_references` / `video_objects` / `missing_videos` / `orphan_videos` | 影片 row 引用／inventory 物件／遺失 row／無引用物件數 |
| `is_storage_rows` / `supabase_storage_rows` | flag 原始筆數／flag 且 URL 映射到 Supabase Storage 的筆數；歷史 flag 亦可能指 R2 |
| `storage_rows_with_object` / `storage_missing_originals` | 提供 Storage inventory 且 bucket 相符後核對的 row 數 |
| `storage_unchecked_rows` / `storage_bucket_mismatch` / `storage_path_mismatch` | 未核對、inventory bucket 不符、URL key 與 storage_path 不符，需人工覆核 |
| `rows_with_object` / `rows_missing_object` | R2 row 計數；包含重複引用，與唯一 key 數不同 |
| `db_snapshot_time` / `inventory_snapshot_time` / `skew_seconds` | 兩份快照時間與絕對時間差（秒） |

歷史 R2 inventory 約 17:18Z、DB 約 18:38Z，預期約 **4,800 秒／80 分鐘** skew；
以 manifest 與 owner 的精確時間為準。期間新增／刪除會造成少量 missing／orphan，
不能只憑計數宣告 PASS/FAIL，也不能宣稱這些差異全由 skew 解釋。零差異不證明還原、
權限或播放成功。失敗 exit code 表示格式、權限、checksum、工具或執行錯誤。

可省略 `--report` 只看彙總。指定報告時，既有 `--target` 必須為 BACKUP_ROOT 內的
700 子目錄，每層禁止 symlink；報告 600、不覆寫。名稱遵守
`^reconcile-[a-z0-9]+(?:-[a-z0-9]+)*\.json$` 且總長 ≤64 字元；
只允許小寫英數與段間單一連字號，禁止斜線及副檔名以外的點。
標準名稱為 `reconcile-photos.json`（R2 照片）與 `reconcile-covers.json`（Storage 封面）；
舊 `reconcile-r2.json`、`reconcile-storage.json` 仍合法。私人報告包含 row ids／keys，
只留本機供追查，勿印出或分享。不要把 report 放到 Git。

若有本機 Supabase Storage inventory，加上以下選項核對照片 URL 對應 bucket；
Storage inventory 也必須有時間，舊版可補 owner 的明確紀錄：

```bash
# 加到上述 r2 reconciliation 命令（不需要 service-role key）：
# --storage-manifest "$BACKUP_ROOT/media/<MEDIA_DIR>/storage-inventory.json" \
# --storage-snapshot-time '<STORAGE_INVENTORY_ISO_TIME>'
```

錯誤 console 保持 `{"state":"error","exit_code":28,"code":"INVALID_REPORT_NAME","hint":"…"}`
彙總格式；numeric exit codes 保持既有定義，穩定 code／安全提示見
[CLI 稽核與錯誤碼表](../reports/BACKUP_CLI_AUDIT_20261225.md)。

獨立封面盤點可將 `--kind storage --manifest <PRIVATE_STORAGE_INVENTORY>` 搭配
`--bucket trip-covers`、DB 時間與 inventory 時間，報告名改成 `reconcile-covers.json`。
封面使用 `trips.id/cover_url`，照片使用 `trip_photos`，均不修改資料。實際封面指令：

```bash
bash scripts/backup/reconcile.sh --backup-root "$BACKUP_ROOT" --dump-dir "$DB_SET" \
  --kind storage --manifest "$RUN/covers/storage-inventory.json" --bucket trip-covers \
  --db-snapshot-time '2026-12-24T18:38:00Z' \
  --target "$REPORT_DIR" --report reconcile-covers.json --dry-run
```

DB 時間只對上述已驗 primary；更換 dump 時須同步換時間。dry-run 通過後移除該旗標才會詢問密語。

## A4：plaintext staging cleanup 預演與 off-site 清單

```bash
node scripts/backup/cleanup-plan.mjs --backup-root "$BACKUP_ROOT" --config "$CONFIG" --days 7 --dry-run
node scripts/backup/offsite-list.mjs --backup-root "$BACKUP_ROOT" \
  --output "$REPORT_DIR/offsite-files.json" --dry-run
node scripts/backup/offsite-list.mjs --backup-root "$BACKUP_ROOT" \
  --output "$REPORT_DIR/offsite-files.json"
```

Cleanup **永不刪除**，不讀密語。只提議超過 N 天（含目錄內檔案最新 mtime）、與
同 run 的加密 archive manifest 逐原檔 size/SHA256 相符，而且 ciphertext checksums
全部正確的 `r2-objects`／`storage-objects`。不完整、變動、多出檔案、無相符加密副本
皆保留並累計 `review_required`。輸出 `directories/files/bytes/commands`；commands
是 owner 日後人工執行的既有 `media-archive.sh verify ... --remove-staging` 完整命令，
`--config` 只用來填入命令，不會讀取設定；省略時使用預設私人設定路徑。人工命令仍會要求 TTY 密語、重驗
解密 listing 與 staging，全部通過才刪明文。Cleanup 的 checksum 比對本身不等於
解密／還原驗證；先確認離站副本可還原。保留所有舊／failed／partial DB dumps。

Off-site generator 只寫 600 私人清單、console 只列數量，不執行複製或網路操作。
列出完整且 ciphertext checksums 相符的 DB `public.dump.gpg`／媒體 chunks、
`SHA256SUMS`、必要 archive manifests／summary／file lists、同 run inventory，另含
唯讀 inventory run 的 `manifest.jsonl`／`summary.json`。缺少 checksums／未完成集合
不作為可複製 encrypted set；既有 checksum 損壞則停止。清單不含明文照片、影片、SQL、
.env、設定、憑證或 receipts。Manifest／lists 本身是**私人未加密 metadata**，可含 keys；
離站應放在 owner 控管的加密媒體／容器內，不公開上傳。這份清單不涵蓋 Auth export、
provider 設定或密語保管，也不證明離站複製已完成。

## New public DB backup, only if needed

The existing owner backup is already executed and integrity verified. To reverify
without modifying it, or create a **new** set with a 1 GiB ciphertext budget:

```bash
bash scripts/backup/db-public-backup.sh verify --config "$CONFIG" "$DB_SET"
bash scripts/backup/db-public-backup.sh backup --config "$CONFIG" --max-bytes 1073741824
```

New backup prompts for encryption secret + confirmation, then `pg_dump -W` prompts
for the DB password. TLS must verify against the local configured CA. Expected
13 tables and six historical baseline counts: trips=6, trip_members=5, groups=3,
trip_itinerary=118, trip_expenses=100, trip_photos=543. Changed counts produce REVIEW
(exit 2), preserve artifacts and need owner review. Neither command proves restore.
