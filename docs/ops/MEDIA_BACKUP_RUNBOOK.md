# Owner media backup runbook

Run from an interactive WSL terminal in this worktree. Production-touching commands
are for the **owner only**. Leave Data API disabled; all database references below
read the existing encrypted dump locally. No application env file is read.

## R2：一次設定（互動式 WSL terminal）

```bash
cd /home/frank/projects/travel-record-project/my-trip-app
umask 077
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
輸出私人 `inventory-<timestamp>/manifest.jsonl` 與 `summary.json`（600）。
在自己 terminal 依剛產生的目錄填入下列路徑，勿選部分／失敗的 inventory。

```bash
INVENTORY="$HOME/trip-record-backups/r2/inventory-<timestamp>"
cat "$INVENTORY/summary.json"
RUN="$HOME/trip-record-backups/media/$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 700 "$RUN"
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

## Reconcile against the already verified DB backup

Choose the existing **successful** directory privately; do not choose a failed/partial
one. Replace the placeholder in your terminal only. No DB connection is made.

```bash
DB_SET="$HOME/trip-record-backups/database/<successful-timestamp>"
bash scripts/backup/reconcile.sh --config "$CONFIG" --dump-dir "$DB_SET" \
  --kind r2 --manifest "$RUN/r2-inventory.json" --target "$RUN" \
  --report reconcile-r2.json
bash scripts/backup/reconcile.sh --config "$CONFIG" --dump-dir "$DB_SET" \
  --kind storage --manifest "$RUN/covers/storage-inventory.json" --target "$RUN/covers" \
  --report reconcile-storage.json
```

Each prompts for the **dump's** passphrase, which may differ from the media secret.
Checksum → decrypt → pg_restore data-only selected table → COPY parser stays in a
pipe; plaintext SQL never lands on disk. Expected output is counts only. Nonzero
missing/orphan/duplicate values require review, including snapshot timing and
external links; they do not justify deletion or generating missing content. Report
creation refuses to overwrite: omit `--report` to repeat a console-only check.

Stop on checksum/decrypt/parser errors, disk refusal or changed remote objects. Keep
all existing dumps, partial directories and current staging. Copy only verified
ciphertext, required private manifests and independent checksum records to an
owner-chosen offline destination; do not publish private manifests. Restore uploads
and media playback validation remain separate owner work.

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
