# Hotfix 1.0 部署與緊急回滾

**R5-1 fixed locally**：media forward SQL 加入 `BEFORE INSERT OR UPDATE` reference integrity triggers，非 admin 新封面只允許 NULL 或 `covers/<NEW.id>/<uuid>.(jpg|jpeg|png|webp|gif)`；UPDATE 可保留原 legacy 值。照片不可新增／改指向 Storage URL／非空裸物件 path（含 `trip-photos/`），外部 HTTP(S) URL 與 R4-4 storage_path 限制保留。`tests/db/hotfix-rls.test.mjs` 的 `R5-1 reference integrity preserves legacy values, binds new covers and rejects Storage photo retargeting` 與 `tests/db/storage-media.test.mjs` 的 `R5-1 references cannot grant known cross-group Storage objects` 提供回歸證據；原跨組重現已先確認 RED。正式 owner caller-role／hostile-reference gate 仍必須通過，lockdown 不因本機測試解除。

**OWNER DECISION 2026-12-25：Data API 目前 DISABLED。維持停用 → 部署 app 與套 SQL → owner SQL connection 以 caller roles 驗證 → owner 重新啟用 → 真實 browser／API／Realtime smoke。任何恢復舊 unrestricted grants 的 rollback 都必須先停用 Data API。**

**本文件是待 owner 執行的計畫；本工作未連線正式服務、未跑正式 SQL、未部署。DB 備份與隔離復原已 PASS；真實欄位 catalog 核對仍 OPEN，不可宣稱可直接上線。** SQL 在 `supabase/hotfix/`，刻意不進 migrations，正常 reset 套 inferred baseline + owner-confirmed Storage state addendum（private／lockdown）；不套 hotfix replacement policies。PGlite 額外套 hotfix。production 不重跑 owner 已套用的 state addendum。

## 0 — 備份／隔離復原 PASS；真實欄位 catalog 假設核對 OPEN

使用 PG 17 相容 pg_dump、owner 授權的安全連線與 private PGSERVICE／互動密碼，輸出到 repo 外的加密備份目錄。不得把密碼放命令列、公開文件、Git 或測試紀錄。操作方自行選定私有 BACKUP_DIR；以下僅示範操作形式，不會由 agent 執行：

```sh
pg_dump --format=custom --file="$BACKUP_DIR/pre-hotfix.dump"
pg_dump --schema-only --file="$BACKUP_DIR/pre-hotfix-schema.sql"
pg_restore --list "$BACKUP_DIR/pre-hotfix.dump"
```

保留 checksum、時間、工具版本、復原所需資訊與受控副本；依 `docs/ops/BACKUP_AND_RECOVERY.md` 在隔離本機復原並核對，僅 `pg_restore --list` 不足以證明備份可用。盤點 R2／Storage 原圖、影片、縮圖、封面；Postgres dump 不是物件備份。Supabase Free 的目前「沒有備份」不能靠 rollback SQL 補救。

### R6-1 — release 前 owner historical photo reconcile（必要）

使用新 PRIMARY、已 checksum 驗證的 DB dump 與 owner 指定的 R2 inventory，**不重新連線／抓取 production**。R2 為 2026-12-24T17:18Z、DB 為 18:38Z，reconcile 必須記錄約 80 分鐘 snapshot skew，並依此審視小幅差異。工具已在本 checkout 的 `scripts/backup/reconcile.sh`；Owner 從 repository root 執行以下操作形式（私有路徑由 owner 指定，不由本輪 worker 執行，也不讀真實 `.env*`）：

```sh
bash scripts/backup/reconcile.sh --config "$CONFIG" --dump-dir "$DB_SET" \
  --kind r2 --manifest "$RUN/r2-inventory.json" --target "$RUN" \
  --report reconcile-r2.json
```

`CONFIG` 指向 repo 外既有 private backup config；`DB_SET` 是既有成功的加密 DB dump 目錄，`RUN` 是既有 R2 inventory 目錄。工具需要互動 TTY，提示 dump passphrase；checksum → decrypt → pg_restore selected-table COPY stream → parser，無 DB／cloud connection，也不把明文 SQL 落盤。report 不覆寫既有檔；重跑可省略 `--report`。只保留／分享 aggregate report，勿輸出 row IDs、keys、URLs 或 inventory 明細。

判讀目前工具的 counts：

- `rows`／`is_storage_rows` 與 owner 已確認 snapshot 核對（production 約 543 photo rows、1078 R2 objects；不同時間點需另說明，物件數包含縮圖，不能要求與 rows 相等）。
- `unmapped_storage_rows` 是 storage rows 的 key 無法依目前格式辨識的數量，作為 non-conforming aggregate；包含空 path／legacy 格式，**不表示物件確實不存在，也不涵蓋格式正確但 trip prefix 與 row 不符的情況**。
- `rows_missing_object` 同時包含上述 unmapped rows 與可辨識但 inventory 無原檔的 rows；`rows_missing_object - unmapped_storage_rows` 才是目前工具已辨識 key 的 missing count。不可將 unmapped 全部當成已遺失或宣稱已確認可讀。Owner 須在離線私有副本另核對 legacy 原始 key 的 inventory exact match、row trip prefix 與安全檢查，補記「legacy present／legacy missing／unsafe」aggregates 後才可完成 release gate。
- `thumbnails_missing` 可由 image 原圖 fallback 解決；無 image 副檔名的安全 legacy key 回原檔並標 `thumbFallback:true`。`orphan_objects`／`thumbnails_orphaned`／`duplicate_references` 先核對 snapshot 時間與 shared references，不據此刪物件或改寫 rows。

任何 checksum／解密／解析失敗，或 missing／unsafe／non-conforming 尚未釐清，均保留 release gate。R6 只放寬 RLS-visible 安全 legacy keys 的讀取，以及 unchanged legacy storage_path 的非媒體 UPDATE；新 INSERT、改 storage_path／trip_id／is_storage 仍須通過 prefix／external 規則。core SQL 先裝 path trigger，media batch 擴充既有 URL guard；media-only rollback 還原 core path guard，完整 rollback 再移除 trigger/function，順序仍是 media → core。

比對 inferred baseline 與 DESIGN 的六類假設，逐一審查實際 columns、FK、policies、function body/owner/security/search_path/ACL、所有 exposed views/schemas、role membership、triggers、default ACL、table owner、extension defaults、Storage bucket/policies、publication/replica identity。任一差異先修 SQL／程式／測試再 review。若照片存在 uploader 欄位，必須補 uploader==caller 或 admin 的刪除檢查。

forward 會在未知 views／authenticated 可執行的未知 SECURITY DEFINER／新函式名稱碰撞時整筆拒絕，不要為通過而刪掉這個 guard。舊 p2b **不可執行或複製整份**；遇到其遺留函式應人工審查、撤銷不必要 EXECUTE，保留 review 證據。不可全域移除 policies。Snapshot 私有 schema 不加入 API exposed schemas，不授 schema usage，不提供使用者寫入。

確認 release 使用已核准的 dependency patch：package.json／lockfile 均為 Next 16.5.3，CI／Vercel 必須用相同 lockfile 冷安裝重建。

## 1 — 三個尚未綁定成員的 email 準備

Owner 私下逐位核對要使用的 Google 帳號／已驗證信箱與既有固定 member UUID；不按暱稱或 PIN 判定身分。備份後只設定三列的 email，不改 id、歷史費用／票券、PIN，也不預先把 user_id 指給猜測的帳號；原兩個綁定不變。文件及測試不能記錄實際 email／UUID。

SQL 上線前可由 owner SQL Editor 對指定 id 做參數化 UPDATE email；上線後用 admin session 呼叫 `app_admin_update_member(member,new_email,new_role,new_user_id)`，此 RPC 是完整指定這三欄，**保留該列原 role/user_id**，不要用 NULL 覆蓋既有綁定。新的 unbound 列 user_id 原本才是 NULL。沒有通用 email 編輯 UI，本次不新增大型管理功能。

以 aggregate 確認 email 無重複／UID 無重複、至少一個唯一已綁定 admin。若不確定指定 email 正確，先維持未授權，owner 重新核對。首次 Google 登入可建立 Auth account，但直到 verified Google identity RPC 成功才獲平台資格。claim 僅接受 Auth 管理的 `auth.identities` 中 `provider=google`、`(identity_data->>'email_verified')::boolean IS TRUE`，identity email 與預設 member email lower/trim 完整等值匹配；完全不以 `auth.users.email`、`email_confirmed_at` 或 user metadata 作認領依據。單有 confirmed timestamp 不足，不能信任 user-editable metadata。

## 2 — Data API 保持停用，先部署 app

Vercel env gate：owner 在受控 console 確認 `R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` 存在，`R2_BUCKET` 指向 trip-photos，server credentials 至少具 GetObject（另保留既有 PutObject／DeleteObject），GET/PUT CORS 對 app 正確。不得列出 secret 值。`NEXT_PUBLIC_R2_PUBLIC_URL` optional／unused，不再 productionRequired；不重開 r2.dev／custom domain。

先在隔離 staging schema／Vercel preview 驗證同一 build 的 OAuth、RPC／RLS、兩種群組、NULL group admin、合法 CRUD、歷史資料、8 個 API bearer、封面與 Realtime。production 不供自動測試連線。完成下方 Auth 設定 checklist；正式環境 Data API 維持 DISABLED，暫停共編，owner 再部署相同 build。

app 仍先於 SQL，避免舊 build 的無 bearer server client／名冊 `select('*')` 與新 ACL 不相容。**停用 Data API 時，Auth 的 Google 登入可能成功，但 app 無法查詢成員／旅程，server authorization 也無法正常運作。這是維護狀態，不能拿此時的瀏覽器結果當功能驗收。** 缺少 RPC 的 PGRST202 才有安全 fallback；API-disabled／404／503／網路錯誤顯示「服務維護中，請稍後再試」，不會被視為缺少 RPC；其他授權錯誤另顯示。

## 3 — Read-only preflight

由 owner 執行 `supabase/hotfix/preflight_readonly.sql`（只 aggregate，輸出不可包含個資）。預期 members=5/bound=2/unbound=3、trips=6；其餘依 owner 已確認數量核對。檢查 duplicate_user_ids/emails=0、active_admins≥1、NULL／dangling trip／itinerary counts、沒有錯誤 FK 或未知 function/view。NULL-group trips 可存在但只能 admin，需由 owner 確認哪些朋友因此看不到歷史旅程；不自動改 group_id。

資料、schema、ACL、備份或測試任何一項不符就停，不套用。預檢和 forward 之間避免其他 schema 變更／成員綁定操作。

## 4 — 套用單一交易

Data API 仍須停用。Owner 以 postgres 執行 `20261225000100_hotfix_rls.sql`，文件本身含 BEGIN/COMMIT。不得手動分段跳過錯誤。會保存原 ACL、撤權、建立 helpers／RPC、開 13 表 RLS、建立 bounded policies，沒有正式資料重寫或欄位刪除。失敗時確定 ROLLBACK，再排查；不要讓 SQL Editor 保留 aborted transaction。

Media batch 由 owner 另在 **同一交易**套 `20261225000200_storage_media_policies.sql` → caller roles 驗證（savepoint 內候選解鎖、測完還原）→ 全通過後 owner 才正式 drop emergency lockdown → commit。完整可審查 block、所有 storage tables／buckets inventory 與 fingerprint query、寫入矩陣、緊急 re-lock 見 [Storage switch-over](STORAGE_MEDIA_SWITCHOVER.md)。舊 storage_policies_draft.sql 已被新媒體政策取代部署用途，保留供 R3 歷史測試。Lockdown 不可提前移除；任何失敗 rollback 保留原 lockdown。Owner 已回報七個 exact names／definitions；apply 時必須 re-verify，DRIFT 預設拒絕。

Optional later step：初次 Storage switch-over 與實際 smoke 驗證後，owner 可另選 API OFF 維護時段，按 [Storage runbook](STORAGE_MEDIA_SWITCHOVER.md) 設七個 caller fixtures、審查所有 buckets，再執行 `20261225000300_storage_legacy_policy_cleanup.sql`。它以單一交易 fingerprint gate → exact-name drop 七個 legacy → caller-role assertions → commit；lockdown 可有可無，非媒體 buckets client CRUD 將預設拒絕。失敗 ROLLBACK。專用 `.rollback.sql` 僅在 hotfix restrictive guards 存在時恢復 pre-cleanup state；不能當作完整 hotfix rollback。完整 emergency 順序：relock → media rollback → optional exact legacy recreation（lockdown 保留）→ core rollback；永不重開 media buckets public。


## 5 — API 停用期間的 SQL postcheck／caller-role gate

執行 `postcheck_readonly.sql`，逐列審查輸出，不把 aggregate 零值當作權限證明：13 public tables 的 `tablename/rowsecurity/relforcerowsecurity/policy_count/guard_count` 應顯示 RLS enabled、存在 restrictive guards（不要求 FORCE）。`table_name/role/privilege/granted` 矩陣列出 anon／authenticated／PUBLIC 的 table、column 與 sequence 權限：anon／PUBLIC 不可保留應用表／欄位權限，authenticated 只保留核准操作，不得直接讀 pin/email、寫 role 等敏感欄位或使用未審查 sequence。`function_name/arguments/role/execute_granted` 列出全部函式（含 helpers），核對只有核准 caller 可 EXECUTE，沒有未知 SECURITY DEFINER 旁路；同時對照 schema dump 檢查所有建立者的 default ACL。

**不要只在 postgres role 查資料就宣稱 RLS 通過。** owner 透過 SQL Editor 或安全的直接 SQL connection，在獨立交易切換實際 caller role，並提供完整 JWT claims JSON。以下全是 SYNTHETIC placeholders，不是真實身分；owner 私下換成已確認的測試帳號／trip，不將真實值貼回文件或 log：

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aud":"authenticated"}';
select public.app_is_active_member(), public.app_is_admin();
select count(*) from public.trips;
select public.app_can_access_trip('22222222-2222-4222-8222-222222222222'::uuid);
rollback;
```

每個 caller（未綁定、組 A、組 B、admin）分開 BEGIN／ROLLBACK，檢查 13 表可見範圍、直接他組 trip ID、NULL-group admin-only、同組合法 CRUD、跨組 INSERT／UPDATE 搬移拒絕、敏感欄位拒絕；寫入僅用合成測試列並 rollback。另以 `set local role anon` 及 `set local request.jwt.claims = '{"role":"anon"}'` 的獨立交易確認 table／RPC 權限拒絕，預期錯誤後立即 ROLLBACK。SQL claims 模擬只驗 DB predicate，不能證明真 JWT／PostgREST／OAuth。

postcheck 另盤點 `supabase_realtime` publication 與 `relreplident`。本 hotfix **不修改 publication**；`trip_members`、`groups`、`group_members` 若已發布會被明確標示，建議 owner 另審移除（本次沒有執行）。不能把一般 SELECT RLS 當成 DELETE 事件授權：owner 接受本 hotfix 殘留 DELETE PK／發生時間 metadata 暴露，仍需在下一步實測。Phase 1 改由伺服器授權並過濾的 broadcast。

## 6 — Owner 重新啟用 Data API，再逐人真實 smoke

只有備份／schema／Auth checklist、SQL postcheck 與 caller-role gate 全通過後，才由 owner 手動重新啟用 Data API。記錄啟用時間，讓已停在授權錯誤畫面的 session 重試或重新載入。以下要走真實 browser、PostgREST／RPC、server API、Storage／R2 與 Realtime；本機 mock 或 SQL role test 不取代此步。任何失敗先保持／恢復 Data API 停用並排查。

| 操作者／路徑 | 人工 smoke 必驗 |
|---|---|
| 無痕匿名 | 所有 app route 顯示登入；直接 REST/RPC／7 API 拒絕，不能以偽造 Origin 開權。 |
| 新的非受邀 Google 帳號 | 顯示尚未授權；13 表無可見資料；places quota 路由 403；PIN／localStorage 無法認領。 |
| 原兩個綁定帳號 | 不需重新認領；各自群組清單、直接 URL、同組 CRUD、票券／費用／memo／journal／photo 全測。 |
| 三個待綁定朋友，各自實測 | Google identity email_verified=true、identity email 正好匹配一列才自動 claim；舊 member id 不變、歷史費用／票券仍在、正確群組可見、他組不可見。沒有預填 email 者應拒絕。 |
| admin | NULL-group 歷史旅程、名冊、群組關聯、email 準備／RPC 可用；PIN 不能讀。 |
| 兩個同組 session + 他組 session | 行程／票券／費用 Realtime 同組 INSERT/UPDATE 正常、他組 row payload 隔離；另用未綁定／他組 hostile subscription（不用 UI filter）記錄 DELETE 的 PK／時間暴露及 replica identity，不承諾 DELETE 零 metadata。 |
| 媒體 | 合法影像／縮圖／影片簽名與 PUT；錯 trip/key／大小／MIME 拒絕；刪除有 row、跨組／無 row 拒絕；`app_photo_object_shared(uuid)` 全域 original／thumbnail alias 檢查判為共享時只刪 DB row、保留物件；R2 錯誤可見、可重試；封面新 trip path 上傳／owner 更新刪除／跨組拒絕／legacy 非 admin 拒絕。album／縮圖／影片／封面 signed GET 可載入，沒有 r2.dev requests；他組／anon／unbound 無法取得新簽名；既有 signed URL 最多 15 分鐘有效。 |
| 換帳號／登出 | 保護頁卸載、query cache 清除、channels 關閉，不能看到上一帳號清單。 |

檢查前後各表 aggregate 數量，除了經本人 claim 新增的 user_id 與刻意 smoke 的合成資料，不應有歷史資料改變。不要把實際 email、PIN、票券／媒體 URL 寫進驗收文件、log 或 screenshot。

## 7 — 回滾觸發與順序

政策／權限錯誤先在 staging 重現並修復最小範圍。若主要操作中斷且短時間無法修復，由 owner 決定回滾或維護停機。Rollback 會恢復舊 unrestricted grants；API 不得在這些 grants 下開放。

1. **先由 owner 停用 Data API，確認已停用，再進行任何恢復 unrestricted grants 的操作。** 暫停寫入／共編，確認備份與第一次 forward 的私有 ACL snapshot 尚在，保留事故時間／aggregate 證據。
2. 先執行 media rollback `20261225000200_storage_media_policies.rollback.sql` 恢復原 lockdown 並移除媒體 helper 依賴，再以 postgres 執行 `20261225000100_hotfix_rls.rollback.sql` 完整交易。rollback 在同一交易中**先明確 DROP 本次命名的 Storage policies**，再移除本次 public policies／關閉 RLS，之後才能移除依賴 helpers 並依 snapshot 還原 ACL。不得先 DROP helper，也不得用 `DROP FUNCTION ... CASCADE` 解依賴。未知依賴應使交易失敗，維持 API 停用並人工審查。保持 Storage private／R2 public 關閉；需要立即鎖回可先執行 storage_media_relock.sql。其他 bucket 設定依原 dump 另行處理。
3. App 可留新版；API 停用時仍為維護狀態，不承諾正常 app 功能。若回退 build，只使用 owner 審查版本。沒有 snapshot 不猜 grants，依受控備份／dump 還原。
4. Aggregate 核對歷史資料。回滾不撤銷已完成的 claim，固定 member id／歷史引用保留。snapshot 清理後不可重跑 rollback；先修正、重跑測試、產生新備份，再重新套 forward。
5. **完成新一輪 SQL caller-role gate 後才能重新啟用 API**，再跑真實 smoke；不能因 rollback SQL 成功便重開服務。

## Supabase Auth 設定 checklist（重新啟用 API 前的必要 gate）

Owner 在 Dashboard 私下檢查並記錄通過／未通過，不記錄 secret 或實際 email：

- Google provider 已啟用；只保留真正需要的 providers。核對 site URL、preview／production 精確 redirect allowlist，移除廣泛 redirect。
- 明確決定 email/password 是否有產品需求。**目前 Google-only，建議停用 email/password signup／不需要的 Email provider 登入方式**，避免多出未受審查的註冊途徑。不要把「停用 email/password signup」和全域「Allow new users to sign up」混為一談；全域 signup 關閉也會阻止新朋友首次 Google OAuth 建帳，除非先有受控預建帳號流程。
- 若仍需要 email/password，啟用並真實驗證 Confirm Email、禁止未經 mailbox 驗證的 auto-confirm，核對 signup 與 email-change confirmations／secure email change；核對帳號連結與 Google identity 的影響。任何 email/password 帳號僅憑 confirmed timestamp 仍不得 claim。
- 在 staging 驗證可信 `auth.identities` 的 Google `(identity_data->>'email_verified')::boolean IS TRUE`、Google identity email 與預設 member email lower/trim 完整匹配；缺 provider、false／缺值、email 缺漏或歧義均拒絕；認領完全忽略 `auth.users.email`／confirmed timestamp／user metadata。不可用 user-editable `raw_user_meta_data.email_verified` 替代。
- 允許建立 Auth account 不等於 app 授權；陌生 Google 帳號必須保持 unbound。若無法核對上述 provider／verification 保證，維持 API 停用並改由 owner 受控綁定，不放寬 claim／RLS。

正式 Auth、Google provider、R2 CORS、Vercel 環境與供應者配額由 owner 操作，本工作未修改。

## 相依套件部署注意（Hotfix 1.0 dependency batch）

Next／eslint-config-next 從 16.1.6 升至 **16.5.3**，屬 minor upgrade。先建立 **Vercel Preview**，smoke-test 登入、旅程頁、行程／試算表預覽、相簿與 server API 權限，再由 owner 決定正式部署。本機 mock／隔離 build 不等同供應者環境驗證。

SheetJS 使用固定官方 tarball `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`；Vercel 冷安裝必須能從 **cdn.sheetjs.com** 下載，其他套件使用 registry.npmjs.org。package-lock.json 的 SHA-512 integrity 固定內容（已核對與 Phase 1 lock 相同），請連同 package.json 提交／部署並保留 lock，不要改成浮動 latest URL 或退回有已知公告的 registry 0.18.5。

本機隔離 build 僅在 throwaway snapshot 選用 webpack，因 Turbopack 拒絕 snapshot root 外的 node_modules symlink；repository `next.config.ts` 及 `build: next build` 不變，Vercel Preview 仍需驗證實際預設建置。

## 2026-12-25 release blocker update

- **PASS — DB backup + isolated restore drill**：新 PRIMARY encrypted public dump 完整性驗證、synthetic exit 0、real PostgreSQL 17.6 faithful／compatibility 各 0 errors、teardown 無殘留。Faithful data／schema／ACL pass；compatibility data／schema pass、ACL not_verified。外部依賴與 app usability 均未驗證；詳見 [restore results](../ops/RESTORE_DRILL_RUNBOOK.md)。這項不再是 pending blocker。
- **OPEN — verify SQL assumptions against real column catalog**：fingerprint DIFF 的完整清單為 `trip_accommodations`、`trip_bucket_list`、`trip_expenses`、`trip_members`、`trip_itinerary`、`trip_member_ticket_status`、`trip_photos`、`trips`。等待 owner 唯讀 information_schema listing，逐欄核對名稱／型別／nullable／順序，並 review SQL／程式／測試；不得直接套 inferred baseline。

| DIFF table | 依賴的 hotfix objects／假設（仍 OPEN） |
|---|---|
| trips | `group_id` 的 scalar UUID 假設影響 `app_can_access_trip`、trip SELECT／write policies 與所有子表授權；`cover_url` 影響 cover reference trigger／Storage read policies；`default_transport` 影響 app 更新與 RETURNING 相容性。8 → 9 欄，新增欄未知。 |
| trip_photos | `trip_id/url/storage_path/is_storage` 影響 `app_photo_object_shared`、`hotfix_photo_reference` trigger、photo RLS、Storage read helpers 與 signed URL／delete routes；7 → 8 欄，是否有 uploader 欄仍未知，若存在須審查 caller/admin delete gate。 |
| trip_members | `user_id/email/pin/role` 與名冊欄位型別影響 `app_current_member_id`、active/admin/read-member helpers、claim／admin binding RPC、欄位 GRANT／REVOKE 及 RPC 回傳型別。欄數相同但 fingerprint DIFF。 |
| trip_member_ticket_status | `itinerary_id` 影響 ticket RLS 的 itinerary → trip 存取與 INSERT／UPSERT；5 → 6 欄，額外欄未知。 |
| trip_itinerary | `trip_id` 影響 itinerary RLS 與 ticket parent access；14 → 17 欄，額外欄／型別／nullable 未核對，app CRUD 仍待驗證。 |
| trip_expenses | `trip_id` 影響 `hotfix_allow_all`／`hotfix_guard_all` policies；amount、payer、participants、split_type、split_details、is_transfer 等 app CRUD／RETURNING 型別假設仍待核對。 |
| trip_accommodations | `trip_id` 的 parent access policies 與 app 住宿欄位（含 check_in/check_out）型別／nullable 假設。 |
| trip_bucket_list | `trip_id` 的 parent access policies 與 app 備選池欄位型別／nullable 假設。 |

MATCH 的五表：group_members、groups、trip_journals、trip_memos、wish_places；指紋不驗 defaults／完整依賴。不能把表結構彙總通過當作 hotfix SQL 相容性核准。其餘 Auth checklist、Storage caller-role gate、reconcile、部署與真實 smoke 仍 OPEN；Data API 持續停用，lockdown 保留。Reconcile 須記錄 R2 17:18Z／DB 18:38Z 約 80 分鐘 snapshot skew（2026-12-24）。
