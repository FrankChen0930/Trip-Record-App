# Hotfix 1.0 部署與緊急回滾

**本文件是待 owner 執行的計畫；本工作未連線正式服務、未跑正式 SQL、未部署。未取得 schema dump、可還原備份前，不可宣稱可直接上線。** SQL 在 `supabase/hotfix/`，刻意不進 migrations，正常 inferred-baseline reset 不套 hotfix；PGlite 測試額外套 baseline + hotfix。

## 0 — 備份、schema dump、假設核對（必要阻擋點）

使用 PG 17 相容 pg_dump、owner 授權的安全連線與 private PGSERVICE／互動密碼，輸出到 repo 外的加密備份目錄。不得把密碼放命令列、公開文件、Git 或測試紀錄。操作方自行選定私有 BACKUP_DIR；以下僅示範操作形式，不會由 agent 執行：

```sh
pg_dump --format=custom --file="$BACKUP_DIR/pre-hotfix.dump"
pg_dump --schema-only --file="$BACKUP_DIR/pre-hotfix-schema.sql"
pg_restore --list "$BACKUP_DIR/pre-hotfix.dump"
```

保留 checksum、時間、工具版本、復原所需資訊與受控副本；依 `docs/ops/BACKUP_AND_RECOVERY.md` 在隔離本機復原並核對，僅 `pg_restore --list` 不足以證明備份可用。盤點 R2／Storage 原圖、影片、縮圖、封面；Postgres dump 不是物件備份。Supabase Free 的目前「沒有備份」不能靠 rollback SQL 補救。

比對 inferred baseline 與 DESIGN 的六類假設，逐一審查實際 columns、FK、policies、function body/owner/security/search_path/ACL、所有 exposed views/schemas、role membership、triggers、default ACL、table owner、extension defaults、Storage bucket/policies、publication/replica identity。任一差異先修 SQL／程式／測試再 review。若照片存在 uploader 欄位，必須補 uploader==caller 或 admin 的刪除檢查。

forward 會在未知 views／authenticated 可執行的未知 SECURITY DEFINER／新函式名稱碰撞時整筆拒絕，不要為通過而刪掉這個 guard。舊 p2b **不可執行或複製整份**；遇到其遺留函式應人工審查、撤銷不必要 EXECUTE，保留 review 證據。不可全域移除 policies。Snapshot 私有 schema 不加入 API exposed schemas，不授 schema usage，不提供使用者寫入。

確認 release 所使用的 lockfile／node_modules 已完成另批 dependency patch。本機實際共享安裝 Next 16.5.3，manifest 記錄 16.1.6；本工作不修套件，CI／Vercel 必須用核准 lockfile 重建。

## 1 — 三個尚未綁定成員的 email 準備

Owner 私下逐位核對要使用的 Google 帳號／已驗證信箱與既有固定 member UUID；不按暱稱或 PIN 判定身分。備份後只設定三列的 email，不改 id、歷史費用／票券、PIN，也不預先把 user_id 指給猜測的帳號；原兩個綁定不變。文件及測試不能記錄實際 email／UUID。

SQL 上線前可由 owner SQL Editor 對指定 id 做參數化 UPDATE email；上線後用 admin session 呼叫 `app_admin_update_member(member,new_email,new_role,new_user_id)`，此 RPC 是完整指定這三欄，**保留該列原 role/user_id**，不要用 NULL 覆蓋既有綁定。新的 unbound 列 user_id 原本才是 NULL。沒有通用 email 編輯 UI，本次不新增大型管理功能。

以 aggregate 確認 email 無重複／UID 無重複、至少一個唯一已綁定 admin。若不確定指定 email 正確，先維持未授權，owner 重新核對。首次 Google 登入會建立 Auth account，但直到 verified email RPC 成功才獲平台資格。

## 2 — 先部署相容 app（preview → production）

先在 Vercel preview，使用隔離測試環境／經審查的 staging schema，不連正式資料做自動測試。驗證 SQL 尚未套用時，既有 user_id 綁定帳號可登入：缺少 claim/list RPC 的 PGRST202 才走安全欄位 fallback；未綁定帳號仍拒絕，不再 PIN／email 自助 UPDATE。

再在 staging 套 hotfix，測同一 build 的 RPC／RLS 路徑、兩種群組、NULL group admin、合法 CRUD、歷史分帳／票券、原圖／縮圖／影片、7 個 API bearer、封面及 Realtime。`requireTrip` 的明確群組檢查在 RLS 前後都有效。所有 request 要以實際 session bearer 傳給 server API，不能只帶 anon key／Origin。

確認 preview 後才由 owner 部署相同 build 至 production。**先 app 後 SQL** 是因舊 server client 沒有 bearer、名冊讀 `*`，若先上 SQL 會中斷合法使用。這段窗口 DB 舊漏洞仍在，安排短維護窗口，暫停共編並準備立即完成 3–5。不要把 app UI gate 當成已關閉匿名 REST。

## 3 — Read-only preflight

由 owner 執行 `supabase/hotfix/preflight_readonly.sql`（只 aggregate，輸出不可包含個資）。預期 members=5/bound=2/unbound=3、trips=6；其餘依 owner 已確認數量核對。檢查 duplicate_user_ids/emails=0、active_admins≥1、NULL／dangling trip／itinerary counts、沒有錯誤 FK 或未知 function/view。NULL-group trips 可存在但只能 admin，需由 owner 確認哪些朋友因此看不到歷史旅程；不自動改 group_id。

資料、schema、ACL、備份或測試任何一項不符就停，不套用。預檢和 forward 之間避免其他 schema 變更／成員綁定操作。

## 4 — 套用單一交易

Owner 以 postgres 執行 `20261225000100_hotfix_rls.sql`，文件本身含 BEGIN/COMMIT。不得手動分段跳過錯誤。會保存原 ACL、撤權、建立 helpers／RPC、開 13 表 RLS、建立 bounded policies，沒有正式資料重寫或欄位刪除。失敗時確定 ROLLBACK，再排查；不要讓 SQL Editor 保留 aborted transaction。

另外審查 `storage_policies_draft.sql`，確認既有 trip-covers 寫入政策都受限制，再由 owner 套用。這是獨立草稿，不隨核心 hotfix 自動套用。它不改讀取政策／public bucket，非 trip-covers bucket 保持原規則。若 cover UPDATE 的原 SELECT 權限不足，先補經審查的最小 SELECT，不可全開其他 bucket。保留原 Storage policy dump，供獨立回滾。

## 5 — Postcheck 與逐人 smoke

執行 `postcheck_readonly.sql`：13 public tables 全部 RLS enabled；每表 anon_any_privilege/anon_any_column=false、guard_count≥1；pin_read/direct_email_read/role_write=false；unexpected_executable_definers=0。確認 anon_executable_public_functions/anon_accessible_public_sequences=0；同時核對 anon 的 column、sequence、function 權限與 default ACL；FORCE 不要求。

| 操作者／路徑 | 人工 smoke 必驗 |
|---|---|
| 無痕匿名 | 所有 app route 顯示登入；直接 REST/RPC／7 API 拒絕，不能以偽造 Origin 開權。 |
| 新的非受邀 Google 帳號 | 顯示尚未授權；13 表無可見資料；places quota 路由 403；PIN／localStorage 無法認領。 |
| 原兩個綁定帳號 | 不需重新認領；各自群組清單、直接 URL、同組 CRUD、票券／費用／memo／journal／photo 全測。 |
| 三個待綁定朋友，各自實測 | 登入 email 已驗證且正好一列才自動 claim；舊 member id 不變、歷史費用／票券仍在、正確群組可見、他組不可見。沒有預填 email 者應拒絕。 |
| admin | NULL-group 歷史旅程、名冊、群組關聯、email 準備／RPC 可用；PIN 不能讀。 |
| 兩個同組 session + 他組 session | 行程／票券／費用 Realtime 同組更新、他組隔離；特別核對 DELETE payload，不只看 UI filter。 |
| 媒體 | 合法影像／縮圖／影片簽名與 PUT；錯 trip/key／大小／MIME 拒絕；刪除有 row、跨組／無 row 拒絕；R2 錯誤可見、可重試；封面上傳／更新／刪除。已知 public URL 仍可讀，記錄 residual。 |
| 換帳號／登出 | 保護頁卸載、query cache 清除、channels 關閉，不能看到上一帳號清單。 |

檢查前後各表 aggregate 數量，除了經本人 claim 新增的 user_id 與刻意 smoke 的合成資料，不應有歷史資料改變。不要把實際 email、PIN、票券／媒體 URL 寫進驗收文件、log 或 screenshot。

## 6 — 回滾觸發與順序

單純政策／權限錯誤，優先在 staging 重現、修復小範圍 grant 或 policy，保持匿名封鎖。若既有使用者大量被鎖、主要 CRUD／媒體／Realtime 中斷且短時間無法修復，由 owner 決定回滾或維護停機。**Rollback 會重開原匿名洞，應選擇維護停機而不是長期帶洞服務。**

1. 暫停寫入／共編，確認備份和第一次 forward 的私有 ACL snapshot 還在，保留事故時間和 aggregate 證據。
2. 以 postgres 執行 `20261225000100_hotfix_rls.rollback.sql` 的整個交易。只移除本次命名的 policies/functions、關閉 13 表 RLS、依保存 ACL 還原有效權限，再刪除 snapshot schema；不動歷史資料／既有 policies。沒有 snapshot 就不要猜權限，依審查過的備份／dump 還原。
3. App 可以留新版：缺 RPC 時既有綁定仍可用；新朋友仍不會 PIN 認領。若必須回退 build，owner 選已審查版本並留在維護窗口；舊 build 不可搭配新 RLS 正常服務。
4. Storage 政策獨立處理：只 DROP 本次 hotfix_cover_* 的 3 allow + 6 guard policies；既有讀取/public flag 未改。若後續另有 bucket 設定變更，必須依原 dump 回復，核心 rollback 不會操作 storage.objects。
5. Aggregate 檢查資料無損與已知服務狀態，修正後重跑測試、產生新備份再套 forward；PGlite 已覆蓋 rollback→forward 與重複 forward。回滾不會撤銷已完成的 email claim，固定 member id／歷史引用仍保留。

## Supabase Auth 設定需 owner review

保留 Google OAuth provider、正確 site URL／preview+production redirect allowlist，移除不需要的廣泛 redirect；確認 email verification、帳號連結與 email change 設定。是否停用 public signup 是操作選擇：停用會阻止新朋友第一次 Google 登入，必須先有受控建立帳號的流程；允許 signup 也不授 app 權限，本 hotfix 的唯一綁定／RLS 可拒絕陌生帳號。不可為省去設定而放寬 unbound policy。正式 Auth、Google provider、R2 CORS、Vercel 環境與供應者配額由 owner 操作，本工作未修改。

## 相依套件部署注意（Hotfix 1.0 dependency batch）

Next／eslint-config-next 從 16.1.6 升至 **16.5.3**，屬 minor upgrade。先建立 **Vercel Preview**，smoke-test 登入、旅程頁、行程／試算表預覽、相簿與 server API 權限，再由 owner 決定正式部署。本機 mock／隔離 build 不等同供應者環境驗證。

SheetJS 使用固定官方 tarball `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`；Vercel 冷安裝必須能從 **cdn.sheetjs.com** 下載，其他套件使用 registry.npmjs.org。package-lock.json 的 SHA-512 integrity 固定內容（已核對與 Phase 1 lock 相同），請連同 package.json 提交／部署並保留 lock，不要改成浮動 latest URL 或退回有已知公告的 registry 0.18.5。

本機隔離 build 僅在 throwaway snapshot 選用 webpack，因 Turbopack 拒絕 snapshot root 外的 node_modules symlink；repository `next.config.ts` 及 `build: next build` 不變，Vercel Preview 仍需驗證實際預設建置。
