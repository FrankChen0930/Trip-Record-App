# Phase 1 batch A：成員、同行、邀請與稽核

狀態：本機實作／合成驗證；**不是 production migration 或整個 Phase 1 完成宣告**。核准範圍為本次 coordinator 的 batch A；無 UI、遠端連線、部署、commit／push。正式 Data API 由 Owner 關閉，hotfix 是之後必須先套用的安全基準。本批不改動此狀態。

## 規格與設計決策

依 [正式規格](../../spec/Trip_Record_Phase_1_2_Spec.md) §1.1–1.3、§2.1、§7.1–7.2、§10 A02–A07／A11：

- `trip_members.platform_role` 只有 `owner/member`，預設 member。舊 `role=admin` **不自動升級**。`group_members.role` 為群組 admin/member，只有 Owner 的 RPC 可任命。
- `trip_members.status` 為 unbound/active/suspended/archived；首次 migration 依 user_id 有無回填 active/unbound。停權覆蓋群組、同行、申請狀態與原有 hotfix helpers。待審放在申請，不改動已加入帳號狀態。
- 首次遷移的既有旅程 `legacy_eligible=true`、`legacy_group_edit=true`，但僅遷移當下 `trip.group_id → group_members` 的固定 `legacy_trip_access` 快照保留原有存取；新旅程兩者皆 false、visibility 預設 group_shared。**明確 private 仍拒絕非同行者**。legacy 旗標不會建立任何同行關係，也不授予主辦人權限。
- organizer nullable；舊旅程不推測主辦人。新旅程要求建立者為所屬群組成員，資料庫自填主辦人並在同一筆交易建立同行關係。一般 authenticated 不能偽造 organizer、group 或 legacy flag。
- 三種目標 group／group_trip／trip 與 quick／review／email_bound 都實作。預設審核、7 天、10 席；email_bound 必須一席。trip-only 不加入群組，group-only 不加入歷史同行。Owner／該群組 admin 可邀請新使用者；主辦人只能用 review/email_bound 邀請指定的可見既有 active 成員，無全站搜尋。
- 所有取得資格都檢查受信任 `auth.identities` 的 Google provider、已驗證 Email；不信任 JWT 可自訂的 user_metadata。一般新申請不先建立 member。批准／快速接受後建立新的 member UUID；僅 email_bound 且明確 binding_member_id 才能綁定舊 UUID。**不因相同 Email 自動認領**，也不使用 PIN。
- 新帳號 member 暱稱暫為「新成員」，Email 不複製到名冊，避免與舊未綁定 Email unique 衝突。Google 顯示名稱／頭像與可編輯暱稱由後續登入 UI 接線；本批不實作 UI。
- 邀請伺服器以 `gen_random_bytes(32)` 產生原始 token，建立 RPC 僅回傳一次；DB 只存 SHA-256 bytea 摘要。`pgcrypto` 須在 extensions schema，位置不同即拒絕並要求 schema review，不移動既有 extension。
- preview 只回目標種類、模式、期限、是否有席，需登入，不透露群組／旅程名稱、ID、信箱或備註，不耗席。呼叫 accept 是本人明確接受的介面；不可由 render／preview 自動呼叫。
- 接受、批准、撤銷一律先鎖邀請列；member 建立／綁定再鎖 member table。group+trip、receipt、席次、member、audit 同交易，失敗全數回復。最後一席以鎖與 used_count check 保護；receipt 唯一邀請／帳號防重複。已有完整關係不再耗席；receipt 不會恢復已撤銷的同行關係。
- 批准再次確認有效期、撤銷、席次、Google 身分、目標 group/trip、當前審核權與建立者權限。撤銷不撤回既有資格；待審批准被拒絕。重複 accept 回 already_joined；重複批准回 APPLICATION_NOT_PENDING。
- group admin 可審核該群組／其旅程；主辦人可建立指定既有成員邀請，但審核與撤銷交由 Owner／群組 admin（§1.1 管理表）。退出群組即失去旁觀權，獨立同行關係保留；removeGroupMember 只回傳呼叫者可讀的該群組旅程 ID，並一律附不含數量的通用提示，不透露隱藏私人旅程的存在；另有 removeParticipant 明確撤銷。

## Schema

| 物件 | 內容／限制 |
|---|---|
| trip_members 新增 | platform_role、status；原 id／user_id／帳務文字不重寫 |
| group_members 新增 | role 預設 member；pair unique 沿用 baseline，正式 constraint 尚待逐欄核對 |
| trips 新增 | visibility、organizer_member_id、legacy_group_edit、legacy_eligible（僅首次遷移固定；無 client INSERT/UPDATE grant） |
| legacy_trip_access | trip/member PK、source=legacy_group_snapshot、created_at；首次遷移固定，不隨入群增長；無 client grants |
| trip_participants | trip/member 複合 PK；kind=group_member/cross_group/one_off/unbound；added_by、created_at |
| invitations | token_hash unique；target、group/trip、mode、expiry、max/used、created_by、revoked_at、note；bound_email、binding_member_id、existing_member_id、privileged_binding_confirmed 僅 RPC 內部可見 |
| invite_applications | invite/user unique；applicant member nullable；applicant_display_name、applicant_masked_email 僅限 reviewer RPC；pending/approved/rejected/expired/withdrawn；決策者與時間 |
| invitation_receipts | invite/user PK，儲存成功接受的 member UUID；無原始 token |
| audit_logs | actor member、action、target type/id、空 metadata、時間；僅 Owner 可讀，client 無寫入／修改／刪除權 |
| itinerary/bucket/photos 新增 | phase1_shared=false；需主辦人明確發布，舊內容不自動發布；直接 client 修改已發布內容會取消發布 |
| app_phase1 私有 schema | helper、trigger、hotfix 函式／policy 定義快照、首次回填與 active marker；無 client USAGE／EXECUTE |

新表全部 RLS、anon 無權、無 client 寫入；開放 client SELECT 的表具 permissive＋restrictive fence，legacy_trip_access 完全不開放 client SELECT。申請者只能讀本人狀態欄位；管理員透過限欄 queue RPC 取得其管理範圍。invitations 的 token_hash／Email／note 不在一般 SELECT grant 或列表 RPC。

保留未知既有 policies，只替換指定 hotfix policies；restrictive fence 抵擋寬鬆 permissive policies。現存 view／BYPASSRLS／服務角色等仍需正式 catalog review。覆寫 hotfix 的 `app_is_admin` 為平台 Owner；舊自動 Email claim 改回 INVITATION_REQUIRED，舊任意綁定 RPC 拒絕。群組角色、綁定、成員新增不接受直接 client 寫入。

## 權限表與分享欄位

**普通 Owner 無旅程讀寫 bypass**；Owner 讀寫維護工作階段不在本批（R6 DB 回退封鎖另述）。helpers 為 SECURITY DEFINER、空 search_path，所有表／函式引用具 schema，只有對外 RPC／布林 helpers 授予 authenticated EXECUTE。

`app_trip_role` 回 organizer/participant/spectator/none。`app_can_read_trip` 表示可取得摘要；`app_can_edit_trip` 表示同行或 legacy 快照共編（private 除外）；`app_can_manage_trip` 僅主辦人。保留的 `app_can_access_trip` 改成 edit 語義，避免旁觀資格擴大媒體修改權。若存在 storage.objects，額外 restrictive `phase1_media_pending` 持續封鎖 trip-covers／trip-photos，因既有 media helper 仍含舊全站 admin 例外；不改 emergency lockdown，也不重寫 hotfix。媒體批次須先以新同行／文件模型取代 helper，再另行 review 此 fence。此 fence 會讓舊 hotfix 指紋重跑拒絕，這是刻意的順序保護；不可關閉 drift check。

RLS 不能做逐列欄位遮罩。新旅程 raw `trips`／child rows 不直接開給 spectator；只經 `app_trip_summaries`／`app_trip_shared_content` 明確投影，符合 §1.2 欄位排除。

| 項目 | 新旅程主辦／同行 | 同群組 group_shared 旁觀者 | limited 旁觀者 |
|---|---|---|---|
| 摘要 | 名稱、日期；封面需媒體整合 | 相同限欄 RPC | 相同限欄 RPC |
| 每日行程／地圖 | 僅 activity raw rows 可讀寫；ticket／未知分類拒絕 | 僅明確發布 activity：id/day/startTime/endTime/location/lat/lng | 不可 |
| 景點／備選 | 僅 attraction raw rows 可讀寫；note／accommodation／未知分類拒絕 | 僅發布 attraction：id/title/lat/lng | 不可 |
| 一般相簿 | raw photos 可讀、可新增 metadata | 僅發布相簿 id/day；本批不回媒體 URL/key | 不可 |
| 住宿 | 暫拒絕，私人訂房欄位尚未拆分 | 不可，booking_url／note 未拆分 | 不可 |
| 支出 | 同行可讀；新旅程寫入暫拒絕 | 不可 | 不可 |
| 票券狀態／票券連結 | 所有旅程暫拒絕，缺固定本人／grant | 不可 | 不可 |
| 個人 memo | 僅 member_id=本人可讀寫；未知共用 memo 暫拒絕 | 不可 | 不可 |
| journals | 所有旅程暫拒絕，缺作者及私密分類 | 不可 | 不可 |
| 同行名單 | 同行可見必要 nickname/kind；增刪限主辦人 | 不可 | 不可 |

private 無旁觀摘要或分享內容。group_shared 明確發布也不回 note、map_url、ticket_link、booking_url、私人備註、原始 JSON、Email、相片 URL/key 或未發布資料。unknown item_type／category 採拒絕。封面暫回 null，album 只有索引；媒體批次實作簽名與分類前，不能聲稱相簿／封面功能完成。具 legacy_eligible 且開啟 legacy_group_edit 的旅程只為固定快照成員保留一般共用行程、景點、歷史共用支出與相簿的共編，且須 active、仍在原群組、旅程非 private；不保留私人資料的舊寬鬆權限。此快照只保留遷移時既有成員的 production 行為，不是同行回填；之後入群者僅依 §1.2 旁觀 allowlist，不取得帳務、私人內容或編輯權。主辦人／Owner 可經 app_set_legacy_group_edit 關閉開關；RPC 拒絕 true／NULL，Owner 也不例外。

原 schema 不足以區分支出作者、票券本人、共用 memo、私人日記、相片上傳者。因此新旅程支出寫入／相片 metadata 更新及刪除採較窄權限；票券、日記與私人訂房對所有旅程先拒絕；相片發布由主辦 RPC 留 audit。這些是待補欄位／整合，**不是將規格中的協作或本人權限刪除**。`lib/authz` 保留完整目標規格，SQL adapter 在資訊不足時進一步拒絕；兩側都已加入明確 legacy flag、固定快照與測試，群組關係不會變成同行。

## RPC 契約與 typed client

`features/invitations/api.ts`／`features/memberships/api.ts` 提供注入式 factory（單元測試用合成 client）與 lazy default Supabase client；測試 import 不初始化真實 client。正常回傳型別沿用 lib/authz 的目標、模式、狀態、kind；識別既有對象使用 member UUID，SQL 內解析其已綁定 user_id，不向發起人暴露 Auth UUID。

| RPC | 輸入／輸出及權限 |
|---|---|
| app_create_invitation | p_target={type,groupId,tripId?}、mode=review、expires_at?、max_uses?、note?、bound_email?、binding_member_id?、existing_member_id?、confirm_privileged_binding=false → {id,token}；token 不得持久化或進 analytics |
| app_preview_invitation | p_token → {targetType,mode,expiresAt,available}；登入後最少資訊，不消耗席次 |
| app_accept_invitation | p_token → {status: joined/already_joined, memberId} 或 {status,applicationId}；本人顯式操作 |
| app_approve_application | p_id → joined/already_joined；Owner／對應群組 admin |
| app_reject_application / app_withdraw_application | p_id → void；管理員拒絕／本人撤回 pending |
| app_batch_approve_applications | p_ids（最多100）→ [{id,ok,result? ,error?}]；逐筆 savepoint，錯誤只回白名單 symbolic code |
| app_revoke_invitation | p_id → void；鎖列，禁止後續加入／批准 |
| app_list_invitations | → 管理範圍或自己建立的限欄列表，無 hash／note／Email |
| app_list_invite_applications | p_invitation → id/status/nickname/ masked_email/created_at/decided_at；群組範圍檢查 |
| app_my_applications | → 本人 id/invitation_id/status/created_at/decided_at；pending 資格不影響原平台權限 |
| app_set_legacy_group_edit | p_trip／p_enabled=false → void；主辦人／Owner 僅可關閉；true／NULL 回 LEGACY_ENABLE_FORBIDDEN，不改資格／快照 |
| app_current_membership | → 本人 id/nickname/status/platformRole/groups[{groupId,role}] 或 null |
| app_list_trip_participants | p_trip → member_id/nickname/kind；主辦／同行 |
| app_trip_summaries / app_trip_shared_content | → 上述明確投影；limited 不回分享內容 |
| app_set_group_admin | p_group,p_member,p_admin → void；僅 Owner，必須已有 group relation |
| app_set_member_status | p_member,p_status → void；僅 Owner，禁止自停用，active 必須已有綁定 |
| app_remove_group_member | p_group,p_member → {remainingTripIds}；本人退出或群組 admin 移除普通成員；不能藉此移除 admin／Owner |
| app_add_trip_participant | p_trip,p_member → void；主辦加入同群組 active/unbound 成員；跨群組用明確既有成員邀請 |
| app_remove_trip_participant | p_trip,p_member → void；主辦，不能刪除自身主辦關係 |
| app_set_trip_visibility | p_trip,p_visibility → void；主辦，留 audit |
| app_publish_trip_item | p_trip,p_kind=itinerary/place/album,p_id,p_shared → void；主辦，留 audit |
| app_list_audit_logs | p_limit=50（1–500）→ 最新紀錄；僅 Owner |

錯誤回傳 message 為 symbolic code（如 INVITE_EXPIRED、INVITE_FULL、WRONG_EMAIL、BINDING_CONFLICT），SQLSTATE 使用 P0001／42501；TS `MembershipApiError.code` 保存安全代碼，message 為繁中。未知 DB 細節一律「操作失敗，請稍後重試」，不回 raw message／payload。批次錯誤逐人呈現時使用同一映射。

## Migration、回填與 rollback

檔案只在 `supabase/phase1/20261226000100_phase1_membership.sql` 及同名 `.rollback.sql`，不屬 `supabase db reset` migration chain。套用順序為隔離 baseline → core hotfix → Phase 1；媒體 hotfix 已套用的情況另有相容測試。本批不替換或修改 hotfix／舊 draft。

**UNVERIFIED production dependencies**：既有表逐欄型別、nullable、FK、unique、預設值、grants、triggers、pgcrypto schema 仍僅依 [SCHEMA](../../database/SCHEMA.md) 本機 inferred baseline；fingerprint 不能證實這些。正式套用前需逐項核對與獨立核准。首次執行若已有同名 Phase 1 表／關鍵欄位會拒絕；active 狀態重跑拒絕 PHASE1_ALREADY_ACTIVE，避免錯當冪等 migration。完成 rollback 後可重套用，首次回填不重跑，不把新旅程重新標成 legacy。

Owner 待辦（不由 worker 執行）：

1. 指認真正 Owner；所有舊 admin 預設仍 member。人工獨立 SQL 範例只使用合成 UUID：`update public.trip_members set platform_role='owner' where id='00000000-0000-4000-8000-000000000020';` 必須核對 active／user_id 與回復管道，不能把示例直接用於正式。
2. 逐一指定 **6 趟舊旅程**主辦人，無證據者保持 NULL；本次沒有載入或列出任何真實旅程。
3. 逐趟核對同行證據並手動確認，不能把整組成員當歷史同行。依固定 member UUID 建立關係，核對主辦人 trigger、原本同行與離組者，最後明確設 legacy_group_edit=false。
4. payer／participants／split_details／ticket member_name 保留原值；同名、改名、自訂零元與不明資料不猜人、不合併。無群組旅程保持 restricted；unknown wish 以 restrictive owner fence 拒絕，含平常的 Owner；個人收藏只限 found_by 本人。
5. 完成媒體、帳務作者、票券本人／授權、共用筆記與日記作者分離，才解除對應的新旅程拒絕。

Rollback 是**保留資料且維持封鎖的權限回退**：第一步保存 authenticated ACL 並撤銷 public／anon／authenticated 對全部 public 表（含 column ACL）的權限及 public 函式 EXECUTE；保存並撤銷 sequence ACL（USAGE／SELECT／UPDATE 與 grant option），同時對每張表安裝 restrictive maintenance fence；之後才還原指定 hotfix definitions、移除 Phase 1 policies／triggers。所有資料表原名保留，僅卸除政策與入口，不刪除／改名資料；快照、participants、applications、receipts、audit、停權狀態與新增欄位均保留。Storage restrictive media lockdown 保留。回退交易完成後仍在 DB 維護封鎖，不能把 Data API 關閉當成唯一保障。

解鎖是獨立 Owner 操作：先審查並重新套用 Phase 1 forward，再執行 `supabase/phase1/maintenance_unlock.sql` 恢復保存的 authenticated ACL（含 sequence 原有權限與 grant option，不補上未有的 grant）、移除 maintenance fences。未重套用即拋出 REAPPLY_PHASE1_REQUIRED；重套用本身也不恢復 RPC EXECUTE。解鎖後由 Phase 1 的 active/status helper 繼續拒絕原已 suspended／archived 者，private、邀請認領與快照語義不退回 hotfix 舊規則。anon 及 media restrictive fences 不解鎖。本腳本僅供隔離演練，正式 schema／ACL 仍需核實與獨立核准。

## 驗收與限制

`tests/db/phase1-membership.test.mjs` 僅在 PGlite 記憶體、synthetic Auth identities／example.test 資料執行；bootstrap 可注入 pgcrypto extension，既有測試預設行為不變。

- A02：anon／未受邀／待審／停權拒絕；本人申請只回狀態欄位；自動認領失效。
- A03：全部九種組合、預覽零耗席、重複接受、錯誤信箱／未驗證 Google、過期／撤銷／滿席、審核二次驗證、批次逐筆結果。故意讓同行寫入失敗以驗證 group+trip/member/receipt/席次全數回復。
- A04：指定綁定保留 member UUID、expense 原列、票券／帳務文字；衝突不改原綁定。這不是完成文字帳務轉固定 ID 或真實餘額驗證。
- A05／A06：甲至庚、private/limited/shared、入退群、同行獨立權、主辦自動同行、admin 跨群拒絕、Owner 無旅程 bypass、主辦不能邀新人。
- A07：DB fence／限欄與 audit 不可變、內部 helper 無 client EXECUTE；**未覆蓋**真人 Auth、Realtime、遠端 Storage／R2、簽名或撤權後快取。
- A11：既有 expense row 原值保留、無群組不開放、legacy 相容、不做全群歷史回填、rollback 重套用不重複建立。**未完成**真實同名消歧、帳務對帳或正式還原。

PGlite 一個 instance 一個 backend；不能把兩個獨立 instance 當作共享 PostgreSQL 連線。已驗證一席兩次不同使用者依序接受，以及同一 backend 排隊的 Promise.all 競爭；**真正多 session 的同時交易鎖仍待隔離 PostgreSQL 驗證**，不宣稱已證明並行正確性。

申請 expired 為預留狀態；目前過期會以 INVITE_EXPIRED 拒絕接受／批准，不會背景更新 pending。後續 UI 依期限提示重發，若需要持久 expired 狀態須另接排程／明確管理操作。新帳號 Google 暱稱／avatar 預填、cache 清除、原 UI RPC 改接與所有媒體功能屬後續批次。

實際指令與結果在本文件末尾完成紀錄；mock E2E 不代表新 DB RPC 已接通 UI。

## Completion report（2026-12-25，本機）

完成範圍：batch A 的資料庫／typed client 層；正式服務與整體 Phase 1 仍為 Partial。所有變更未提交，既有 user tooling 未更動。無新依賴、未執行 npm install 或任何網路安裝。

變更檔案（16）：

```text
supabase/phase1/20261226000100_phase1_membership.sql
supabase/phase1/20261226000100_phase1_membership.rollback.sql
features/invitations/api.ts
features/invitations/errors.ts
features/invitations/api.test.ts
features/memberships/api.ts
lib/authz/types.ts
lib/authz/policy.ts
lib/authz/policy.test.ts
tests/db/bootstrap.mjs
tests/db/phase1-membership.test.mjs
docs/phases/phase-1/MEMBERSHIP_INVITATIONS.md
docs/phases/phase-1/MIGRATION_DESIGN.md
docs/phases/PROGRESS.md
docs/KNOWN_ISSUES.md
docs/decisions/HUMAN_DECISION_LOG.md
```

| 實際命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0，Node reporter：46 tests / 46 pass / 0 fail / 0 skip |
| `npm run test:db` | exit 0，59 tests / 59 pass / 0 fail / 0 skip；其中 batch A 18 tests，含 core＋media hotfix forward、rollback/reapply、未知 policy 保留、姓名歧義／零元與未知收藏拒絕 |
| `npm run test:scripts` | 受限沙箱兩次 exit 1，各 65 pass / 4 fail，子程序空 stdout；最小合成 spawnSync 重現 EPERM。相同原命令於較寬鬆本機環境 exit 0，69 pass / 0 fail / 0 skip，沒有修改或跳過測試 |
| 下方指定檔案 ESLint | exit 0，0 diagnostics；npm offline，沒有 registry 請求 |
| `git diff --check` | exit 0 |

ESLint 的實際命令：

```bash
npm_config_offline=true npx eslint features/invitations/api.ts features/invitations/errors.ts features/invitations/api.test.ts features/memberships/api.ts lib/authz/types.ts lib/authz/policy.ts lib/authz/policy.test.ts tests/db/bootstrap.mjs tests/db/phase1-membership.test.mjs
```

磁碟檢查 `/mnt/d` 可用約 75 GiB、`/tmp` 約 728 GiB；本次只有 bounded 測試輸出，未建立備份或 dump。E2E 僅本機 loopback／mock；結果另列於下方，不表示 membership RPC 已接上產品 UI。

E2E 僅執行一次，實際命令：

```bash
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e
npm run test:e2e:clean
```

前者 exit 0：138 項，134 passed、4 skipped、0 unexpected、0 flaky，三個 Chromium 專案、單一 worker，約 6.8 分鐘。4 skipped 為套件既有平台條件，沒有為本批新增 skip 或 expected failure。由於受限沙箱已確認子程序 EPERM，此唯一 E2E 在較寬鬆本機環境執行，仍沿用既有 env-excluding／外網拒絕 wrapper 與 synthetic mock；不是正式 OAuth／DB／Storage／R2 驗證。後者 exit 0，Playwright 產物與此 checkout 的隔離 E2E workspace 均已清理。最後 tracked diff 與新增 owned files 的空白檢查通過。


## R6 修正與選用雙 session 演練

對應規格 §1.1／§1.3、A04／A06：未綁定 Owner 或持有任何群組 admin 的身分，僅平台 Owner 可使用 `p_confirm_privileged_binding=true` 明確確認後綁定。SQL 保存確認旗標，create 與 accept 重新檢查目標角色、建立者目前 active Owner 資格；一般 group admin 僅可綁定本群組 plain member，其他群組仍有關係者採較窄拒絕。任命 admin 必須是 active 且已綁定帳號。lib/authz 與 typed API 同步，沒有新增 UI。

對應 §1.3：apply 時從 verified Google `auth.identities.identity_data.full_name/name` 保存最長 100 字 display name；無名稱即 null，不以 Email 預設姓名。同時保存 `首字***@domain`，只由對應 invitation 的 reviewer RPC 回傳 nickname（display snapshot）與 masked_email；申請者本人和其他人沒有識別欄位 SELECT 權限，無全站名冊。這不代表後續 Google 暱稱／頭像 UI 已完成。

PGlite 一個 backend 的排隊競爭只驗證順序結果。新增 `scripts/drill/concurrency-invite.sh`，不由 npm test 執行；**本次未執行，不宣稱 A03 真正並行已通過**。Owner 可在已存在、無公開 port 的隔離 drill PostgreSQL 容器執行：

```bash
sudo -v
bash scripts/drill/concurrency-invite.sh
```

腳本僅以 `sudo docker exec` 的 Unix socket 操作，拒絕缺少／多個 drill 容器及 published ports，不拉 image、不用任何 dotenv、dump 或外部 DB URL。建立獨立 synthetic DB，最後刪除該次 DB 與兩個暫存 log；不更動原 drill DB。每個案例啟動兩個 psql sessions，A 先鎖 invitation，觀察 PgSleep barrier 後才讓 B 進入，交易／statement timeout 限制 15 秒。預期六列 PASS：accept/accept 與 approve/approve 只能一席成功（B=INVITE_FULL）；revoke/accept、revoke/approve 的 B=INVITE_REVOKED；accept/revoke 保留已接受的一席但封鎖後續；expiry 在鎖等待後 B=INVITE_EXPIRED、零耗席。這驗證真實共享 PostgreSQL 的鎖交錯，但不窮舉所有排程或代替正式服務驗收。

R6 失敗先行證據：加入五組回歸後，原實作在 binding、snapshot、private ID、applicant name、rollback 各重現失敗；修正後另補票券／帳務快照保留與關閉、全部 public 表撤權、舊 claim RPC 拒絕、重套用仍封鎖、停權解鎖後拒絕。實際指令結果見下方 R6 驗證紀錄。

R6 的 domain parity 另同步 `lib/authz/binding.ts` 與 `invitation.ts`：binding proof 必須帶目前建立者身分與完整目標群組關係；create／accept 模擬也重新檢查角色與 Owner confirmation，缺少 trusted snapshot 即拒絕。admin 任命純函式要求明確 active bound target；既有 permission matrix 補上目標，不減少矩陣案例。測試包含 Owner／跨群 admin／停權建立者與缺省確認的拒絕。

R6 修改檔案（20，保留未提交）：

```text
supabase/phase1/20261226000100_phase1_membership.sql
supabase/phase1/20261226000100_phase1_membership.rollback.sql
supabase/phase1/maintenance_unlock.sql
lib/authz/types.ts
lib/authz/policy.ts
lib/authz/policy.test.ts
lib/authz/permission-matrix.test.ts
lib/authz/binding.ts
lib/authz/binding.test.ts
lib/authz/invitation.ts
lib/authz/invitation.test.ts
features/invitations/api.ts
features/invitations/api.test.ts
features/invitations/errors.ts
features/memberships/api.ts
tests/db/phase1-membership.test.mjs
scripts/drill/concurrency-invite.sh
docs/phases/phase-1/MEMBERSHIP_INVITATIONS.md
docs/phases/phase-1/MIGRATION_DESIGN.md
docs/phases/phase-1/REVIEW_R6_MEMBERSHIP.md
```

R6 最終驗證（本機、synthetic、無網路安裝）：

| 精確命令 | 實際結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| 下列 `npm_config_offline=true npx eslint ...` | exit 0，0 diagnostics |
| `npm test` | 最終 exit 0，46 tests／46 pass／0 fail／0 skip（Node reporter 檔案隔離計數）；中途將任命 helper 改為明確 target 時，曾有矩陣呼叫未同步的 45 pass／1 fail，已修正呼叫並完整重跑，沒有刪除／跳過案例 |
| `npm run test:db` | 最終 exit 0，63 tests／63 pass／0 fail／0 skip；batch A 22 cases |
| `npm run test:scripts` | 受限沙箱 exit 1，65 pass／4 fail，子程序 stdout 空；最小 synthetic spawnSync 重現 error=EPERM。相同原命令以較寬鬆本機權限重跑 exit 0，69 pass／0 fail／0 skip；測試未放寬 |
| `node --test --test-isolation=none tests/db/phase1-membership.test.mjs` | 修正前新增 R6 五組各失敗；最終針對性驗證 exit 0，22 pass／0 fail |
| `bash -n scripts/drill/concurrency-invite.sh` | exit 0，僅語法檢查，未執行 Docker／psql 演練 |
| `git diff --check` | exit 0 |

```bash
npm_config_offline=true npx eslint features/invitations/api.ts features/invitations/api.test.ts features/invitations/errors.ts features/memberships/api.ts lib/authz/policy.ts lib/authz/policy.test.ts lib/authz/types.ts lib/authz/permission-matrix.test.ts lib/authz/binding.ts lib/authz/binding.test.ts lib/authz/invitation.ts lib/authz/invitation.test.ts tests/db/phase1-membership.test.mjs
```

本批沒有 UI 修改，依指示不執行 E2E。未執行 concurrency-invite.sh、未存取正式服務／真實 dotenv、未套用正式 SQL、未 commit／push／merge。未完成項：Owner 的真實雙 session 演練、production schema／ACL 逐項核實、後續 Auth／媒體／Realtime／UI 整合與正式安全複審；不能把此修正當作上線核准。


## R7 處置（§1.2、§2.1、§7.2、A05／A07／A12）

`legacy_eligible` 僅首次遷移為當時存在的旅程設 true，預設 false；rollback/reapply 保留，不以後來的群組或同行關係重算。撤銷 trips 表級 INSERT/UPDATE，改用排除該欄的欄位 grants，trigger 也拒絕 client 偽造資格或旗標。所有 RPC 都不修改資格。`app_set_legacy_group_edit` 僅可關閉；若需重開，只有人類 Owner 可另行核准受控 SQL 維護，必須限定單一旅程且 `WHERE legacy_eligible`，核對 Owner 身分並留下原因／稽核；不新增重新啟用的 client RPC，也不授權普通 DB client 維護。新旅程永不具該資格。

逐表稽核範圍（含透過 app_can_edit_trip 間接使用 legacy 的全部九張表）：

| 表 | R7 權限邊界 |
|---|---|
| trips | 固定資格＋旗標＋快照只供歷史共編；private 非同行仍拒絕；刪除仍限主辦人 |
| trip_itinerary | 共用 activity 依 edit helper；ticket／未知分類不開放，避免私人票券明細外洩 |
| trip_bucket_list | 共用 attraction 依 edit helper；note／accommodation／未知分類先拒絕，沒有可靠私人作者分類 |
| trip_expenses | 共用歷史帳務讀取依 edit helper；寫入另需 legacy_eligible＋legacy_group_edit；新旅程寫入仍待固定作者模型 |
| trip_photos | 一般相簿讀取／新增依 edit helper；更新／刪除另需資格＋旗標；Storage fence 保留，本批未解除媒體分類缺口 |
| trip_memos | 必須有 edit 權且 member_id=本人；其他人（含主辦／Owner）與 NULL 作者均拒絕，不受 legacy 放寬 |
| trip_journals | 缺可靠作者，所有旅程先拒絕；不能靠 legacy 讀寫他人日記 |
| trip_member_ticket_status | member_name 不作身分授權，所有旅程先拒絕，待固定 owner/grants |
| trip_accommodations | booking_url／note 未拆分且無本人欄位，所有旅程先拒絕，待共享介紹與私人訂房分離 |

activity／attraction 的既有 trip-level note 屬共用行程／景點資料，並非個人筆記模型；個人筆記不得放入這些共用欄位。正式逐欄 schema、內容分類與私人資料搬移仍 **UNVERIFIED**；不能把 inferred item_type／category 當作已驗證的正式資料清理結果。

維護鎖另涵蓋全部 public sequences，以及 public 表欄位擁有或 default 引用的跨 schema sequences（與 hotfix 應用程式 sequence 範圍一致）。先保存 authenticated 的各項 grants／grant option，再撤銷 PUBLIC／anon／authenticated；unlock 僅重播保存的 authenticated grants。未授權的 sequence 不會因此取得權限。

新增 PGlite 回歸先失敗，證實任意開啟、私人 memo／票券與 sequence 缺口，再修正。舊 R6「legacy 票券可讀」斷言依 R7 改為明確拒絕，保留原快照排除後入者、撤權及共用帳務檢查；未跳過或刪除測試。測試另涵蓋本人 memo、主辦／同行／快照成員拒絕他人資料、共用內容保留、關閉與受控恢復、資格不被 reapply 擴張、sequence 維護期間拒絕 nextval/setval/SELECT、解鎖後 ACL 精確還原。


### R7 實際驗證紀錄（2026-12-25）

| 指令 | 實際結果 |
|---|---|
| `node --test --test-isolation=none tests/db/phase1-membership.test.mjs`（先加回歸，未修 SQL） | exit 1；21/25 通過，4 項預期失敗：新旅程任意啟用、他人 memo、舊票券寬鬆權、sequence USAGE |
| 同上（修正後核心回歸） | exit 0；25/25；之後另補 CRUD／NULL／跨 schema sequence，已由完整 DB suite 驗證 |
| `npm run typecheck` | exit 0 |
| `npx eslint tests/db/phase1-membership.test.mjs` | exit 0；無診斷；SQL／Markdown 不在 ESLint 支援範圍 |
| `npm test` | exit 0；46/46 測試檔通過 |
| `npm run test:db` | exit 0；66/66 通過 |
| `npm run test:scripts`（原沙箱） | exit 1；65/69，四項子程序 stdout/stderr 為空 |
| `node --experimental-strip-types --test --test-isolation=none scripts/dev/isolation.test.ts scripts/backup/preflight-errors.test.ts scripts/backup/recovery.test.ts`（診斷） | exit 1；20/24，同四項失敗；合成 `spawnSync` 最小案例回 error.code=EPERM、空輸出；scripts 無變更 |
| `npm run test:scripts`（獲准提升沙箱權限，原測試不變） | exit 0；69/69 通過 |
| `git diff --check` | exit 0 |

執行偏差：等待狀態判讀錯誤，`npm test` 與 `npm run test:db` 短暫重疊，兩者皆正常結束；scripts suite 及其診斷／提升權限重跑均於前者結束後執行。沒有因記憶體問題跳過、刪除或放寬測試，沒有執行 e2e／build／安裝依賴或網路請求。

尚待：真正 PostgreSQL 多 session 爭鎖、production 逐欄 schema／ACL／內容分類核對、可靠 journal/ticket/booking 作者及授權模型、私人媒體／Realtime／快取撤權整合、Owner 與歷史主辦／同行及固定 ID 帳務回填。本機 PGlite 通過不代表上述完成；Data API 關閉與 hotfix-first 邊界維持，所有變更未提交。
