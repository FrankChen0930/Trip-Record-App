# Phase 1 migration design

**2026-12-25 batch A 更新：現行增量實作為 `supabase/phase1/20261226000100_phase1_membership.sql` 與保留資料 rollback，契約、風險與驗證見 [MEMBERSHIP_INVITATIONS](MEMBERSHIP_INVITATIONS.md)。**

本批依 coordinator 核准設計疊加於 hotfix，非取代 hotfix。`trip_members` 新增平台角色／狀態，`group_members` 新增群組角色，獨立同行、九種邀請、交易審核／席次與稽核已實作；舊 admin 不升 Owner，既有旅程首次固定 legacy_eligible 與 legacy_group_edit，但只授權首次遷移的 legacy_trip_access 固定群組成員快照；新入群者只取得 §1.2 旁觀權，主辦人與同行不推測。新旅程預設 group_shared，旁觀者透過限欄 RPC，不直接讀含敏感欄位的 raw rows。資料分離不足的私人票券、日記與訂房對所有旅程先拒絕；新旅程帳務寫入、相片更新／刪除仍採較窄權限；這些缺口不代表目標規格改變。

production 逐欄 schema **仍未核實**；Data API 由 Owner 關閉，本次無正式套用。新檔不在 supabase/migrations，不會由 db reset 自動執行。rollback 先撤銷全部 public 表／欄位 ACL、應用程式 sequence ACL 及函式 EXECUTE，安裝 restrictive maintenance fences，再卸除本批 policies／triggers；保留原名資料表、欄位、audit、legacy 快照與停權狀態，媒體 lockdown 不移除。結束仍封鎖；Owner 審查後必須重套用 Phase 1 再獨立執行 maintenance_unlock.sql，否則拒絕解鎖。重套用本身也不解鎖，不重跑 legacy 回填。真正多 PostgreSQL session 最後一席競爭、真人 Auth／媒體／Realtime、6 趟歷史主辦人與同行回填、Owner 標記、固定 ID 帳務核對均待完成。

以下為先前 draft 的歷史設計，**不能當作 batch A 已實作 schema／RPC 或正式部署指令**。其中 platform_accounts、Owner 讀寫維護工作階段（不含 R6 rollback DB 封鎖）、lifecycle、mapping ledger、MCP 等不屬本批。batch A 的預設 visibility、legacy 過渡與資料保留 rollback 以新文件為準。

**歷史 DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA**

The original draft SQL artifact is `supabase/drafts/phase1/001_permission_model.sql`, with an explicit DO NOT APPLY TO PRODUCTION header. It is excluded from `supabase db reset` because it is outside `supabase/migrations`. It was designed against the inferred 20261224000000 baseline, not a catalog dump. No existing migration, policy or product code has been edited. This is a cutover design, not a deployment instruction.

## R6 增量決策（§1.1–1.3／§7.2）

- 管理身分綁定：新增 Owner 明確確認參數與持久 confirmation；create/accept 都重新檢查 Owner 與目標權限。任命 admin 必須 active bound；普通 group admin 不得綁定其他群組身分。
- 歷史相容：legacy_trip_access(trip_id, member_id, source, created_at) 僅首次填入遷移當下群組成員，不是 participant；R7 收窄為共用內容的歷史共編，後入群者不能繼承帳務／私人資料／編輯權。開關仍由主辦人／Owner 關閉，快照無 client 存取。
- 申請者識別：verified Google 名稱快照與 masked email；只給對應 reviewer。移除成員只回傳呼叫者可讀 trip IDs，通用提示固定出現、無數量。
- 回退不丟資料、不自動解除封鎖；只有重套用新語義後才能獨立 unlock，避免恢復失效授權。production 欄位與 ACL 尚未核實；所有演練只用 inferred baseline。
- 真正雙 session 輔助腳本與預期結果見 [MEMBERSHIP_INVITATIONS](MEMBERSHIP_INVITATIONS.md#r6-修正與選用雙-session-演練)；本次未執行，不宣稱並行驗收通過。

## R7 增量決策（§1.2／§2.1／§7.2）

- 既有資格只在首次遷移固定為 `trips.legacy_eligible=true`；新旅程預設 false，沒有 client 寫入 grant，任何 RPC 都不修改資格，reapply 不重算。一般 legacy RPC 僅可關閉；重新開啟限人類 Owner 另行核准、單一目標且檢查資格的受控 SQL，不新增 client 啟用入口。
- 全部九張直接／間接引用 legacy 的政策已稽核，逐表清單見 [R7 處置](MEMBERSHIP_INVITATIONS.md)。共編限一般 activity、attraction、歷史共用支出與相簿；私人 memo 僅本人，未知 memo／journal 作者、票券本人與私人訂房先拒絕。activity／attraction 的共用 note 不作個人筆記；正式資料分類仍須隔離核對，不能宣稱已完成私人資料分離。
- Rollback 保存／撤銷 public 及 public 表所依賴的跨 schema sequence ACL（USAGE／SELECT／UPDATE，含 grant option），unlock 只恢復保存的 authenticated grants，不補額外權限；PUBLIC／anon 維持撤銷。合成 fixture 涵蓋有 grant、部分 grant、grant option 與完全未授權的 sequence。
- 修改的是尚未部署的本機草稿；既有欄位／型別／約束仍依 inferred baseline，production schema／ACL 尚未核實；無遠端操作或套用授權。

## Baseline mapping and gaps (§7.1)

| Existing inferred entity | Additive design | Reconciliation gap / safeguard |
|---|---|---|
| `auth.users` / `trip_members.user_id` | `platform_accounts.suspended`; unique non-null account binding | Verify Auth identifiers and duplicates first; never infer admission from OAuth success |
| `trip_members.id`, legacy `role`, `pin` | Preserve ID; add `platform_role`, `status` | Legacy admin is not Owner. Default unbound/member. PIN remains inaccessible until separately reviewed removal |
| `groups`, `group_members` | Reuse groups; group-scoped role and Owner appointment ID | Actual FK/uniques unknown. Trusted Owner appointment service must validate issuer at appointment time; no arbitrary client mutation |
| `trips.group_id` | Organizer FK, visibility, lifecycle/manual override, endpoint timezones, version/reopen records | Nullable historical group/organizer/timezone stays unresolved; old visibility defaults private, new service explicitly chooses shared |
| No per-trip membership table | `trip_participants` unique trip/member pair; deferrable organizer-participant FK | Organizer relation inserted in same transaction; no group-wide historical backfill |
| No invitations/applications | Invitations, application statuses, receipt unique invite/account, CAS version/count | Digest only; legacy binding invitation explicitly names binding_member_id; pending independent of existing member status; email-bound max one; target trip/group rechecked |
| No maintenance/audit/MCP | Maintenance sessions, immutable-to-clients audit logs, per-trip grants | Trusted service enforces Owner issuer, human reauth, exact scope, expiry, independent writes and MCP intersection; no blanket bypass |
| `trip_expenses` payer/participants/split_details and ticket `member_name` | Unique source-row/field/display mapping ledger | Preserve source text/zero amounts; no speculative person merges; actual fixed-ID expense/ticket write migration deferred |
| `trip_itinerary`, accommodations, memos, journals | Participant read fences; separate `trip_shared_content` projection | Legacy notes may be sensitive; accommodations denied pending field split; journals have no author/version yet |
| `trip_photos`, public URLs | Uploader ID, explicit album/unclassified label; documents separate | Unknown uploads stay unclassified; migrate keys/thumbnails/covers with object inventory before controlled signing |
| `wish_places` global records | Owner/group IDs and restrictive scoped visibility | Existing unknown ownership invisible; no all-authenticated fallback |
| No private-document model | Private document ownership and explicit grants | Participant + ownership/grant required; legacy ticket data denied until mapped |

The draft intentionally cannot be replayed atop itself: its transaction fails without partial changes if objects already exist. After reconciliation, the migration runner must use a tracked version and preconditions. Backfill tasks use unique source keys and dry-run change manifests for safe reruns. Do not use `IF NOT EXISTS` to silently accept a mismatched production object.

## Ordered cutover plan (§7.2)

1. Obtain an independently authorized, verified schema/grants/policies snapshot and backup/restore evidence. Compare actual types, nullability, indexes, FK actions, functions/search paths, table owners, grants, RLS and existing policies. Capture synthetic rehearsal counts and relation baselines. This task does no remote access and no real-data loading.
2. Add compatibility columns/tables and mapping ledgers in an isolated copy. Verify the actual Owner can sign in and recover access before any denial policy activates. Preserve and deduplicate account bindings through reviewed conflict reports; never automatically upgrade all old admins or merge duplicate accounts. Remove PIN/nickname/local switch entry points in a separately authorized integration change. Sensitive-column cleanup is separate from this additive draft.
3. Reconstruct participants per trip from explicit participation, tickets and expense evidence plus human confirmation. **Never treat the whole group as historical participants.** Organizer, group-less historical trips and unknown sharing are quarantined/private. Insert organizer and participant together; deferred FK catches incomplete transactions. Sharing defaults only apply to newly created trips.
4. Map nickname-based payer, participants, split keys, transfers/repayments and tickets to fixed member IDs. For every source row retain display snapshot, candidate ID, resolution and approval evidence. Same name, renamed/departed person and unmatched rows remain ambiguous/pending. Compare per-person balances, totals, splits and transfers, preserving custom zero amounts. No real mapping list is included; the SQL ledger is the mapping-list contract, and tests use fictional identities only.
5. Scope legacy wishes, candidates and itineraries while preserving IDs, classification, source, addresses, prices and notes. Unknown global wishes remain denied. Do not guess date/timezone/currency; do not merge accommodation rows without continuous verified dates and same booking. Publish only recursively sanitized shared fields, never raw-row JSON.
6. Inventory original media, thumbnails, covers, object references and external URLs. Record missing, unknown uploader and shared-object cases without deleting objects. Verify private signed reads for every variant and document ownership; then stage public-path cutover. Summary covers must use controlled references before enabling spectator summaries; existing `cover_url` values have not been migrated by this draft.
7. Rehearse upgrade, interrupted transactions, reruns and rollback on an isolated snapshot. Compare counts, orphan relations, duplicate keys, balances, objects and permission outcomes. Only after server session/data-layer integration and all isolated checks pass should individually reviewed policy activation occur. Retain old/new ID mappings and audit evidence until reconciliation and restoration are complete. Block only unresolved affected domains.

## RLS and transactional boundaries (§2.1)

Every exposed inferred or new table has RLS enabled in the draft. Authenticated writes are denied both by grants and restrictive INSERT/UPDATE/DELETE policies. Roles, bindings and groups are never writable by arbitrary authenticated users. Each read has both a restrictive fence and a corresponding permissive policy, so unknown legacy permissive policies cannot expand it for authenticated sessions. Anonymous table privileges are revoked. Existing PUBLIC grants, service credentials, table ownership/BYPASSRLS, view security and functions must still be catalog-reviewed: these draft fences do not certify unknown production entry points.

The legacy p2b pattern is explicitly rejected: no global policy deletion, no all-authenticated role/binding/group changes, no globally exposing trips whose group is missing, no forgotten wish table. Only the draft's own newly created policies are altered. Raw member rows are denied (including PIN/email). Raw trips are participant-only because row visibility alone cannot protect fields. Same-group spectators use a typed summary RPC and separately published content/album projections. Limited trips cannot expose shared content. Personal memos, documents and grants have separate ownership checks. Unknown photos and ticket-status/accommodation rows fail closed pending migration. A later minimal-profile RPC must enforce current co-group/co-trip relation and return nickname/avatar only.

`is_platform_active()`, `is_trip_participant(uuid)`, `can_view_trip(uuid)`, `is_group_admin(uuid)` and supporting boolean/projection helpers are SECURITY DEFINER with `search_path=pg_catalog,public`, fully qualified objects, no caller-controlled SQL, explicit PUBLIC/anon EXECUTE revocation and authenticated grants only where needed. Definer ownership must be a reviewed migration role with controlled table access and without untrusted CREATE permissions on its search path. The temporary dynamic policy installer is dropped in the same migration transaction. Internal invitation reservation and trigger functions have no client EXECUTE grant.

`phase1_reserve_invite` locks the invitation, rejects existing receipts, conditionally increments count/version only while unrevoked/unexpired and below limit, then inserts a unique receipt. It is an internal transaction primitive, not an exposed accept RPC. The caller must abort on `false`, or treat an independently verified existing receipt as idempotent success without restoring removed relations. Deferred receipt constraints require group/trip relations to coexist, target group matching, approved review application, and active unique account/member qualification at commit. Newcomer identity verification, email matching, approved actor and binding proof remain required in the trusted server transaction. A designated existing-account invitation additionally requires that same active bound account. Revoke must lock the same invite row and increment version, serializing against admission.

Service code must perform these checks on current locked rows, not a cached JS snapshot. Typed lifecycle/CAS writers, version conflict UI, audit append, deletion recovery, session resolution and safe-profile/share serialization are intentionally not supplied as broad bypass RPCs. The draft cannot yet replace production CRUD: it is more restrictive until those services exist. Direct browser/CSV writes will be denied instead of silently receiving unsafe grants.

Maintenance session creation and MCP grant issuance must use a dedicated trusted service that verifies Owner. Database RLS does not honor a client-set maintenance flag or MCP scope. Maintenance reads/writes must log access and results and recheck session/target/action/expiry; normal service operations run the TS policy first. MCP always discards maintenance. No client receives service-role credentials.

## Storage and rollback

R2/Supabase Storage, thumbnails, covers, exports and Realtime need separate scoped integration tests. Database authorization cannot protect already-public R2 URLs. Issue short-lived signed URLs only after current trip/document/object checks; revoke new downloads immediately, document the expiry window and inability to retract downloaded copies. Preserve shared-object references and independently authorize physical deletions.

Before commit, `ROLLBACK` undoes the draft. After cutover, freeze affected writes, use the rehearsed verified snapshot plus retained ID mappings, and compare balances, people, itinerary history, object references and permissions. Preserve receipts/audit/mappings created since snapshot through a reviewed recovery plan. Never re-enable PIN, public media or invalid legacy grants as rollback. No automatic destructive DOWN script is provided for data-bearing tables.

## Offline evidence and remaining prerequisites

`lib/authz/sql-draft.test.ts` uses the installed `@electric-sql/pglite`, creates only in-memory Auth stubs, loads the exact inferred baseline and this draft, and closes each database. No `.env*`, credentials, production rows or network are used. It verifies draft syntax, restrictive RLS, direct role/group/reservation denial, summary/shared separation, pending status-only columns, suspension, CAS, deferred atomicity, expiry/revocation and independent rights after group exit. A single in-memory connection models stale-version races; actual overlapping PostgreSQL sessions and Auth/Storage/Realtime remain later tests.

A11/A12 are design/contract coverage only: real nickname ambiguity resolution, verified balances, snapshot restoration and production policy reconciliation are not complete. Missing production catalog, actual Owner/organizer evidence and private-media inventory are factual prerequisites; the spec already settles the product behavior and does not need new product approval.
