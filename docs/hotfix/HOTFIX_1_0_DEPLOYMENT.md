# Hotfix 1.0 部署與緊急回滾

**R5-1 fixed locally**：media forward SQL 加入 `BEFORE INSERT OR UPDATE` reference integrity triggers，非 admin 新封面只允許 NULL 或 `covers/<NEW.id>/<uuid>.(jpg|jpeg|png|webp|gif)`；UPDATE 可保留原 legacy 值。照片不可新增／改指向 Storage URL／非空裸物件 path（含 `trip-photos/`），外部 HTTP(S) URL 與 R4-4 storage_path 限制保留。`tests/db/hotfix-rls.test.mjs` 的 `R5-1 reference integrity preserves legacy values, binds new covers and rejects Storage photo retargeting` 與 `tests/db/storage-media.test.mjs` 的 `R5-1 references cannot grant known cross-group Storage objects` 提供回歸證據；原跨組重現已先確認 RED。正式 owner caller-role／hostile-reference gate 仍必須通過，lockdown 不因本機測試解除。

**OWNER DECISION 2026-12-25：Data API 目前 DISABLED。維持停用 → 部署 app 與套 SQL → owner SQL connection 以 caller roles 驗證 → owner 重新啟用 → 真實 browser／API／Realtime smoke。任何恢復舊 unrestricted grants 的 rollback 都必須先停用 Data API。**

**本文件是待 owner 執行的計畫；本工作未連線正式服務、未跑正式 SQL、未部署。未取得 schema dump、可還原備份前，不可宣稱可直接上線。** SQL 在 `supabase/hotfix/`，刻意不進 migrations，正常 reset 套 inferred baseline + owner-confirmed Storage state addendum（private／lockdown）；不套 hotfix replacement policies。PGlite 額外套 hotfix。production 不重跑 owner 已套用的 state addendum。

RC8 更新：以 [RC8 操作手冊](HOTFIX_1_0_RUNBOOK.md) 的順序為準：urgent itinerary Realtime drop → backups → preflight → 00100 → 00500 → 00600 → optional 00400 → Storage 00200／validation → Data API gate。八表本地 schema 已核對，正式 UUID ACL／OAuth／caller／媒體 gates 尚未驗收。預設 core rollback 已改 fail-closed；需要舊 ACL 的高風險還原改用獨立 `rollback_legacy_acl.sql`，必須設定 `app.hotfix_confirm_legacy_restore = 'I_UNDERSTAND_ANON_REOPEN'`，詳細步驟見 runbook §7.0。

## 0 — 備份、schema dump、假設核對（必要阻擋點）

使用 PG 17 相容 pg_dump、owner 授權的安全連線與 private PGSERVICE／互動密碼，輸出到 repo 外的加密備份目錄。不得把密碼放命令列、公開文件、Git 或測試紀錄。操作方自行選定私有 BACKUP_DIR；以下僅示範操作形式，不會由 agent 執行：

```sh
pg_dump --format=custom --file="$BACKUP_DIR/pre-hotfix.dump"
pg_dump --schema-only --file="$BACKUP_DIR/pre-hotfix-schema.sql"
pg_restore --list "$BACKUP_DIR/pre-hotfix.dump"
```

保留 checksum、時間、工具版本、復原所需資訊與受控副本；依 `docs/ops/BACKUP_AND_RECOVERY.md` 在隔離本機復原並核對，僅 `pg_restore --list` 不足以證明備份可用。盤點 R2／Storage 原圖、影片、縮圖、封面；Postgres dump 不是物件備份。Supabase Free 的目前「沒有備份」不能靠 rollback SQL 補救。

### R6-1 — release 前 owner historical photo reconcile（必要）

使用既有成功且已 checksum 驗證的 DB dump 與同一備份批次的 R2 inventory，**不重新連線／抓取 production**。本 hotfix checkout 尚未包含 `scripts/backup/reconcile.sh`；現有工具位於 sibling `../my-trip-app/scripts/backup/`。Owner 在該 backup-tool checkout 執行以下操作形式（私有路徑由 owner 指定，不由本輪 worker 執行，也不讀真實 `.env*`）：

先依 [Media runbook](../ops/MEDIA_BACKUP_RUNBOOK.md) 驗證 700/600 與 dry-run。DB snapshot time 必須由 owner 依該 dump 記錄填入；舊 inventory 若無時間，另加 `--inventory-snapshot-time '<OWNER_RECORDED_ISO_TIME>'`，不可猜測。

```sh
cd ../my-trip-app
bash scripts/backup/reconcile.sh --backup-root "$BACKUP_ROOT" --dump-dir "$DB_SET" \
  --kind r2 --manifest "$RUN/r2-inventory.json" --target "$RUN" \
  --db-snapshot-time '<OWNER_RECORDED_DB_ISO_TIME>' \
  --report reconcile-photos.json
```

Storage covers 的離線 reconcile report 名稱統一為 `reconcile-covers.json`（依既有工具 covers 操作方式執行，勿套錯 R2 manifest）。

`BACKUP_ROOT` 指向 repo 外既有 mode-700 備份根目錄；`DB_SET` 是既有成功的加密 DB dump 目錄，`RUN` 是既有 R2 inventory 目錄。工具需要互動 TTY，提示 dump passphrase；checksum → decrypt → pg_restore selected-table COPY stream → parser，無 DB／cloud connection，也不把明文 SQL 落盤。report 不覆寫既有檔；重跑可省略 `--report`。只保留／分享 aggregate report，勿輸出 row IDs、keys、URLs 或 inventory 明細。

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

依下方 Preview OAuth acceptance plan 由 owner 選 A（獨立 staging project）或 B（SQL／Data API 決策完成後使用 production）。獨立 schema 不能隔離 Supabase Auth。production 不供自動測試連線；Dashboard inspection 已完成，Real OAuth integration 尚未驗證，但不阻擋正式 Data API 維持 DISABLED 時先部署 app／套 SQL。暫停共編，owner 部署候選 build。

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

B4 supersedes舊Realtime accepted residual：詳見 [Realtime風險與草稿](REALTIME_RISK.md)。`preflight_readonly.sql`／postcheck盤點 publication tables、scope、relreplident；正式狀態UNKNOWN。App單一flag停用所有channels，行程／票券／住宿及費用改可見20s refetch＋focus always。Owner可在API OFF、core SQL完成後審查 optional `20261225000400_realtime_publication.sql`：私有snapshot、移除13 app tables、保留非目標表，FOR ALL TABLES／schema publications／OID drift拒絕，未套用。若選擇執行，postcheck確認13表均移除，再跑hostile subscriber smoke（含既存session／重新訂閱）；若保留任何敏感publication，狀態必須 **PENDING OWNER RISK ACCEPTANCE**，不能把app OFF或Data API OFF當成停止Realtime服務的證據。官方DELETE語意 **UNVERIFIED-from-docs**（offline SDK沒有server保證，禁止連外）。Phase 1再做authorized Broadcast；不直接開回flag。

## 6 — Owner 重新啟用 Data API，再逐人真實 smoke

只有備份／schema、Auth Dashboard inspection 與精確 Redirect URL 準備、SQL postcheck 與 caller-role gate 通過後，才由 owner 決定是否為受控驗收手動重新啟用 Data API。這個啟用決策不代表 service restored；Real OAuth integration 仍是 NOT VERIFIED，必須在這個驗收窗口完成下方真實測試，通過後才能宣稱恢復服務。記錄啟用時間，讓已停在授權錯誤畫面的 session 重試或重新載入。以下要走真實 browser、PostgREST／RPC、server API、Storage／R2 與 Realtime；本機 mock 或 SQL role test 不取代此步。任何失敗先保持／恢復 Data API 停用並排查。

| 操作者／路徑 | 人工 smoke 必驗 |
|---|---|
| 無痕匿名 | 所有 app route 顯示登入；直接 REST/RPC／8 API 拒絕，不能以偽造 Origin 開權。 |
| 新的非受邀 Google 帳號 | 顯示尚未授權；13 表無可見資料；places quota 路由 403；PIN／localStorage 無法認領。 |
| 原兩個綁定帳號 | 不需重新認領；各自群組清單、直接 URL、同組 CRUD、票券／費用／memo／journal／photo 全測。 |
| 三個待綁定朋友，各自實測 | Google identity email_verified=true、identity email 正好匹配一列才自動 claim；舊 member id 不變、歷史費用／票券仍在、正確群組可見、他組不可見。沒有預填 email 者應拒絕。 |
| admin | NULL-group 歷史旅程、名冊、群組關聯、email 準備／RPC 可用；PIN 不能讀。 |
| 兩個同組 session + 他組 session | C版確認無app channel，行程／票券／費用在可見20s或focus更新，hidden不poll。若00400已套，unbound／cross-group hostile subscribers對13表（含DELETE、既存session／重連）均無事件；若未套則仍PENDING OWNER RISK ACCEPTANCE，另記實際payload／replica identity。 |
| 媒體 | 合法影像／縮圖／影片簽名與 PUT；錯 trip/key／大小／MIME 拒絕；刪除有 row、跨組／無 row 拒絕；`app_photo_object_shared(uuid)` 全域 original／thumbnail alias 檢查判為共享時只刪 DB row、保留物件；R2 錯誤可見、可重試；封面新 trip path 上傳／owner 更新刪除／跨組拒絕／legacy 非 admin 拒絕。album／縮圖／影片／封面 signed GET 可載入，沒有 r2.dev requests；他組／anon／unbound 無法取得新簽名；既有 signed URL 最多 15 分鐘有效。 |
| 換帳號／登出 | 保護頁卸載、query cache 清除、channels 關閉，不能看到上一帳號清單。 |

檢查前後各表 aggregate 數量，除了經本人 claim 新增的 user_id 與刻意 smoke 的合成資料，不應有歷史資料改變。不要把實際 email、PIN、票券／媒體 URL 寫進驗收文件、log 或 screenshot。

## 7 — 回滾觸發與順序

政策／權限錯誤先在 staging 重現並修復最小範圍。若主要操作中斷且短時間無法修復，由 owner 決定回滾或維護停機。Rollback 會恢復舊 unrestricted grants；API 不得在這些 grants 下開放。

1. **先由 owner 停用 Data API，確認已停用，再進行任何恢復 unrestricted grants 的操作。** 暫停寫入／共編，確認備份與第一次 forward 的私有 ACL snapshot 尚在，保留事故時間／aggregate 證據。
2. 若已套 optional00400，API OFF下先審查其 `.rollback.sql`，在core rollback前恢復首次snapshot的publication membership；此操作重新引入DELETE風險，PENDING OWNER RISK ACCEPTANCE。再執行 media rollback `20261225000200_storage_media_policies.rollback.sql` 恢復原 lockdown 並移除媒體 helper 依賴，再以 postgres 執行 `20261225000100_hotfix_rls.rollback.sql` 完整交易。rollback 在同一交易中**先明確 DROP 本次命名的 Storage policies**，再移除本次 public policies／helpers，保留 RLS enabled、anon revoked 與應用鎖定；預設不還原 ACL，私有 snapshot 保留。不得先 DROP helper，也不得用 `DROP FUNCTION ... CASCADE` 解依賴。未知依賴應使交易失敗，維持 API 停用並人工審查。保持 Storage private／R2 public 關閉；需要立即鎖回可先執行 storage_media_relock.sql。其他 bucket 設定依原 dump 另行處理。
3. App 可留新版；API 停用時仍為維護狀態，不承諾正常 app 功能。若回退 build，只使用 owner 審查版本。沒有 snapshot 不猜 grants，依受控備份／dump 還原。
4. Aggregate 核對歷史資料。回滾不撤銷已完成的 claim，固定 member id／歷史引用保留。只有明確 legacy ACL restore 會清理 snapshot，清理後不可重跑該還原檔；先修正、重跑測試、產生新備份，再重新套 forward。
5. **完成新一輪 SQL caller-role gate 後才能重新啟用 API**，再跑真實 smoke；不能因 rollback SQL 成功便重開服務。

## Supabase Auth 設定 checklist（重新啟用 API 前的必要 gate）

以下 **DONE（dashboard inspection）** 是 owner 於 2026-12-25 查看 production Supabase Auth 的回報；本工作沒有連線或修改 Dashboard，也不是登入成功的證據。

| 檢查 | 狀態／owner 回報 |
|---|---|
| 產品決定 | DONE — Google-only |
| Allow new users to sign up | DONE — ENABLED；讓新朋友可首次 Google 建 Auth account，仍須 member claim 才授權 |
| Manual linking／anonymous sign-ins | DONE — 皆 DISABLED |
| Confirm email | DONE — ENABLED；不取代 verified Google identity 的 claim 條件 |
| Providers | DONE — Google ENABLED；Email、Phone 與其他 providers DISABLED |
| Google client／callback | DONE — client id／secret 已配置，callback 已配置；不記錄值 |
| Google verification options | DONE — Skip nonce checks DISABLED；Allow users without email DISABLED |
| Site URL | DONE — `https://trip-record-app.vercel.app` |
| Redirect URLs 現況 | DONE — `https://trip-record-app.vercel.app/`、`http://localhost:3000`、`https://trip-record-app.vercel.app`、`http://localhost:3000/**`；尚無 Vercel Preview URL |
| Real OAuth integration | **NOT VERIFIED** — 以下實際 browser／JWT／PostgREST／claim／媒體驗收尚未執行 |

Redirect allowlist 的精確建議（待 owner 操作）：

- **KEEP** `https://trip-record-app.vercel.app/`：精確符合 Google `redirectTo = origin + '/'`。
- **REMOVE** `http://localhost:3000` 與 `http://localhost:3000/**`：隔離 dev 永遠不使用 production Auth；本機合成測試不能使用這些 production allowlist。
- **REMOVE** `https://trip-record-app.vercel.app`：**僅在 hotfix app 已正式部署、確認 Google-only UI／API 生效後移除**。已讀取 `git show c3c6686:features/auth/api.ts`：目前 production build 的 Google `redirectTo` 為 `window.location.origin + '/'`，但 `sendMagicLink` 的 `emailRedirectTo` 是沒有尾斜線的 `window.location.origin`。因此不能在仍部署 c3c6686 時提早移除無尾斜線項目；新版上線後此 retired Magic Link 才不再使用它。Email provider 現已停用不改變這個部署時序。
- **NEVER** 新增 `*.vercel.app` 或其他廣泛 wildcard。
- **PREVIEW**：從 Vercel dashboard 複製一個確切 branch alias，確認後加尾斜線，暫時加入 `https://<project>-git-<branch>-<scope>.vercel.app/`。這只是格式，不能原樣貼 placeholder、猜測 URL 或加入 wildcard；驗收完成後移除該確切項目。若走選項 A，加入 staging Supabase 的 allowlist；選項 B 才暫加 production Auth。

### Preview OAuth acceptance plan — owner 選 A 或 B（尚未選擇／執行）

**A — 隔離 staging Supabase project（free tier）**：新建 cloud resource 是 owner 決定；本工作不建立。只放 synthetic data／測試成員與 staging SQL，套 hotfix app／SQL／Storage policies；須將該 staging project's Supabase Auth callback 加入 Google OAuth client，配置 Preview-scoped Supabase／server／媒體環境變數與確切 Preview redirect。不可把 production secrets／資料複製到 synthetic staging。此選項可先驗證整合，但正式恢復仍須 production smoke。

**B — Preview 使用 production Auth／DB**：只在 **hotfix SQL 已套用、SQL postcheck／caller-role gate 通過，而且第 6 步 Data API 決策與啟用條件已滿足後** 執行。使用 owner 與一位朋友的帳號，不將正式憑證或資料交給自動測試。Owner 控制短暫啟 API；失敗立即維持／恢復停用。不在 unrestricted 舊 DB 上跑 Preview OAuth smoke。

兩個選項均使用同一候選 build、確切 Preview alias／redirect，逐項記錄：

1. 無痕首次登入未受邀的新 Google 帳號：回 `/`、顯示未授權，13 表／旅程／媒體不可見，不能靠改 localStorage 認領。以同源請求測八 routes：`/api/photos/urls`、`/api/photos/presign`、`/api/photos/object`（DELETE）、`/api/places/search`、`nearby`、`details`、`hours`、`import-list`；無 bearer 401、有效但 unbound bearer 403，不產生新簽名／上傳／外部 Places 呼叫。
2. Owner Google 登入：回 `/` 並完成資格檢查，只呈現授權範圍群組／旅程（admin 依既有權限可見全站）；確認歷史資料可讀。朋友用預先指定 email 的 verified Google identity 首次登入：claim 恰好綁原 member UUID、歷史引用不變；再登入不得另建 member 或重綁。對照 [PGlite claim 回歸](../../tests/db/hotfix-rls.test.mjs) 的 `R3-3 confirmed email signup and unverified Google cannot claim; verified identities serialize one binding`（含 CLAIMED／MEMBER_BOUND／ALREADY_BOUND）；單連線測試不能代替實際並行驗收。
3. 載入照片縮圖、原圖、封面與影片：signed URL 正常、`/api/photos/urls` no-store、沒有 public R2 讀取；他組／unbound 無新簽名。記錄狀態與 TTL，不保存完整 URL／token。
4. 登出：顯示 Google-only 登入畫面，上一帳號文字／圖片消失、成員／query／媒體／偏好清除、channels 關閉。切換 owner→朋友，再反向切換：只有目前帳號授權資料、沒有切換後新發出的舊 bearer 請求；無權直接 trip URL／跨組 CRUD／媒體簽名均拒絕。admin 不能用作跨組拒絕的反例，須用非 admin 朋友及非其群組旅程。
5. 保持同帳號 idle 至真實 token 更新，回前景確認 `TOKEN_REFRESHED`、API 改用更新 token，頁面／草稿／媒體快取保留，不閃回 login、不重新 claim。兩個 session 的可見20s refetch／focus與hostile subscriber隔離依第 6 步一併驗證。
6. 記錄候選 commit/build、Preview alias、選項 A/B、環境名稱、測試時間、匿名化帳號角色、每項 pass/fail、HTTP status／reason code、claim 前後 UUID 相等與 aggregate、token 更新事件／過期時間、清理／移除 Preview allowlist 的時間。HAR／截圖須遮掉 email、bearer、refresh token、URL hash、完整 signed URLs 與真實資料；不把原始認證資料放 repo。

**Release blockers**：Dashboard inspection **DONE**；Real OAuth integration **NOT VERIFIED**。未完成以上驗收前不能宣稱 **service restored**，但此 blocker **不阻擋 Data API 保持 OFF 時部署 hotfix app／套 SQL**。備份／schema／SQL caller-role／媒體 switch-over／Data API owner 決策 gates 繼續適用。Auth account 建立不等於 app 授權；不能為通過驗收放寬 claim／RLS。

正式 Auth、Google provider、R2 CORS、Vercel 環境與供應者配額由 owner 操作，本工作未修改。

## 相依套件部署注意（Hotfix 1.0 dependency batch）

Next／eslint-config-next 從 16.1.6 升至 **16.5.3**，屬 minor upgrade。建立 **Vercel Preview** 後依上方 A/B 計畫驗證登入、旅程頁、行程／試算表預覽、相簿與 server API 權限。選 A 可先在獨立 staging project 驗收；選 B 則先在 production Data API OFF 下部署 hotfix app／套 SQL，通過第 6 步決策後才做 Preview OAuth smoke。Owner 依證據決定恢復服務；本機 mock／隔離 build 不等同供應者環境驗證。

SheetJS 使用固定官方 tarball `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`；Vercel 冷安裝必須能從 **cdn.sheetjs.com** 下載，其他套件使用 registry.npmjs.org。package-lock.json 的 SHA-512 integrity 固定內容（已核對與 Phase 1 lock 相同），請連同 package.json 提交／部署並保留 lock，不要改成浮動 latest URL 或退回有已知公告的 registry 0.18.5。

本機隔離 build 僅在 throwaway snapshot 選用 webpack，因 Turbopack 拒絕 snapshot root 外的 node_modules symlink；repository `next.config.ts` 及 `build: next build` 不變，Vercel Preview 仍需驗證實際預設建置。

### Google Cloud OAuth（Owner 2026-12-25 Dashboard 盤點）

| 項目 | 狀態 |
|---|---|
| Project / Client | `trip-app` / `Trip-Record`（Web application）— DONE |
| Audience / Publishing status | External / **Testing** |
| Test users | 0 — **非阻擋項（2026-12-25 更正）**：Google 官方「Manage App Audience」說明，若 app 只要求 name、email、profile 的子集（含 Sign in with Google），使用者不必列在 Test users，也不會看到警告，授權不會在 7 天後失效；若日後加入其他 scope，此例外即不適用，屆時需加入 Test users 或發布。來源：https://support.google.com/cloud/answer/15549945（讀取日 2026-12-25）。真實登入仍須於驗收時確認。 |
| Client ID 與 Supabase 一致、Callback 一致、JS origins | DONE |
| Scopes（Data Access） | `openid`、`userinfo.email`、`userinfo.profile` — DONE |
| Runtime scopes（程式碼核對） | `signInWithOAuth({ provider: 'google', options: { redirectTo: origin + '/', queryParams: { prompt: 'select_account' } } })`，未指定額外 `scopes`、無 `access_type=offline`；c3c6686、hotfix、Phase 1 三個版本一致 — 程式碼核對 DONE |
| Localhost JS origin | 建議在 hotfix 驗收後移除（隔離開發不使用正式 OAuth client）。 |
| Real OAuth login / claim | **NOT VERIFIED** |


## B1 API security gate

[API_SECURITY_MATRIX.md](API_SECURITY_MATRIX.md) 是本批完整8-route／8-handler inventory與56 caller-cell unit證據；7僅POST數量。Owner真實smoke須涵蓋invalid／expired token（401）、unbound（403）、cross-group三照片路由（403）、同組與admin成功；Places無群組resource、cross-group bound member可200。全部token經getUser驗證、只用caller-scoped DB；無Supabase service-role。Rate limiter／通用HTTP body cap尚未實作，owner審查配額與用量；不能將欄位上限誤當總流量上限。逐欄production schema仍須按fingerprints差異核對；未假設新uploader欄位。
