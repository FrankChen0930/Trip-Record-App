# Backup and recovery — 2026-12-25

Production **Data API / PostgREST is disabled by the owner and must stay disabled**.
These backup tools never call `/rest/v1`. PostgreSQL dump access, Storage API and
R2 S3 access are separate. Only the owner runs commands that contact those services.
No task in this work-line read application `.env.local`, connected to production,
or changed an existing backup. The inferred repository migration remains inferred.

| Source | Tool ready | Executed | Integrity verified | Restore verified |
|---|---|---|---|---|
| DB, **public only** | Yes; Docker owner-run restore drill tooling ready | **Owner: 2026-12-24** | **Owner: PASS**, new PRIMARY encrypted public-schema dump | **Owner: PASS** — isolated faithful／compatibility drill; app usability not verified |
| R2 originals / thumbnails / videos | Yes; inventory/download/archive/verify/sample/full local restore | **Owner: 2026-12-24/25 PASS**, 1078 objects / 826,024,241 bytes | **Owner: PASS**, ciphertext checksums + decrypt listing | **Owner: sample PASS (5 objects)**; optional full local restore not yet run |
| Supabase Storage (`trip-covers`, `trip-photos`) | Owner manual backup complete; repository helpers available | **Owner: PASS**, 1 object / 2.60 MB + 3 objects / 10.42 MB | **Owner: PASS**, GPG AES256 + SHA-256 + compare with originals | **NOT VERIFIED**, comparison does not establish a full service restore |
| Auth users / identities | Export scope decision pending; public dump excludes Auth | **NOT YET RUN** | **NOT VERIFIED** | **NOT VERIFIED** |

Earlier 2026-12-25 local validation (historical; superseded by the final checks below): `npm run test:scripts`
exited 1 (47/50 pass; all eight new R2 flow tests pass). Three existing subprocess
stdout assertions fail in this environment: recovery `schema-mode`, isolated Next
env loading, and isolated wrapper child env. The isolation test file also reproduces
its two failures when run alone. `npm test` passes 37/37; typecheck and
`npx eslint scripts` exit 0 (no ESLint diagnostics). These results use synthetic
files only; no real credentials, application env files or cloud access were used.

These are four distinct states. The owner's already verified encrypted dump is under
`~/trip-record-backups/database/`, containing `public.dump.gpg` and
`SHA256SUMS`. **Never modify, move or delete it. Leave the two earlier failed/partial
backup directories alone as well.** Their existence is not successful backup evidence.
No private directory names, row data, object keys, URLs or personal identifiers belong
in published reports. Public table/schema/role identifiers and aggregate counts are safe.

## Private configuration

Owner setup and exact per-run commands are in [MEDIA_BACKUP_RUNBOOK.md](MEDIA_BACKUP_RUNBOOK.md)
and [RESTORE_DRILL_RUNBOOK.md](RESTORE_DRILL_RUNBOOK.md). Copy
`scripts/backup/backup.env.example` to `~/.config/trip-record-backup/backup.env`.
Use mode **600**, owner=current user; config and backup directories mode **700**.
Specify `--config` explicitly. Config must be a small regular file named `backup.env`,
outside this repository after realpath resolution. Backup root must also be outside
this repository. Targets must be beneath that root; symlink object paths are refused.
The file is parsed as literal `NAME=value`, never sourced or evaluated. Use absolute
paths; no `$HOME` or `~` expansion. Unknown/duplicate names are refused.

| Config names | Purpose |
|---|---|
| DB_HOST, DB_USER, DB_PORT, DB_NAME | DB endpoint, no password in config; `pg_dump -W` prompts |
| DB_CA_PATH | Local trusted CA; `PGSSLMODE=verify-full` is mandatory |
| BACKUP_ROOT | Private root for new backup sets and sanitized drill reports |
| Separate `r2-credentials.gpg`: R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT, R2_BUCKET_NAME | AES256 encrypted four-line file; tty → GPG fd 3 → memory only; single-bucket Object Read token |
| R2_PUBLIC_URL | Optional exact media origin for legacy URL-only row mapping; absent means no guessing |
| BACKUP_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Storage API only, bucket `trip-covers` |

The Storage service role key is **highly privileged**. Prefer adding it only for the
owner's cover-backup run, then removing it from this local config. Never put credentials
in argv, terminal logs, Git or chat. No passphrase file is used: the interactive tools read a
secret from the interactive tty, pass it to GPG on **fd 3**, and unset it on exit.
The backup secret and its confirmation are never exported or passed in argv. Keep a
separate recoverable copy in a password manager. GPG uses an isolated temporary home,
`--no-options`, no cache and AES256. `umask 077`, `ulimit -c 0` apply in every shell tool.

## Tools

| Entry point | Behavior |
|---|---|
| `db-public-backup.sh backup` | `pg_dump 17 -W`, custom public-schema archive, TLS CA verification, bounded ciphertext `.partial` then rename, SHA256SUMS and local streaming verification |
| `db-public-backup.sh verify` | Reads an existing set without modifying it; checksum → GPG decrypt → `pg_restore --file=-` → aggregate table/COPY counts |
| `db-public-backup.sh gpg-selftest` | Offline random-file encrypt/decrypt roundtrip with a throwaway secret; no config or user secret |
| `r2-readonly-inventory.mjs` / `r2-inventory.mjs` | Encrypted credentials; primary JSONL inventory adds small ranged GET samples; legacy normalized JSON entrypoint lists only; pagination guard; private inventory of key/size/etag/last_modified, aggregate kind and prefix-shape summary |
| `capacity-plan.mjs` | Budgets download + ciphertext + staging; refuses if cap or either disk reserve would be exceeded |
| `r2-download.mjs` | JSONL manifest by default, optional `--relist`; GetObject with If-Match, bounded concurrency 1–8 (default 4), three application attempts, whole-file resume, `.partial` then rename, local SHA256 receipts |
| `storage-backup.mjs` | Storage API recursive listing and optional guarded download; `--manifest` resumes without relisting; no PostgREST |
| `media-archive.sh encrypt / verify / sample-restore / restore` | Verified objects + SHA receipts into deterministic USTAR chunks (≤2 GiB tar each), streamed to GPG, SHA256SUMS, exact decrypt/list checks, random chunk SHA256 sample restore, full local restore; verify-gated `--remove-staging` only |
| `reconcile.sh` | Existing encrypted dump → data-only selected-table COPY stream → in-process parser → counts only; no plaintext SQL on disk |
| `restore-drill.sh` | Throwaway normal-user PG17 cluster, unix socket only, prerequisite stubs, public restore, aggregate JSON/Markdown reports and automatic stop |
| `manifest.mjs / verify.mjs` | Optional whole-set private SHA256 manifest and object comparison |

Old `db-dump.mjs`, `encrypt.mjs`, `decrypt.mjs`, `restore-drill.mjs` live entrypoints
now refuse and direct operators to the tty shell tools. Their former passphrase-file
and database-URL restore flows are retired. `--dry-run` on the existing Node entrypoints
remains offline (no config/network/output files). `--env-file` is not an alternative to
`--config`. Fixed disk reserve is 50 **GiB**; a smaller legacy flag cannot lower it.

## Capacity, resuming and integrity limits

Every bulk job checks the backup filesystem **and mounted `/mnt/d`**, preserving
50 GiB on both and budgeting planned work. No manual free-space override is accepted.
WSL's virtual free space does not establish Windows D: free space. Historical 79 GB
figures are not current measurements. VHDX space is not automatically reclaimed by
Linux deletion. Concurrent unrelated disk writes can still cause failure.

`--max-bytes` is a positive job budget, not an inventory count. The planner includes
download bytes, encrypted output with headers/receipts and conservative staging;
archive production actually streams tar and avoids a plaintext staging tar. Each
attempted file reserves its full byte size against the download run budget; retries
also consume it conservatively. Verified existing files consume no download budget.
A very small budget may stop a run; repeat the **same inventory and target** with a
sufficient budget. Download checks remaining unverified bytes before transfer and during streaming; existing verified files consume no new space budget.
The cluster drill monitors space/size while restoring and checks again afterward.

A 32-hex single-part ETag is checked as MD5. Multipart/other ETags are **not MD5**:
exact size + SHA256 receipt recorded after download establishes local consistency,
not independent remote cryptographic integrity. Corruption of same-size local files
invalidates resume. No partial-byte range continuation; interrupted files restart.
Inventories are not immutable cloud snapshots; a changing remote set may require a
new dated inventory. There is **no remote Delete/Put/Copy command path** in R2 backup
modules, protected by a source regression test. Storage listing uses POST read
operations; no upload/delete endpoint is used.

Encryption refuses an existing/nonempty archive target. After interruption, keep
that directory and use a fresh archive target; reuse verified downloaded objects.
Plaintext staging is retained unless the owner explicitly runs verify with `--remove-staging --input`; a successful reverify is required before local removal. Manifests
with keys stay mode 600 in the private backup directory. Cipher hashes authenticate
local consistency only; retain an independent checksum copy and verified encrypted
copy offline. SSD/WSL deletion is not secure erasure. Preserve old backups. Optional local staging cleanup is documented in the media runbook.

## Reconciliation rules and scope

App sources: `app/api/photos/presign/route.ts`, `features/photos/api.ts`,
`features/photos/lib/keys.ts`, `scripts/backfill-thumbs.mjs`, `features/trips/api.ts`.
R2 keys are `trips/<trip-id>/day<0..99>/<filename>.<extension>`. For `is_storage=true`,
`storage_path` is authoritative; URL-only legacy rows map only with an exact configured
R2 origin. Invalid storage paths are counted as unmapped/missing; external links are
counted separately, never downloaded. The thumbnail rule is **remove the final
extension and append `_thumb.webp`**, preserving the stem/case; videos `.mp4/.mov`
(case insensitive) do not require thumbnails. Imported stems may contain underscores.
No attempt is made to recreate missing media or thumbnails.

Photos extraction retains only id/url/storage_path/is_storage/created_at in memory.
Counts include rows, matched/missing row objects, distinct expected thumbnails,
missing/orphan thumbnails, orphan non-thumbnail objects, duplicate references (extra
references beyond the first), external URLs, storage rows and unmapped storage rows.
Orphan counts compare one dump snapshot to one inventory, so review timestamp skew.
**543 photo rows never implies 543 objects**: duplicates, external links, thumbnails
and orphan files all change cardinality.

Covers use `trips.cover_url`, exact Supabase origin and
`/storage/v1/object/public/trip-covers/covers/<filename>`. The app generates those
keys through `uploadCover`. Other/external cover URLs count separately. Reconciliation
reports never contain keys or URLs. Public-schema backup excludes Auth accounts,
identities/sessions, platform schemas and external service settings. A successful
public restore with auth UUID dependency stubs does not verify login, complete
Supabase service recovery, or uploading/playing back media.


## 2026-12-25 addendum — owner-run evidence and recovery boundaries

本節以 owner 實際執行並驗證的回報更新狀態；本次 worker 未連線雲端，也未重新讀取私人備份。

- **Storage 備份完成**：`trip-covers`（1 object、2.60 MB）與 `trip-photos`（3 objects、10.42 MB）由 owner 手動備份，GPG AES256、SHA-256、與原檔比較皆 PASS。兩個 buckets 均為 PRIVATE，`storage.objects` RLS 已開啟。
- **Storage 緊急封鎖持續有效**：保留 7 條 legacy PERMISSIVE policies，其中 4 條無條件 TO PUBLIC 的 SELECT／INSERT／UPDATE／DELETE。Owner 新增 RESTRICTIVE FOR ALL TO anon, authenticated 的 `trip_record_emergency_lockdown`，條件為 `bucket_id NOT IN ('trip-covers', 'trip-photos')`。Owner 驗證 anon／authenticated 各見 0 files，admin 見 4。Production write／delete／API 行為尚未驗證；hotfix 隔離測試不等於正式驗證。替代 policies 套用並驗證前，必須保留 lockdown。
- **R2 備份完成**：Standard、APAC；Public Development URL DISABLED、無 custom domain。Owner 2026-12-24/25 唯讀 inventory PASS，下載 1078 objects／826,024,241 bytes，加密為 1 chunk，checksum + decrypt listing PASS，抽樣還原 5 objects PASS。`sample-restore` 內部會重跑完整 verify，等同 standalone Step 4。密文 791 MiB、整個目錄 1.6 GiB，完成後 D: 可用 76 GiB；這是歷史量測，後續執行仍須保留 50 GiB 加 required bytes。明文 staging 依 owner 決策保留，不自動刪除。完整本機媒體還原尚未跑，屬可選。
- **DB**：2026-12-24 public-schema 加密 dump 完整性 PASS；Docker owner-run drill 工具就緒，synthetic 與 real drill 都尚未執行。Auth users／identities 尚待決定匯出範圍，不在 public dump 中。
- **可用性限制**：Data API 由 owner 停用，hotfix RLS 套用並驗證前必須保持停用，僅 owner 可重新開啟；應用目前無法正常運作。R2 公開 URL 停用後，照片顯示須等待 hotfix signed URLs 部署。

媒體工具在詢問密語前檢查目錄、manifest、owner／700／600 權限、checksum、GPG／tar 與容量。工具只對自己新建目錄明確 chmod 700；既有目錄權限不符會拒絕並顯示 `chmod 700`／`chmod 600` 建議，`<directory>`／`<file>` 為隱私佔位符，請在私有終端換成對應輸入。錯誤代碼：20 ARCHIVE_DIR_MISSING、21 MANIFEST_MISSING、22 PERMISSION_DENIED、23 PERMISSION_TOO_OPEN、24 CHECKSUM_MISMATCH、25 DECRYPTION_FAILED、26 INSUFFICIENT_DISK_SPACE、27 TTY_REQUIRED、28 CONFIG_INVALID、70 UNEXPECTED_ERROR。GPG status 無法區分時明示「wrong passphrase or damaged file」。v1 archive 格式維持相容；純合成的修改前 fixture 驗證不涉及私人備份。


2026-12-25 本次 worker 最終離線驗證：`npm run test:scripts` **61/61、exit 0**（沙箱初跑 subprocess EPERM／空輸出；取得自動核准後於沙箱外重跑合成測試，全數通過）；`npm test` **42/42、exit 0**（runner 報告）；`npm run typecheck` **exit 0**；`npx eslint scripts` **exit 0、零診斷**；`bash -n scripts/backup/*.sh` 及逐檔檢查 **5/5、exit 0**；`git diff --check` **exit 0**。新增 5 個測試涵蓋提示前錯誤、owner／permissions、umask、去敏輸出及修改前 v1 fixture 的驗證／錯誤密語／完整本機還原。未連線雲端、未讀取真實設定、未修改既有備份，未 commit。

## 2026-12-25 addendum — owner-confirmed DB backup / restore PASS

本節取代上方較早的 DB drill pending／NOT VERIFIED 紀錄；證據來自 owner 回報，worker 未讀取真實備份或報告、未連線服務。

- **0.3 DB 備份與還原 PASS（public-schema、隔離演練範圍）**：owner 於 2026-12-24 建立新的加密 public-schema dump（批次 timestamp `20261224T183837Z`），作為 PRIMARY baseline；較早 dump 的密語無法確認，因此建立新副本。舊成功、failed／partial dumps 全部保留，沒有刪除。分類位置僅記 `~/trip-record-backups/database/`。
- Synthetic **PASS（exit 0）**；新 dump real drill **PASS**，image `postgres:17.6`、`server_version_num=170006`，faithful／compatibility 兩模式各 **0 restore errors**。Faithful：`data_restore=pass`、`schema_objects=pass`、`permissions_acl=pass`（ACL restored）；compatibility（`--no-owner --no-acl`）：data／schema pass，permissions `not_verified`。兩模式 `external_dependencies=not_verified`、`app_usability=not_verified`。Teardown **PASS**，無殘留 containers。
- 已還原 13 public tables；13 PK、14 FK 全 validated、0 orphan rows；唯一外部 FK 為 `trip_members.user_id → auth.users`。3 unique、2 check constraints；17 indexes、0 invalid；0 sequences（UUID PK）、0 triggers、0 public functions。Extensions：pgcrypto、plpgsql、uuid-ossp；extension reference inventory 不完整，外部依賴仍未驗證。
- 13 表 RLS 全 disabled；anon、authenticated、service_role 各自對每表持有全部 8 種 table privileges。這是 dump 還原事實，不是安全上線狀態。Data API 維持 disabled、Storage lockdown 保留，待 owner release gates。
- R2 inventory 為 2026-12-24T17:18Z，新 DB dump 為 2026-12-24T18:38Z，約 **80 分鐘 snapshot skew**。Reconcile 必須記錄此時間差，小幅差異須依快照時間解讀，不能直接推定物件遺失。

DB PASS 不涵蓋 Auth users／identities、完整 Supabase services、外部依賴或應用可用性。Phase 0 整體仍 **PARTIAL**：Auth export scope、Storage service restore、完整 local Supabase integration、正式／實機功能驗收、其餘雲端盤點與治理項目依原清單追蹤；完整本機媒體還原屬可選。R2 sample restore 已 PASS。真實欄位 catalog 與 inferred baseline 的校正仍待完成。
