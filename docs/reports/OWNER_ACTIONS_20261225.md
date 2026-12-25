# Owner actions — 2026-12-25

這是 owner 待辦，不是執行授權。文件 worker 沒有連線任何服務或執行下列指令；正式設定／SQL／部署 **一律等 owner 明確決定**。維持 Data API OFF、Storage private／lockdown、R2 public delivery OFF。不要直接套 inferred baseline、舊 p2b 或 Phase 1／2 draft SQL。

所有 `<...>` 皆需 owner 在私有 terminal／Dashboard 自行替換；不可原樣執行有 placeholder 的命令。私人備份位置統一以 `~/trip-record-backups/<category>/<RUN_DIR>` 表示，不公開實際 run directory、hosts、project refs、bucket keys、成員資料或 secrets。回傳只限 sanitized metadata／counts／SQLSTATE／PASS/FAIL；不要貼完整 dump、DDL 原文中的私人 literals、raw error、token 或 signed URL。

本清單不要求讀取任何真實 `.env*` 或 credential 檔案。既有加密副本不更動，密語只在既有工具的隱藏 TTY 輸入，不放參數、環境變數、對話或 Git。無需 R2 credential passphrase 的本機工作不要解開 R2 credentials。

## P0-1：取回 8 DIFF tables 的 metadata

- **操作目的**：消除 hotfix／Phase 1／2 的正式欄位未知；fingerprint 不是逐欄確認。依 [Schema](../database/SCHEMA.md)、[Hotfix runbook §1.1](../hotfix/HOTFIX_1_0_RUNBOOK.md#11-先核欄位相容性unverified-release-blocker) 與規格 §0.1／§2.1／§7.2。
- **執行環境**：owner 私有 Supabase Dashboard → SQL Editor；使用有 catalog 讀取權限的管理角色。保持 Data API Disabled。
- **完整可複製 SQL**（只讀 metadata、不查 rows）：

```sql
begin read only;

select table_schema, table_name, ordinal_position, column_name,
       data_type, udt_schema, udt_name, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'trip_accommodations', 'trip_bucket_list', 'trip_expenses',
    'trip_members', 'trip_itinerary', 'trip_member_ticket_status',
    'trip_photos', 'trips'
  )
order by table_schema, table_name, ordinal_position;

select n.nspname as table_schema, c.relname as table_name,
       con.conname as constraint_name, con.contype as constraint_type,
       con.convalidated as validated,
       pg_get_constraintdef(con.oid, true) as definition
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'trip_accommodations', 'trip_bucket_list', 'trip_expenses',
    'trip_members', 'trip_itinerary', 'trip_member_ticket_status',
    'trip_photos', 'trips'
  )
order by n.nspname, c.relname, con.conname;

select schemaname, tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in (
    'trip_accommodations', 'trip_bucket_list', 'trip_expenses',
    'trip_members', 'trip_itinerary', 'trip_member_ticket_status',
    'trip_photos', 'trips'
  )
order by schemaname, tablename, indexname;

commit;
```

- **所需密語類型**：none（使用既有 Dashboard session，不交出登入資料）。
- **預期成功結果**：三組 metadata，八表完整欄名／型別／nullable／default、constraint defs 與 indexes。Owner 在私下先檢查 literals、comments／自訂名稱是否含身份、email、host、project ref；以 `<REDACTED_LITERAL>` 等取代，保留非敏感結構。把三組 sanitized 結果按「columns／constraints／indexes」分開貼回 coordinator；不要貼 rows 或 schema dump。這不取代 runbook 對 auth／storage 及其他相依的完整檢查。
- **失敗處理**：任一表缺失、unknown uploader／owner、型別或 FK 不相容，保持 OFF，回報 sanitized metadata／SQLSTATE，交 coordinator review；不自行補欄、改 policy 或刪 guard。去識別化遮掉的技術資訊需標示未知，不推測。
- **是否影響正式環境**：否；只讀 catalog，有查詢負載，不改資料／權限。

## P0-2：hotfix read-only preflight

- **操作目的**：核對 aggregates、policy fingerprint、publication／replica identity，確認 drift guard 的正式前提。
- **執行環境**：同一 owner Supabase SQL Editor，以 postgres；每份檔案獨立執行。
- **完整可複製指令或 Dashboard 路徑**：在本機 repo 以編輯器開啟 [preflight_readonly.sql](../../supabase/hotfix/preflight_readonly.sql)，將完整內容貼 SQL Editor → Run；再獨立貼 [storage_policy_preflight_readonly.sql](../../supabase/hotfix/storage_policy_preflight_readonly.sql) → Run。兩檔各自帶 read-only transaction；不要與 forward SQL 混貼。細節依 [runbook §1.2](../hotfix/HOTFIX_1_0_RUNBOOK.md#12-跑兩份唯讀檔)。
- **所需密語類型**：none。
- **預期成功結果**：重複 user/email 為 0、active admin 至少 1、無未解關聯異常；初始 Storage 7 legacy permissive＋1 emergency restrictive 精確 MATCH；publication／replica identity 有 metadata。回傳 sanitized counts、MATCH/DRIFT、SQLSTATE；不傳 UID／email／keys。
- **失敗處理**：DRIFT 或未知權限／相依就 STOP，維持 Data API OFF／lockdown，不改 override、不刪未知 policy。套 hotfix 後 initial fingerprint 預期不同，屆時用相應檔自己的 guard；不要硬求舊 preflight MATCH。
- **是否影響正式環境**：否；metadata／aggregate 唯讀查詢，不套 SQL migration。

## P1-1：真備份 reconcile（先 dry-run，再本機一次性 run）

- **操作目的**：比較 DB 引用與 R2 inventory，量化 unsafe／prefix／shared／missing／unreferenced；保留約 80 分鐘 snapshot skew，不把差異直接當資料遺失。Owner 尚未做這步。
- **執行環境**：WSL 主 repo，正常使用者、互動 TTY，既有 PG17 相容 pg_restore／GPG；只用已驗證的加密 primary dump 與本機 inventory，不連雲端。依 [Media backup runbook 的 Reconcile 節](../ops/MEDIA_BACKUP_RUNBOOK.md#reconcile-against-the-already-verified-db-backupa3本機一次性)。
- **目錄權限**：owner 已將 reconcile 目錄設為 700；各層子目錄仍由 preflight 驗證，不自動修寬權限。
- **完整可複製指令**（先在私下替換路徑及 bucket placeholder）：

```bash
cd $HOME/projects/travel-record-project/my-trip-app
BACKUP_ROOT="$HOME/trip-record-backups"
DB_SET="$BACKUP_ROOT/database/<RUN_DIR>"
INVENTORY="$BACKUP_ROOT/r2/<RUN_DIR>"
REPORT_DIR="$BACKUP_ROOT/reconcile/<RUN_DIR>"
BUCKET='<R2_BUCKET>'
df -Pk /mnt/d
install -d -m 700 "$BACKUP_ROOT/reconcile" "$REPORT_DIR"
bash scripts/backup/reconcile.sh --backup-root "$BACKUP_ROOT" --dump-dir "$DB_SET"   --kind r2 --manifest "$INVENTORY" --bucket "$BUCKET"   --db-snapshot-time '2026-12-24T18:38:00Z'   --target "$REPORT_DIR" --report reconcile-photos.json --dry-run
```

僅在 dry-run 通過、D: ≥50 GB 且兩側符合工具 50 GiB reserve 後，再執行：

```bash
bash scripts/backup/reconcile.sh --backup-root "$BACKUP_ROOT" --dump-dir "$DB_SET"   --kind r2 --manifest "$INVENTORY" --bucket "$BUCKET"   --db-snapshot-time '2026-12-24T18:38:00Z'   --target "$REPORT_DIR" --report reconcile-photos.json
```

舊 JSONL run directory 由工具讀 inventory completion time；若改用沒有時間的 normalized JSON，兩條命令均加 `--inventory-snapshot-time '<OWNER_RECORDED_ISO_TIME>'`，不能用 mtime 或 lastModified 代替。上述 DB 時間只對目前已驗 primary；換 dump 時同步換為真實 backup snapshot time。Storage 比對依 runbook 同節以 `--kind storage`、對應本機 manifest／bucket／snapshot time **另跑**；不提供 service-role credential。

- **所需密語類型**：dry-run = none；run = DB backup passphrase。不需要 R2 credential passphrase 或 media archive passphrase。
- **預期成功結果**：dry-run 通過；run 產生 mode-600 私有報告及安全 counts，保留 snapshot skew／bucket verification provenance。只貼 summary counts／分類與 PASS/FAIL，明細 paths／keys／ids 留在私人目錄。
- **失敗處理**：checksum、解密、bucket／inventory 不符、缺必要欄位／unknown snapshot、空間不足就停止，保留原備份；不當成零資料，不連正式補抓，不自動刪雲端物件。差異由 coordinator review。
- **是否影響正式環境**：否；離線只讀既有備份與 inventory，僅寫本機私人報告。

## P1-2：cleanup-plan dry-run 與 off-site 清單

- **操作目的**：找出可供人工評估的明文 staging，整理完整加密備份集合；**不執行刪除或 off-site 傳輸**。
- **執行環境**：同一 WSL repo，正常使用者；可沿用 P1-1 的變數或重新設定如下。依 [Media backup runbook A4](../ops/MEDIA_BACKUP_RUNBOOK.md#a4plaintext-staging-cleanup-預演與-off-site-清單)。
- **完整可複製指令**：

```bash
cd $HOME/projects/travel-record-project/my-trip-app
BACKUP_ROOT="$HOME/trip-record-backups"
REPORT_DIR="$BACKUP_ROOT/reconcile/<RUN_DIR>"
install -d -m 700 "$BACKUP_ROOT/reconcile" "$REPORT_DIR"
node scripts/backup/cleanup-plan.mjs --backup-root "$BACKUP_ROOT" --days 7 --dry-run
node scripts/backup/offsite-list.mjs --backup-root "$BACKUP_ROOT"   --output "$REPORT_DIR/offsite-files.json" --dry-run
node scripts/backup/offsite-list.mjs --backup-root "$BACKUP_ROOT"   --output "$REPORT_DIR/offsite-files.json"
```

- **所需密語類型**：none。若 owner 日後另決定人工 `verify --remove-staging`，才需 media archive passphrase；該刪除步驟不包含在本清單命令中。
- **預期成功結果**：cleanup 只回 counts／建議；off-site list 只寫 600 私人清單，不讀 secrets、不複製、不連網。清單 metadata 可含 keys，本身仍須放 owner 控管的加密媒體／容器；清單存在不等於已離站備份。Owner 自行決定實體離站媒介與密語保管，至少確認可還原再考慮清 staging。
- **失敗處理**：checksum 損壞／集合不完整即保留；`review_required` 交人工，不為節省空間刪 failed／partial／成功 DB dumps。不貼清單內容。舊檔存在時保留、改用新的私人 report run，勿覆蓋。
- **是否影響正式環境**：否；只有本機清單與預演。未授權任何刪除或傳輸。

## P1-3：移除 localhost redirect URLs（現在可選）

- **操作目的**：縮窄 OAuth redirect allowlist；Dashboard inspection 已完成，不必為 Google Testing mode 新增 Test users。
- **執行環境**：owner Supabase Dashboard → Authentication → URL Configuration → Redirect URLs；Google Cloud → Google Auth Platform → Audience／Data Access（只核 scope）。
- **完整可複製指令或 Dashboard 路徑**：Redirect URLs 中移除兩筆 localhost entries（若 owner 決定現在做），保留既有 production origin 的尾斜線 `/` entry；no-slash production entry **待 hotfix 部署後**依 [runbook §4.1／§8.1](../hotfix/HOTFIX_1_0_RUNBOOK.md#41-dashboard-現況與-redirects) 再移除。Preview 僅加入所選 exact alias＋`/`，驗收後移除，禁止 wildcard。不要把私人實際 alias 貼回公開文件。
- **所需密語類型**：none。
- **預期成功結果**：allowlist 精確，Google 仍只請求 `openid/email/profile`。**Google Test users NOT needed**；0 Test users 不是 blocker，也無該 Testing-mode 7-day expiry；這是既有研究／coordinator 更正，不代表真 OAuth 已驗。
- **失敗處理**：redirect mismatch 就停止驗收，依私有配置紀錄核對 exact origin／slash；不加 wildcard、不重開其他登入方式、不將 Test users 視為解法。signups ON 為首次 Google login 所需，app 資格仍由授權 gate 管，不能任意切 OFF。
- **是否影響正式環境**：**是，儲存 redirect 清單會改正式 Auth 設定**；沒有 owner 決定就只記錄待辦，不能操作。檢視 scope 本身只讀。

## P1-4：決定 Preview acceptance A 或 B

- **操作目的**：選定真 OAuth／資料驗收環境，避免 Preview 直接碰未防護 production。
- **執行環境**：owner 決策紀錄；之後 Vercel Dashboard → Project → Deployments／Settings → Environment Variables；Supabase Dashboard。
- **完整可複製指令或 Dashboard 路徑**：依 [runbook §2／§4.2](../hotfix/HOTFIX_1_0_RUNBOOK.md#42-google-testing-mode-與-preview-ab) 選 A＝新獨立 staging Supabase＋synthetic DB/media，或 B＝production 先完成 hotfix SQL gate，再受控驗收。先只回「A」或「B＋接受其範圍」給 coordinator。A 要另批准建立資源；B API OFF 期間只能驗 build／maintenance。部署 source code 固定 rc7 `9b5789c`，文件 HEAD `0925902` 不是 rc7 exact tag；remote 無候選先 STOP，交 coordinator 處理，不能自行 push／merge。
- **所需密語類型**：none（Dashboard existing session；app credentials 不傳給 worker）。
- **預期成功結果**：書面選擇、目標隔離、exact alias、scope／source SHA／deployment provenance、測試人員與窗口清楚。
- **失敗處理**：未決、無資源、env scope 混用、SHA 不符就維持 OFF；不把 staging-config Preview 直接 promote 為 production。
- **是否影響正式環境**：決策本身否；A 建 staging 是雲端寫入；B 後續驗收與 production promotion **是**，皆需另有 owner 決定。

## P1-5：Realtime residual risk 決定

- **操作目的**：app option C 不開 channel，但不會移除 DB publication；DELETE metadata exposure 仍待 owner risk acceptance。
- **執行環境**：owner 決策紀錄；若選清理，之後 Supabase SQL Editor。
- **完整可複製指令或 Dashboard 路徑**：先回報「稍後套 00400 publication SQL」或「明文接受 residual DELETE metadata risk」；[runbook §3.5](../hotfix/HOTFIX_1_0_RUNBOOK.md#35-optional--realtime-publication) 與 [Realtime risk](../hotfix/REALTIME_RISK.md)。只有 owner 確定清理且依 gates 後，才貼完整 [20261225000400_realtime_publication.sql](../../supabase/hotfix/20261225000400_realtime_publication.sql)，保留其 [rollback](../../supabase/hotfix/20261225000400_realtime_publication.rollback.sql)。此處不是立即執行命令。
- **所需密語類型**：none。
- **預期成功結果**：不再有 PENDING OWNER RISK ACCEPTANCE；若清理則 catalog 證明 target tables 已不在 publication，若接受則書面記 residual。App 20 秒 visible-tab refetch 保留。
- **失敗處理**：未知 publication／replica identity、guard 拒絕就停；不 DROP 整個未知 publication、不繞過 drift guard、不宣稱 app flag 已解決 DB exposure。
- **是否影響正式環境**：決策本身否；執行 00400／rollback **是，修改 publication**，必須 owner 決定後依 runbook 操作。

## P1-6：可選 synthetic concurrency drill（尚未做）

- **操作目的**：用真 PostgreSQL 多 session 補 PGlite 無法證明的最後一席／批准／撤銷／過期並行，規格 §1.3。這仍是本機 synthetic，非真 Supabase integration。
- **執行環境**：WSL repo，owner 正常帳號＋sudo Docker；現有 image／工具、共享機器空檔，避免與 e2e／其他 drill 重疊。依 [Restore drill runbook](../ops/RESTORE_DRILL_RUNBOOK.md)。若缺 image，本輪網路限制下停止，另由 owner 決定，不自行 pull。
- **完整可複製指令**（每步成功再執行下一步，不把整個 script 用 sudo 跑）：

```bash
cd $HOME/projects/travel-record-project/my-trip-app
df -Pk /mnt/d
sudo -v
bash scripts/drill/drill.sh preflight
bash scripts/drill/drill.sh status
```

確認無他人活躍 drill、D: ≥50 GB 且符合工具 reserve、既有 `postgres:17.6` image 可用後：

```bash
sudo docker image inspect postgres:17.6 --format '{{.Id}}'
bash scripts/drill/drill.sh synthetic --keep
bash scripts/drill/concurrency-invite.sh
bash scripts/drill/drill.sh teardown
bash scripts/drill/drill.sh status
sudo docker ps -a --filter label=com.docker.compose.project=trip-record-drill
```

- **所需密語類型**：sudo；synthetic 不需 DB backup passphrase、R2 credential passphrase 或 media archive passphrase。
- **預期成功結果**：6 scenarios（accept／approve／revoke_accept／accept_revoke／revoke_approve／expiry）PASS、used_count／receipts 原子性正確，teardown 後無該 project containers。只回 synthetic PASS/FAIL／counts，不貼原始 logs。
- **失敗處理**：有他人 container 不接管／不 teardown；任何 step 失敗就停止後續測試，對自己本次建立的 project 依 runbook teardown／diagnose。sudo timeout 由 owner 私有 terminal 重驗，不能改 docker group 或放寬 guard 求綠。
- **是否影響正式環境**：否；本機隔離 container，新建／刪除 synthetic DB，會消耗本機 RAM／tmpfs，不觸 production。

## P2-1：ChatGPT custom MCP 帳號 gate

- **操作目的**：在建 endpoint 前確認 owner 帳號／workspace 能建立 custom MCP 與 write tool。
- **執行環境**：owner ChatGPT UI，對照 [MCP feasibility §7](../mcp/MCP_FEASIBILITY_20261225.md#7-owner-需確認的-chatgpt-項目)。這是既有 2026-12-25 研究的核對項，本輪未連網重驗。
- **完整可複製指令或 Dashboard 路徑**：ChatGPT → Plugins → `+` → **Add custom MCP server**；記錄是否看得到。Workspace admin 檢查 **Create plugins with MCPs** 權限／RBAC；舊帳號若顯示 Legacy Apps 路徑則如實記錄。只回 plan 類別／workspace 類別、入口與 write／OAuth 權限是否可用，不貼帳號身份。現階段沒有可連的本案 MCP endpoint，不填 production URL 做測試。
- **所需密語類型**：none。
- **預期成功結果**：確認目前帳號資格；研究已確認 Business／Enterprise／Edu，Plus／Pro 尚未確認，不自行保證可用，也不先要求升級購買。
- **失敗處理**：入口缺失／權限不明則記 BLOCKED，交 coordinator 決策；不能用靜態 bearer／取消 audience 驗證當 workaround。
- **是否影響正式環境**：否；只檢查 ChatGPT 帳號設定，不建立連線或寫資料。

## P2-2：Owner marking 與 legacy 歸屬／保守拒絕確認

- **操作目的**：對應歷史資料，避免猜測主辦／同行或恢復撤權；規格 §1.1／§1.2／§7.2 不重新詮釋。
- **執行環境**：owner 私有決策紀錄與 coordinator review；必要時私有 SQL Editor，現在只決策，不寫正式 DB。
- **完整可複製指令或 Dashboard 路徑**：閱讀 [Membership migration](../../supabase/phase1/20261226000100_phase1_membership.sql)、[Membership contract](../phases/phase-1/MEMBERSHIP_INVITATIONS.md)、[R7](../phases/phase-1/REVIEW_R7_MEMBERSHIP.md)。在私下核實 Owner marking SQL placeholder 對應；回報「Owner mapping 已私下核實／未核實」，不貼真 UID。分別確認 legacy trips organizer／participants 對應；接受／提出具授權證據的調整需求：無可靠 author／authorization 的 legacy journals／tickets／booking details 保守拒絕；NULL-group 舊旅程 admin-only、待整理，不全站開放。這不是要求把現有身份自動升為 Owner，亦不是現在執行任意 UPDATE。
- **所需密語類型**：none。
- **預期成功結果**：每項有明確確認／未決、私有 mapping；coordinator 可在核 schema 後產生可 review 的精確 migration。Owner 在一般模式不因此獲私人資料 bypass。
- **失敗處理**：無可靠證據就維持拒絕／待整理；不靠 nickname/email 猜配、不重算歷史帳務、不把新 trip 標 legacy。
- **是否影響正式環境**：目前否；日後 Owner marking／資料遷移 **是**，需另經 owner 決定、隔離驗證及維護流程，不屬 hotfix 自動步驟。

## P2-3：Docker 長期權限選擇

- **操作目的**：決定完整 local Supabase 開發環境的 Docker 存取；現況 native Docker sudo-only，尚無 normal-user full stack。
- **執行環境**：owner WSL 系統管理；先做決策，不改群組／daemon。參閱 [Restore drill runbook](../ops/RESTORE_DRILL_RUNBOOK.md)。
- **完整可複製指令或 Dashboard 路徑**：在 owner 私有決策紀錄選擇「維持 sudo-only，僅用現行 Compose drill」、「另設 rootless Docker」或「加入 docker group，接受 root-equivalent 權限」。選後再由 coordinator 給符合環境的獨立操作計畫；本清單刻意不提供未批准的 `usermod`／daemon 修改命令。
- **所需密語類型**：none（決策）；若日後系統變更則 sudo。
- **預期成功結果**：責任／權限／啟用方式明確，不把 Docker 已安裝寫成完整 Supabase integration PASS。
- **失敗處理**：未決維持 sudo-only；不 `chmod` Docker socket、不用 root 跑整個開發工具。
- **是否影響正式環境**：否；日後會影響本機系統安全與權限，需 owner 另決定。

## P2-4：復原範圍與媒體驗收補充

- **操作目的**：界定 public dump 以外的 Auth users／identities、provider 配置、Storage service restore、full media restore 與離站可還原性。
- **執行環境**：owner 私有 backup／recovery 決策；[Backup and recovery](../ops/BACKUP_AND_RECOVERY.md)、[Restore drill](../ops/RESTORE_DRILL_RUNBOOK.md)、[Media runbook](../ops/MEDIA_BACKUP_RUNBOOK.md)。
- **完整可複製指令或 Dashboard 路徑**：依上述 runbooks 分別記錄「Auth export／restore scope」、「R2 是否 full local restore（目前 5 sample PASS）」、「Storage service restore 範圍」、「離站加密媒介／密語保管／還原證據」。這是 scope 決策，非請 owner 立即匯出真 Auth。任何新增正式備份／下載，先由 coordinator 準備具容量界線的獨立方案。
- **所需密語類型**：none（決策）；後續 local restore 視工具為 DB backup passphrase 或 media archive passphrase；新增 R2 存取才可能需 R2 credential passphrase，本清單不要求解開。
- **預期成功結果**：每個缺口具體列入 recovery plan；不把 UUID stubs／pg_restore list 成功當完整 Auth／app 可用。
- **失敗處理**：缺失明確保留，維持 NO-GO，不將私人 dump／lists／credentials 傳 coordinator 或放 PUBLIC repo。
- **是否影響正式環境**：決策否；未來正式備份／設定存取另需 owner 決定，有 I/O／資料機密性影響。

## 最後：只有 owner 決定恢復服務時才開始 production sequence

- **操作目的**：以最小安全 hotfix 恢復，避免順便部署尚未驗 schema 的 Phase 1／2。
- **執行環境**：owner 私有 WSL＋Supabase／Vercel／Google Dashboards，owner 與朋友／rollback 操作者在線。
- **完整可複製指令或 Dashboard 路徑**：唯一完整流程是 [HOTFIX_1_0_RUNBOOK.md](../hotfix/HOTFIX_1_0_RUNBOOK.md)：**§0** 候選／fresh backups／防護 → **§1** 完整 metadata／preflight → **§2／§4** exact Preview A/B、env scope、Auth、候選 provenance → **§2.3** API OFF 下正確 production-config app → **§3.1–3.2** core SQL＋caller roles → **§3.3／3.3a** 單交易 media switchover＋矩陣 → **§3.5** publication 決策 → **§5** owner gate 開受控窗口 → **§6** real OAuth／跨組／media／真手機 smoke → **§8** 收尾。失敗立即 **§5.2／§7**。SQL 必須貼完整已鎖候選的檔案，不使用本清單片段代替 runbook。
- **所需密語類型**：none（Dashboard 操作）；fresh recovery／本機 verify 視步驟需 DB backup passphrase、R2 credential passphrase、media archive passphrase 或 sudo；只在 owner 隱藏 TTY，不交 agent。
- **預期成功結果**：每個 release gate 有證據、實際 source SHA 正確、非 admin 跨組與 unbound／anon 拒絕、合法使用者／媒體／真 OAuth／真手機通過，owner 才宣布恢復。remote 無 rc7 時 STOP，候選交付／任何 Git write 另需授權；本任務禁止 commit／push／merge。
- **失敗處理**：Data API Disabled；media incident 第一個 SQL 動作為 runbook 指定 relock，再診斷／rollback。OFF 不等於 Auth／Storage／R2／Realtime 都關；既有 signed URLs／下載副本仍有殘留風險。不要為求通過解除限制、重開 public media 或直接套 Phase 1／2。
- **是否影響正式環境**：**是，app promotion、SQL、Auth 設定、publication、Data API toggle 與 smoke 都可能影響正式服務／資料**。本清單只提供計畫，沒有 owner 決定不得執行。
