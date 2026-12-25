# Hotfix 1.0 acceptance — media privacy batch (2026-12-25)

## Current release-blocker table — B5 / rc7（2026-12-25）

候選 `hotfix-1.0-rc7`／`9b5789cd2704a35e0b26ea99aac6dc071989c33f`；完整 owner 操作順序見 [HOTFIX_1_0_RUNBOOK.md](HOTFIX_1_0_RUNBOOK.md)。下列是現況；後面的歷史測試表不代表本輪重跑或正式已部署。Data API 維持 OFF；本輪只改文件、無正式操作。

| 項目 | Current truth | 解除條件／負責人 |
|---|---|---|
| R3 review | RESOLVED LOCALLY（R3-1～R3-10） | 本機實作／證據已在 rc7；仍需 owner 正式 caller gates，不是待修 code blocker |
| R4 review | RESOLVED LOCALLY（R4-1～R4-5） | RETURNING、Google verified、sequence default、photo prefix、batch zero-row 已修；正式相容另列 |
| R5 reviews | RESOLVED LOCALLY（media reference integrity＋Independent R5 session continuation） | reference triggers、session-generation cancellation、same-user 401 retry、文案修正已在 rc7；真實驗收另列 |
| 真實 schema columns | **BLOCKER / UNVERIFIED** | owner 逐欄核8張 fingerprint-DIFF表、FK/defaults、photo uploader、Storage owner欄；缺依賴 STOP，sanitized metadata 給 coordinator；參 runbook §1 |
| 真 OAuth／claim／refresh | **BLOCKER / NOT VERIFIED** | Dashboard inspection DONE；owner 選 Preview A/B，完成 Google 回站、原UUID claim、重登／refresh／API／media；不能以 mock 判服務恢復（§4–6） |
| Realtime retained publication | **BLOCKER if kept / PENDING OWNER RISK ACCEPTANCE** | app channels OFF 不消除 hostile subscriber DELETE exposure；owner 選004移除並驗 delivery，或明文簽 residual／範圍／期限（§3.5） |
| Mobile real-device | **BLOCKER / NOT VERIFIED** | 真手機完整 smoke＋繁中三主題／BottomTabs／OAuth返回／media；Chromium emulation不算（§6） |
| 正式操作 go/no-go gates | **NOT EXECUTED** | fresh encrypted DB＋Storage/R2 backup、reconcile、SQL postcheck/caller/storage fence、rc7 Production build、owner＋朋友在線／計畫全綠後才短暫enable（§0–5）；不是新增程式缺陷 |

R3/R4/R5 resolved 不表示 hotfix 可無條件上線；Data API OFF 時可部署 app／準備 SQL，**未核實欄位不可套 SQL**，未過全套 gates 不可開 API，真 OAuth／手機未驗不宣稱 service restored。B5 無 e2e／build；本輪離線 DB 結果單獨記錄如下，不重用歷史 PASS。


### B5 exact checks（docs-only，2026-12-25）

| Exact command／檢查 | Result |
|---|---|
| `npm run test:db` | **exit 0；46 passed、0 failed、0 skipped**，13.800s；本輪只執行一次，PGlite synthetic in-memory；既有 tests/db 實際執行本手冊引用的12份 SQL（preflight/postcheck、4組forward/rollback、Storage preflight/relock），不是正式schema或WAL delivery證據 |
| `ls -l`（runbook引用的12份 `supabase/hotfix/*.sql` 精確路徑、文件連結、sibling spec/SCHEMA/reconcile.sh） | exit 0；全存在，程式化reference檢查 missing=[]；runbook §0–8 共9節 |
| `git diff --check` | exit 0；tracked文件無whitespace errors |
| `git diff --no-index --check /dev/null docs/hotfix/HOTFIX_1_0_RUNBOOK.md` | exit 0；新文件無whitespace errors |
| typecheck／ESLint／unit／scripts | 本輪未執行：只改Markdown、無app／test／SQL異動；不重用rc7歷史結果冒充本輪結果 |
| e2e／build | 依B5任務明確禁止，未執行 |

只改runbook、acceptance、design三份文件，changes未commit；無credentials／dotenv讀取、無網路／正式服務存取。新SQL範例為owner操作計畫；本輪DB測試驗既有SQL檔，不代表已執行正式caller checks。


**R5-1 fixed locally**：media forward SQL 加入 `BEFORE INSERT OR UPDATE` reference integrity triggers，非 admin 新封面只允許 NULL 或 `covers/<NEW.id>/<uuid>.(jpg|jpeg|png|webp|gif)`；UPDATE 可保留原 legacy 值。照片不可新增／改指向 Storage URL／非空裸物件 path（含 `trip-photos/`），外部 HTTP(S) URL 與 R4-4 storage_path 限制保留。`tests/db/hotfix-rls.test.mjs` 的 `R5-1 reference integrity preserves legacy values, binds new covers and rejects Storage photo retargeting` 與 `tests/db/storage-media.test.mjs` 的 `R5-1 references cannot grant known cross-group Storage objects` 提供回歸證據；原跨組重現已先確認 RED。正式 owner caller-role／hostile-reference gate 仍必須通過，lockdown 不因本機測試解除。

本次只在 `hotfix/1.0-security` 本機修正及驗證。未讀取真實 `.env*`、未連線正式／cloud 服務、未部署／套正式 SQL、未 commit。PGlite、API fakes 與 Playwright mock 均使用合成資料；瀏覽器服務僅 localhost。先前 dependency batch 不變，本次未重新執行網路 audit。

**Owner release decision：Data API 目前 DISABLED。維持停用並部署 app／套 SQL → owner 直接 SQL session 以 caller roles 驗證 → owner 重新啟用 Data API → browser／API／Realtime smoke。任何恢復 unrestricted grants 的 rollback 前必須先停用 Data API。** 本機 PASS 不代表准許正式環境重新啟用。

## Google-only／session boundary acceptance（2026-12-25）

**Dashboard inspection DONE（owner inspection，沒有改設定）**：signups ENABLED；manual linking／anonymous sign-ins DISABLED；Confirm email ENABLED；Google ENABLED，Email／Phone／其他 providers DISABLED。Google client id／secret／callback 已配置，skip nonce checks 與 allow users without email 均 DISABLED。Site URL／四個既有 Redirect URLs 與部署後清理時序見 [Auth checklist 與 Preview 選項 A/B](HOTFIX_1_0_DEPLOYMENT.md#supabase-auth-設定-checklist重新啟用-api-前的必要-gate)。

**Real OAuth integration NOT VERIFIED — release blocker for “service restored”**。本機 mock／route fakes／PGlite 不能證明真 Google、URL hash session、JWT refresh 或正式 RLS。此 blocker 不阻擋 **Data API OFF** 期間部署 hotfix app／套 SQL；重新啟 API 與恢復服務仍受部署 gates 約束。Owner 尚須選 A（新的 synthetic staging project，需 cloud resource 決定）或 B（hotfix SQL 與 Data API 決策完成後，owner＋一位朋友使用 production）的 Preview acceptance plan。

本輪程式：移除 Magic Link UI／`authApi.sendMagicLink`；Google-only 文案與預先指定 email 一致。`SIGNED_OUT`／user id 改變同步清除 query、member、signed-media、Realtime、memo 待存與帳號偏好；QueryClient 按 user id 隔離，避免遲到的 mutation callback／樂觀 rollback 回填下一帳號；舊 async generation 不得回填 URL 或在換帳號途中送 API request。相同 user 的 `TOKEN_REFRESHED` 保留內容與快取。已發出請求與已簽發 URL 的效力仍按伺服器權限／TTL，不宣稱登出撤銷 URL。

| Checklist | 本機證據 |
|---|---|
| 登出／切換 A→B／token refresh／首次 Google unbound | [Playwright mock](../../tests/e2e/auth-session.spec.ts)，三種 viewport；檢查資料／圖片卸載、重新簽名、舊 bearer 不再發出、遲到媒體／mutation 回應隔離、同 user DOM／cache 保留 |
| signed URL cache 與 late response | [MediaCache unit](../../features/photos/lib/mediaCache.test.ts)，session reset 後舊 load／refresh 空結果，B 使用自己的 URL |
| token 取得途中換帳號 | [authFetch unit](../../lib/authFetch.test.ts)：拒絕發出舊 token，保留新 token 請求 |
| localStorage／memo 待存 | [session boundary unit](../../features/auth/sessionBoundary.test.ts)、[autosave unit](../../features/memo/autosave.test.ts) |
| 八個實際 API handlers 拒絕 unbound | [server route unit](../../lib/serverRoutes.test.ts)，實際 handler＋`requireMember`；匿名 401、verified Google 但無唯一 member 403，服務呼叫前拒絕；browser mock 另測模型 |
| 跨群組隔離 | [既有 browser isolation](../../tests/e2e/isolation.spec.ts)、[serverAuth unit](../../lib/serverAuth.test.ts)、[PGlite RLS](../../tests/db/hotfix-rls.test.mjs) 保留 |
| Verified Google＋預填 email 認領原 UUID 恰一次 | [既有 PGlite R3-3](../../tests/db/hotfix-rls.test.mjs)：`CLAIMED` → 同 email 第二 UID `MEMBER_BOUND` → 原 UID `ALREADY_BOUND`，原 member UUID 與 user_id 斷言；未驗證／非 Google 拒絕。仍需真實 OAuth／多連線驗證 |

既有拖曳測試現在先等 mutation 完成訊號；如果 scroll 時 optimistic card 被替換，只重試重新定位／捲動，不重試寫入操作。原 payload／persisted row ID／時間斷言全部保留。

本輪指定檢查（合成資料、無網路／cloud；先前 R6／R5／R4／R3 表格為歷史紀錄）：

| Command | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npx eslint`（全部 22 個變更／新增 TS/TSX 檔案） | PASS |
| `npm test` | PASS — 122 tests |
| `npm run test:db` | PASS — 41 tests，含既有 claim／cross-group／media tests |
| `npm run test:scripts` | PASS — 18 tests |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | PASS — 128 passed／4 skipped；新增 18 Auth cases 全通過，既有 P0-B1／P2-4 mobile expected-failure 標記不變；cleanup 完成 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | PASS — 最終程式版本的隔離 webpack production build |


## R5-1 reference integrity

Triggers 與 Storage read policies 同置於 media forward SQL；media rollback 先恢復原有 lockdown（若原先存在），再移除 policies、兩個 triggers 及 invoker functions。postcheck 列出 trigger 名稱／enabled state／function security/search_path。無 postgres role bypass。照片 Storage URL 判斷涵蓋任意 host 的 `/storage/`，因 legacy read helper 也認這些 alias，避免只擋 supabase.co 卻留下自訂 host 繞過。helper 亦認裸物件名，所以非空非 HTTP(S) 值同樣拒絕；新增 `legacy/b.jpg` 回歸先 RED（Missing expected rejection）再修正。R2 upload 的空 url／有前綴 storage_path 與 NULL url 均有正例。

建立旅程原先 INSERT 預設 Unsplash URL，已改為 NULL，並保留 UI fallback；先取得 trip id 再上傳 UUID cover／UPDATE。browser `creates a circle trip with dates and edits its name` 改精確驗 NULL，既有 cover upload ordering assertions 保留。legacy 引用未重寫；admin 維護仍受既有 RLS／R4-4 約束。

R6-1 本輪指定檢查（2026-12-25，本機合成資料；下方 media／R4／R3 表格仍是歷史紀錄）：

| Command | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| `npx eslint lib/photoUrls.ts lib/photoUrls.test.ts tests/db/hotfix-rls.test.mjs tests/db/storage-media.test.mjs` | PASS |
| `npm test` | PASS — 109 tests；R6 legacy signing tests 在原 HEAD route 有兩項預期 RED，修正後通過 |
| `npm run test:db` | PASS — 38 tests；含兩項指定 R6-1、原 R4-4／R5-1、core rerun 與 rollback guard |
| `npm run test:scripts` | PASS — 18 tests |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | PASS — reporter: 110 passed／4 skipped；既有 P0-B1／P2-4 mobile expected-failure 標記未變，cleanup 完成 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | PASS — isolated webpack production build |

未讀取真實 `.env*`、未連 cloud、未 commit；正式 owner reconcile／release gates 尚未執行。

## Owner 項目（media batch 更新；原 R3/R4 編號保留）

| 項目 | 驗收結果與本機證據 | 正式 release gate／限制 |
|---:|---|---|
| 1 回滾依賴順序 | `R3-1`：forward → Storage → rollback → forward 成功；同交易先依明確名稱移除 Storage policies，再 public policies／依賴函式／helpers；沒有 `DROP ... CASCADE`。原 ACL snapshot 包含 sequence。 | owner 先停用 Data API；核對實際依賴與備份。 |
| 2 封面 | `R3-2` SQL：INSERT 需 path trip access；UPDATE/DELETE 需 admin 或 trip access + owner UID，原／新位置都受限；legacy 非 admin 拒絕。mock browser：新 trip 回傳 id 後才上傳 `covers/<trip UUID>/<random UUID>.<ext>`。 | Storage schema／舊 policies／bucket public flag 與實際 SDK owner 欄位需核對。owner 已將兩 buckets private；新讀取用 signed URLs，待 owner transaction gate 與實際 SDK owner 欄位驗證。 |
| 3 Claim | `R3-3`：confirmed email-signup 無 Google identity 拒絕、未驗證 Google 拒絕、verified Google 成功、同 email 第二個 UID 拒絕、已綁定拒絕。email lower/trim，忽略 auth.users email／confirmed timestamp／metadata；原 admin binding RPC 保留。 | Dashboard inspection DONE：Google-only／Email provider DISABLED／signups ENABLED。Real OAuth integration NOT VERIFIED；勿誤關全域 Google 首次建帳。未測真實多連線競爭，SQL table lock 序列化。 |
| 4 Realtime DELETE | `R3-4`：postcheck 列出 publication table names／replica identity 並標示 trip_members／groups／group_members；forward 不改 publication。 | B4 已改 C：app channels OFF／可見20s refetch；13表publication移除草稿未套用。PENDING OWNER RISK ACCEPTANCE；需 catalog／hostile subscriber及refetch smoke，見 REALTIME_RISK.md。 |
| 5 Sequences | `R3-5`：舊 authenticated UPDATE／USAGE 撤銷；unbound `setval(legacy_sequence,…)` 拒絕。13 表欄位擁有或 default 參照的 sequence 取得 USAGE；不給 SELECT／UPDATE。postcheck 列出三種角色的 grants。 | dump 核對其他 object creators 的 defaults／sequence RPC；USAGE 本身仍可消耗序號。 |
| 6 Photo delete | `R3-6` PGlite：boolean-only SECURITY DEFINER RPC 先檢查 caller 可存取 photo trip，再查所有 trips 的 original／thumbnail aliases，含混合副檔名大小寫與直接 thumbnail 引用；無權 caller 拒絕。route fakes：shared 保留物件仍刪 row、false 才刪 R2、RPC error／非 boolean fail closed。 | 非原子：reference check 後仍可能新增引用；R2／DB 部分失敗需重試／受控清理。真實 R2 未測。 |
| 7 媒體 read/upload/delete | Read ACL reference injection 已以 R5-1 triggers 修正；其餘新 R2 signed GET route（15 分鐘／no-store／user RLS／key prefix），visible-page 批次 cache、一次錯誤刷新、thumbnail fallback／燈箱／影片；Storage signed covers／legacy photos，新 cover 存 path；PGlite 載入 owner-reported exact 7 originals + lockdown，驗跨組／anon／unbound 拒絕、owner writes、legacy 保護、rollback/relock。 | Owner private buckets／R2 public OFF 已生效，不重跑；替代政策套用／caller gate／解除 lockdown 只按同交易 switch-over；再 owner enable API／真實媒體 smoke。已簽 URL 最多 15 分鐘有效、下載副本不可追回。 |
| 7a Trip group（原 R3-7） | `R3-7` unit + browser：member 預設首個本人 group；create/edit 不提供 no-group；無 group 顯示說明並禁建。admin 保留 no-group。 | NULL-group 歷史旅程 admin-only，owner 確認相容性。 |
| 8 Error honesty | `R3-8` unit + browser：roster error 可見、零列 trip UPDATE 顯示權限錯誤且保留表單；trips／itinerary／expenses／members／wish_places mutations 回傳 IDs 並檢查受影響 rows。 | retained restrictive policies 仍可拒絕合法操作；需真實 PostgREST smoke。NULL-owner wishes admin-only。 |
| 9 Historical compatibility／Deployment／maintenance | `R3-9` unit + browser：404／503／network 顯示「服務維護中，請稍後再試」，與未授權／permission 分開，可 retry 恢復；保留缺 RPC PGRST202 的限定相容路徑。部署文件含 SET LOCAL caller role + 合成 JWT claims SQL gate 與停 API 優先 rollback。R6-1：RLS-visible legacy R2 key 通過安全檢查即可簽讀；符合 current key 格式者仍須通過 trip prefix 檢查。僅 image 副檔名推導 thumbnail，其餘 thumb 請求回原檔並標 `thumbFallback:true`；client 直接呈現回傳 URL，現有 retry／原圖 fallback 保留。core BEFORE trigger 取代 WITH CHECK 的 path 規則，legacy path 未變可改 day 等非媒體欄位；改 path／trip_id／is_storage 需重驗，media replacement 與 media-only rollback 均保留此保護。unit rejection cases 與兩項 `R6-1` PGlite tests 驗證。 | 停 API 時無正常 DB 功能；正式 owner SQL／enable／smoke 仍未執行。release 前依 DEPLOYMENT 的 reconcile gate 核對現有 dump／inventory 的 non-conforming 與 missing aggregates；約 543 rows／1078 objects 僅供背景核對，不代表已驗證相容或逐列一物件。 |
| 10 Login text | `R3-10`：登入文字改管理員預先指定 email 流程，無 PIN 認領承諾；unit + browser 驗證。 | Owner 已確認 Google-only；本輪移除 Magic Link UI／API，真實 OAuth 仍未驗證。 |

## Review R4 disposition

| Finding | Disposition | 回歸證據 |
|---|---|---|
| R4-1 High | Fixed locally | trips 的兩個 SELECT policies 改用列上 group_id + active member/admin 判斷。`R4-1 ...` PGlite 測試涵蓋 member/admin 建旅程 RETURNING，以及全部 13 表的 INSERT RETURNING；memo 回傳全欄、member 回傳 app 指定安全欄、ticket INSERT 與 conflict UPDATE 分支均驗證。 |
| R4-2 Medium | Fixed locally | 改用 `lower(identity_data->>'email_verified') = 'true'`；malformed／數值／object／array／null／false 及 PostgreSQL 寬鬆布林別名均不認領，同 caller 另有有效 Google identity 時正常認領。 |
| R4-3 Medium | Fixed locally | 以 pg_attrdef → pg_depend 找 default 參照的 sequence，保留 owned/identity sequence；僅授 authenticated USAGE。public 未擁有 sequence 及跨 schema default INSERT 均成功，SELECT/setval 仍拒絕，無關 sequence 不授權。preflight/postcheck 列 sequence schema/name、table/column 與 owned/default 來源；postcheck 顯示有效 ACL。rollback/reapply 驗證原 sequence ACL 還原。 |
| R4-4 Low | Fixed locally | R6-1 將 `trips/<trip_id>/` 規則由 permissive/restrictive WITH CHECK 移至 BEFORE trigger；WITH CHECK 保留 trip access。INSERT／媒體 identity 改變拒絕他組 key、相似前綴與 legacy key，允許 NULL 或 `is_storage=false` 的 HTTP(S) URL。單改 is_storage=false 不能繞過。UPDATE 保留原 legacy path 可改非媒體欄位；不重寫歷史資料。 |
| R4-5 Low | Fixed locally | 預設交通的 trip 單列更新仍要求回傳 id；整趟 itinerary batch 接受零列與多列，仍傳遞實際 DB error。`R4-5 ...` unit test 驗證上述四種結果。 |

SELECT policy 稽核涵蓋全部其他 12 表：groups/group_members 直接以 row id/group_id + caller membership/admin 判斷；trip_members 的 app_can_read_member 對 admin INSERT 不依賴新列可見性，其他分支使用 caller id／既有 group_members；trip_itinerary、trip_accommodations、trip_photos、trip_expenses、trip_bucket_list、trip_memos、trip_journals 以 row.trip_id 查既有 parent；ticket 以 row.itinerary_id 查既有 itinerary/trip；wish_places 直接比 row.found_by 與 caller member id。未發現另一個需要回查剛插入同列才能通過的 SELECT policy。全部 app INSERT/UPSERT 接 `.select()` 的表均有 RETURNING 測試，另加 photos/journals，完整涵蓋 13 表。

R4-1 至 R4-5 皆先加入同名回歸測試並觀察 RED，再修正至 GREEN。原 R3 批次測試把合法零列視為權限錯誤，與 R4-5 新規格衝突；保留拒絕／不套用時成功的斷言，將 batch stub 改為真正的 DB error；單列零列拒絕、其他原測試斷言均保留。未新增正式 DB objects，rollback 沿用既有 policy/helper 移除流程；ACL snapshot 擴充包含跨 schema default sequences，rollback 註解同步說明。

## Media batch evidence

本批新增 `supabase/hotfix/20261225000200_storage_media_policies.sql`／rollback、emergency re-lock、local/dev verified-state addendum、[單交易 owner switch-over](STORAGE_MEDIA_SWITCHOVER.md)、[4 個物件整併評估](STORAGE_TO_R2_CONSOLIDATION.md)（未執行）。新版 forward 保留 lockdown／7 originals；Owner 已回報 exact policyname／permissive／roles／cmd／qual／with_check；apply 時仍須 re-verify fingerprint。R2 creds GetObject 與 CORS 必須由 owner gate 確認。新 SQL helper 的確切 signature 納入 core／postcheck 的 reviewed function 清單；未知 RPC guard 不變。Storage UPDATE 不得把目標 bucket 的物件移到其他 bucket。URI path matching 精確解碼、拒絕 suffix／wildcard 混淆與 malformed encoding。

首次 storage 測試發現 set-returning helper 的 ANY 用法錯誤，修正為 ANY(SELECT ...) 後通過；新增 URI／rollback 覆核仍通過。首次 browser 錯誤刷新測試發現 mock 重發同 URL 無法觸發 reload，mock 每次發出不同合成 signature，app 同時以 expiresAt 作 media element version，涵蓋重新簽發可能同 URL 的情況。沒有移除或放寬既有斷言。

| Exact command | Exit／結果 |
|---|---|
| `npm run typecheck` | 0。 |
| `npx eslint <全部變更 JS/TS/MJS 檔案> --format json` | 1；1 existing error／1 existing warning，均 expense page；同設定 HEAD 對照 1 error／1 warning，無新增診斷。完整參數見下方 media lint 清單。 |
| `npm test` | 0；106／106 pass，0 fail。 |
| `npm run test:db` | 0；35／35 pass，0 fail。 |
| `npm run test:scripts` | 0；18／18 pass，0 fail。 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | 0；114 cases：106 正常通過、4 既有 expected failures、4 既有 skipped；CLI 110 passed／4 skipped（6.9m），無非預期失敗。clean exit 0，已移除 artifacts／server snapshots。 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 0；Next 16.5.3 webpack／TypeScript／16/16 static pages／traces 完成，含 /api/photos/urls。 |
| `git diff --check` | 0。 |

媒體 hook 單元測試驗 cache／batch／refresh 核心；browser mocks 驗真正 hook 的呈現／網路行為。影片 mock 驗原檔 key 路徑，不證明真實影片解碼／seek；正式 signed GET、Storage SDK、CORS 與 credentials 仍需 owner smoke。此表為前批 media 檢查紀錄：當時 DB 35 項含一個重現未修補 reference-based ACL 問題的測試。R5-1 已將它改為拒絕攻擊的回歸測試，最新結果見上方 R5 檢查；本機通過仍不取代 owner gate。

以下 R4／R3 results 為歷史紀錄，不代表本批重新執行結果。

## Exact checks（本批 R4）

| Exact command | Exit／結果 |
|---|---|
| `npm run typecheck` | 0；無 TypeScript 診斷。 |
| `npx eslint features/plan/hooks/usePlanMutations.ts features/plan/mutations.test.ts tests/db/hotfix-rls.test.mjs` | 0；變更的 JS/TS 檔案零 errors／warnings，無新增 error。SQL／Markdown 不在 ESLint 支援範圍。 |
| `npm test` | 0；96 tests／96 pass／0 fail。 |
| `npm run test:db` | 0；28 tests／28 pass／0 fail（含 R4 SQL regression tests）。 |
| `npm run test:scripts` | 0；18 tests／18 pass／0 fail。 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | 0；102 cases：94 正常通過、4 既有 expected failures、4 既有 skipped；CLI 98 passed／4 skipped（7.8m），無非預期失敗。清理 exit 0，已移除 Playwright artifacts／server snapshots。 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 0；隔離 snapshot 的 Next 16.5.3 webpack 編譯、TypeScript、15/15 static pages／build traces 完成。 |
| `git diff --check` | 0。 |

## Review R3 disposition

| Finding | Disposition | 回歸證據 |
|---:|---|---|
| R3-1 High | Fixed locally | Storage 依賴造成原 rollback 失敗已重現；新交易可回滾再套用。 |
| R3-2 High | Fixed locally | 跨組 cover 寫入／非 owner 刪除／legacy 拒絕；新 row 後才 upload。 |
| R3-3 High | Fixed locally + owner Auth gate | 原 confirmed email-signup 能 CLAIMED 已重現；改可信 Google identity。 |
| R3-4 Medium | PENDING OWNER RISK ACCEPTANCE | B4：app realtime OFF，optional 00400未套用；publication仍UNKNOWN，DELETE residual未宣稱解決。見 REALTIME_RISK.md。 |
| R3-5 Medium | Fixed locally | 原 unbound setval 成功已重現；撤銷後拒絕。 |
| R3-6 Medium | Fixed locally, concurrent-reference residual | 全域 aliases RPC + route fakes，保留共享物件仍刪 row。 |
| R3-7 Medium | Fixed locally | member create/edit group default／no-group restriction／無 group 禁建。 |
| R3-8 Medium | Fixed locally | zero-row 及 roster error unit／browser；含 plan 的 itinerary 寫入路徑。 |
| R3-9 Medium | Fixed locally + owner release gate | API-disabled ordering + maintenance/retry browser regression。 |
| R3-10 Low | Fixed locally | 預先指定 email 登入文案。 |

## Exact checks（前批 R3，保留紀錄）

| Exact command | Exit／結果 |
|---|---|
| `npm run typecheck` | 0；無 TypeScript 診斷。 |
| `npx eslint <下方完整變更檔案清單> --format json` | 1；4 existing errors／2 warnings；同設定對 HEAD 的對照為 4 errors／3 warnings，無新增 error。新檔案零診斷。 |
| `npm test` | 0；95 tests／95 pass／0 fail。 |
| `npm run test:db` | 0；23 tests／23 pass／0 fail（8 baseline + 15 hotfix，含六項 R3 SQL 回歸）。 |
| `npm run test:scripts` | 0；18 tests／18 pass／0 fail。 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | 0；102 cases：94 正常通過、4 既有 expected failures、4 既有 skipped；CLI 98 passed／4 skipped（5.5m），無非預期失敗。清理 exit 0，已移除 Playwright artifacts／server snapshots。 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 0；隔離 snapshot 的 Next 16.5.3 webpack 編譯、TypeScript、15/15 static pages／build traces 完成；原始 build script 不變。 |
| `git diff --check` | 0。 |

Scoped lint 的四個既有 errors：`app/places/page.tsx`、`app/trip/[id]/expense/page.tsx` 各一個，`app/trip/[id]/plan/page.tsx` 兩個，均為 `react-hooks/set-state-in-effect`。兩個既有 warnings 是 home／expense 的 `@next/next/no-img-element`。比較使用同一份 ESLint config、同一份 node_modules 與暫存目錄中的 HEAD 原始碼，沒有改動測試／config 來放寬規則。

## 回歸測試 RED → GREEN 證據

修正前已執行 R3 測試並確認失敗，再修正並重跑。保留原 HEAD SQL 的重現亦確認：R3-1 因 Storage policy 依賴 `app_is_active_member()` 而 rollback 失敗；R3-3 confirmed email-signup 得到不安全的 `CLAIMED`；R3-5 舊 sequence `setval` 未被拒絕。R3-2 跨組 cover 操作未被拒絕；原 photo route fakes 的 6 項測試有 4 項失敗；原 postcheck 缺 publication inventory。修正後所有上述案例通過。UI／plan 的 focused tests 也先 RED，再 GREEN；完整三尺寸 E2E 覆蓋群組、零列更新、roster error、維護重試與新封面上傳順序。沒有刪除、skip 或降低原測試斷言。

## 測試界線與剩餘風險

PGlite 是 inferred baseline 上的 auth.users／auth.identities／storage.objects 最小 stub，不代表實際 GoTrue／Storage／PostgREST。單連線 claims 測試檢查同信箱只能有一個綁定，沒有模擬同時的兩個 DB sessions。完整 ACL、columns、triggers、extensions、其他 object creators／角色繼承與供應者設定需要 owner schema dump 核對。postcheck 僅回傳物件名稱、privilege metadata 與 aggregates，不讀出應用資料／function body。

Browser mock 有 bearer session 與有限 RLS predicate，對外請求阻擋；不是正式 OAuth／JWT／DB／R2／Realtime 驗證。既有 expected failures／skips 保留，不降低斷言。iPhone／Pixel 是 Chromium emulation，非真機或 WebKit。

2026-12-25 owner 已關閉 R2 public development URL（無 custom domain）並將兩 Storage buckets private。**簽名 URLs 在權限撤銷後仍可能有效至到期（最多 15 分鐘），已下載副本不可追回**。Realtime DELETE 的 primary key／時間 metadata 仍為 PENDING OWNER RISK ACCEPTANCE；B4 app OFF 不取代publication removal，不可宣稱 unbound authenticated 完全收不到任何 metadata。R2 刪除／DB row 及引用查核不具跨系統原子性。正式 release 仍需備份復原、schema／Auth gate、SQL caller-role gate，以及啟 API 後 browser／API／Storage／R2／Realtime smoke，詳見 [部署計畫](HOTFIX_1_0_DEPLOYMENT.md) 與 [設計](HOTFIX_1_0_DESIGN.md)。

## ESLint 完整檔案參數

```sh
npx eslint \
  app/api/photos/object/route.ts \
  app/groups/page.tsx \
  app/members/page.tsx \
  app/page.tsx \
  app/places/page.tsx \
  'app/trip/[id]/expense/page.tsx' \
  'app/trip/[id]/memo/page.tsx' \
  'app/trip/[id]/page.tsx' \
  'app/trip/[id]/plan/page.tsx' \
  components/QueryError.tsx \
  features/auth/AuthBridge.tsx \
  features/auth/authorizationFailure.ts \
  features/auth/components/AuthStatus.tsx \
  features/auth/components/LoginScreen.tsx \
  features/expenses/api.ts \
  features/expenses/hooks/useExpenseMutations.ts \
  features/groups/api.ts \
  features/groups/hooks/useGroupMutations.ts \
  features/groups/hooks/useGroups.ts \
  features/home/components/HomePostcard.tsx \
  features/home/components/types.ts \
  features/home/tripGroupSelection.ts \
  features/itinerary/api.ts \
  features/itinerary/hooks/useItineraryMutations.ts \
  features/itinerary/hooks/useOpeningHours.ts \
  features/members/api.ts \
  features/members/hooks/useMemberMutations.ts \
  features/members/hooks/useMembers.ts \
  features/members/hooks/useTripMembers.ts \
  features/members/hooks/useVisibleMembers.ts \
  features/members/rosterState.ts \
  features/photos/lib/deletePhoto.test.ts \
  features/photos/lib/deletePhoto.ts \
  features/plan/api.ts \
  features/plan/hooks/usePlanMutations.ts \
  features/plan/mutations.test.ts \
  features/trips/api.ts \
  features/trips/hooks/useTrip.ts \
  features/trips/hooks/useTripMutations.ts \
  features/trips/hooks/useTrips.ts \
  features/wishlist/api.ts \
  features/wishlist/hooks/useWishMutations.ts \
  features/wishlist/hooks/useWishPlaces.ts \
  lib/mutationResult.ts \
  lib/queryError.ts \
  lib/r3-ui.test.ts \
  tests/db/hotfix-rls.test.mjs \
  tests/e2e/mock.ts \
  tests/e2e/r3-ui.spec.ts \
  --format json
```

## Media lint 完整參數

```sh
npx eslint \
  app/api/photos/urls/route.ts \
  'app/trip/[id]/expense/page.tsx' \
  'app/trip/[id]/photos/page.tsx' \
  components/Lightbox.tsx \
  features/home/components/TripCard.tsx \
  features/itinerary/components/TripHero.tsx \
  features/photos/api.ts \
  features/photos/components/StableMasonry.tsx \
  features/photos/hooks/useMediaUrls.ts \
  features/photos/lib/mediaCache.test.ts \
  features/photos/lib/mediaCache.ts \
  features/trips/api.ts \
  features/trips/hooks/useCoverUrl.ts \
  lib/env/index.test.ts \
  lib/env/index.ts \
  lib/photoUrls.test.ts \
  lib/photoUrls.ts \
  lib/storageMedia.test.ts \
  lib/storageMedia.ts \
  tests/db/baseline.test.mjs \
  tests/db/bootstrap.mjs \
  tests/db/storage-media.test.mjs \
  tests/e2e/mock.ts \
  tests/e2e/photos.spec.ts \
  --format json
```

Storage inventory／legacy cleanup（2026-12-25，本機實作）：baseline 直接重現七個 exact legacy policies + emergency lockdown，缺 storage schema 的 plain-Postgres bootstrap 仍跳過。Read-only preflight 列所有 storage tables 與 buckets，八政策 fingerprint 輸出 MATCH／DRIFT 與差異 policy names。Switch-over／cleanup 預設 DRIFT raise exception；owner override 必須明確修改檔內 boolean 並審查。

PGlite 新增 initial lockdown、all-table inventory、rename drift／WITH CHECK drift、switch-over refusal、cleanup／rollback media ACL snapshots、non-media client CRUD denied、caller gate 失敗整體回滾、lockdown present/absent cleanup 測試。Cleanup rollback 精確恢復 catalog 七個 legacy definitions；media restrictive guards 仍生效。正式 owner caller fixtures／交易 gate／SDK smoke 尚未執行；完整 emergency restore 與 optional later cleanup 見 [Storage runbook](STORAGE_MEDIA_SWITCHOVER.md)。

本批 required local checks：`npm run typecheck` PASS；`npm test` PASS（25 runner tests）；`npm run test:db` PASS（41 tests）；`npm run test:scripts` PASS（18 tests）；`npx eslint` changed files PASS（0 errors；SQL／Markdown 因 repo 無對應 ESLint config 而 ignored warnings）。未改 app code，未跑 e2e。未讀取真實 dotenv、未連網／cloud、未 commit、未套用正式環境。


## B1／B4（2026-12-25 implementation worker）

本節取代早期 R3-4 的 accepted residual 狀態。[API security matrix](API_SECURITY_MATRIX.md) 以 source 證明8 routes（7 POST＋1 DELETE）、無 server actions／middleware；56 caller cells均有獨立 route test，過期token由getUser error模擬，拒絕前不呼叫服務。search／nearby新增座標／kind防護；既有群組協作hotfix基線保留，Phase 1 uploader細分尚未實作。

[Realtime decision](REALTIME_RISK.md)：C app OFF，兩hooks直接成員gate，可見20s更新／focus重抓。Optional owner `00400` forward/rollback尚未套用；preflight／postcheck列publication與replica identity。**PENDING OWNER RISK ACCEPTANCE**：只部署C不能阻止hostile authenticated subscribers。Official server DELETE語意 UNVERIFIED-from-docs（禁止連外，offline SDK無說明）。指定spec/SCHEMA不在本checkout；唯讀參照sibling `my-trip-app/docs/`，production逐欄與publication仍待owner gate。

Owner steps：API OFF → 既有備份／schema／core SQL／媒體gates → review/deploy C → review optional00400並選擇移除13表或明確接受殘餘風險 → catalog postcheck／hostile subscriber與兩session refetch smoke → 原有release gates。所有SQL保持NOT APPLIED；rollback publication須在core rollback之前，API仍OFF。

### B1／B4 exact checks（本批，非上方歷史批次）

Base `e4f265e`／`hotfix-1.0-rc5`；未commit／push／merge。所有測試使用合成資料、PGlite／mock／loopback，沒有registry或cloud網路。隔離build以throwaway snapshot跑webpack，未讀取真實dotenv；只有非秘密 `.env.example` 作為變數名稱模板。

| 精確命令 | 本批結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx eslint app/api/places/nearby/route.ts app/api/places/search/route.ts features/expenses/hooks/useExpenses.ts features/itinerary/hooks/useItinerary.ts lib/serverRoutes.test.ts lib/realtimeConfig.ts lib/realtimeConfig.test.ts tests/db/realtime-publication.test.mjs tests/db/hotfix-rls.test.mjs` | exit 0；無輸出。以 `npm_config_offline=true` 禁止安裝／連網 |
| `npm test` | exit 0；207 pass、0 fail、0 skipped |
| `npm run test:db` | 最終exit 0；46 pass、0 fail、0 skipped。首次44/45，因擴大既有report欄位語意觸發原斷言；保留原欄位／斷言，另加新欄位及斷言後通過。新增獨立metadata schema後再跑全套46/46 |
| `npm run test:scripts` | exit 0；18 pass、0 fail、0 skipped |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | exit 0；Next16.5.3，compiled、TypeScript、16/16 static pages、8 API routes及build traces完成 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | exit 0；唯一一次，132 cases：124正常通過＋4既有expected failures＋4既有skips；CLI 128 passed／4 skipped（7.5m），0非預期失敗。clean exit 0，產物及server snapshots已移除 |
| `git diff --check` | exit 0 |

回歸RED證據：HEAD原search／nearby路由→2個座標測試fail（200≠400）；修正後通過。Realtime snapshot原共用core schema→rollback integration fail（2BP01）；改獨立私有schema後通過。沒有刪除、skip或放寬原測試；原R3-4斷言保留且加新欄位斷言。

### B1／B4 files changed（17）

- `app/api/places/nearby/route.ts`、`app/api/places/search/route.ts`：外部計費前座標／kind驗證。
- `lib/serverRoutes.test.ts`：56 caller cells＋拒絕前服務／body存取與錯誤redaction測試。
- `lib/realtimeConfig.ts`、`lib/realtimeConfig.test.ts`：單一flag、可見20s／focus更新及hook guards測試。
- `features/itinerary/hooks/useItinerary.ts`、`features/expenses/hooks/useExpenses.ts`：接上flag／member gate／refresh。
- `supabase/hotfix/preflight_readonly.sql`、`supabase/hotfix/postcheck_readonly.sql`：publication／replica identity與13表目標inventory。
- `supabase/hotfix/20261225000400_realtime_publication.sql`、`supabase/hotfix/20261225000400_realtime_publication.rollback.sql`：optional owner草稿，NOT APPLIED。
- `tests/db/realtime-publication.test.mjs`、`tests/db/hotfix-rls.test.mjs`：catalog／冪等／guard／rollback integration及新report斷言。
- `docs/hotfix/API_SECURITY_MATRIX.md`、`docs/hotfix/REALTIME_RISK.md`、`docs/hotfix/HOTFIX_1_0_ACCEPTANCE.md`、`docs/hotfix/HOTFIX_1_0_DEPLOYMENT.md`：完整矩陣、風險／規格決策與owner gates。

## Independent R5 — session continuation disposition（2026-12-25）

本節對應本輪 R5 review 摘錄；不取代前述 media R5-1／歷史檢查表。完整稽核及本輪檔案清單見 [REVIEW_R5_HOTFIX.md](REVIEW_R5_HOTFIX.md)。coordinator 原先 deployment 文件修改保留。

| Finding | Disposition | Evidence／spec |
|---|---|---|
| HIGH：A 的 await continuation 可在 B session 接續 DELETE／presign／insert | FIXED LOCALLY：generic `{userId,generation}` operation、typed cancellation、transport signal、mutation envelope、terminal upload loop／compensation guard；涵蓋九個 mutations hook、journal、autosave、cover、places cache／status、確認對話框、import loop 與舊試算表匯入。 | `features/auth/sessionMutations.test.ts`、`tests/e2e/r5-session.spec.ts`；spec §2.1(6)。 |
| INFO：authFetch 無 concurrent refresh／401 recovery | IMPLEMENTED：401 僅於較新同 user token 重送一次；refresh dedup 含 settled race；403／其他狀態不 retry，identity change 終止。 | `lib/authFetch.test.ts`；spec §2.1(6)。 |
| LOW：殘留 magic-link 失效文案 | FIXED：改「登入驗證已失效，請重新登入」，保持 Google-only 決策。 | `features/auth/errors.test.ts`；spec §1.1／§1.3。 |

本輪未讀取真實 dotenv／credentials、未接觸 production Supabase／R2／Google／Vercel、未使用 registry 網路、未改 SQL／schema、未 commit／push／merge。canonical spec 在此 worktree 缺失，唯讀參照主專案同名規格（來源詳 review 文件）；UI 保持 spec §8 的三主題／BottomTabs。

本輪最終命令與結果（本次恢復執行重新驗證，全部完成）：

| Exact command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx eslint <本輪全部 36 個 TS/TSX 變更檔；完整參數見下方>` | exit 1；28 個既有 errors、5 個既有 warnings；包含本次補 audit 的 SpreadsheetImport，未停用規則 |
| `npm test` | exit 0；234 passed、0 failed、0 skipped |
| `npm run test:db` | exit 0；46 passed、0 failed、0 skipped |
| `npm run test:scripts` | exit 0；18 passed、0 failed、0 skipped |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | exit 0；唯一一次，141 cases：133 正常通過＋4 既有 expected failures＋4 既有 skips；CLI 137 passed／4 skipped（7.0m），0 非預期失敗；新增 R5 9/9 通過。clean exit 0，產物及 server snapshots 已移除 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | exit 0；Next 16.5.3 webpack 隔離快照，compiled／TypeScript／16 static pages／8 API routes完成 |
| `git diff --check` | exit 0 |

ESLint 28 個既有 errors 已以 HEAD 原文確認；不弱化檢查。`components/SpreadsheetImport.tsx` 原有 24 errors／3 warnings（診斷內容相同）；其他四個 errors：`app/places/page.tsx` 一處、`app/trip/[id]/expense/page.tsx` 一處、`app/trip/[id]/plan/page.tsx` 兩處，均為 `react-hooks/set-state-in-effect`。真實 OAuth／refresh／正式 gates 維持未驗證，Data API 不因此重新啟用。

本輪 ESLint 完整參數（以 `npm_config_offline=true` 執行，禁止 registry 安裝／連網）：

```sh
npx eslint app/groups/page.tsx app/members/page.tsx app/page.tsx app/places/page.tsx 'app/trip/[id]/expense/page.tsx' 'app/trip/[id]/memo/page.tsx' 'app/trip/[id]/page.tsx' 'app/trip/[id]/photos/page.tsx' 'app/trip/[id]/plan/page.tsx' components/SpreadsheetImport.tsx features/auth/errors.test.ts features/auth/errors.ts features/auth/sessionBoundary.ts features/expenses/hooks/useExpenseMutations.ts features/groups/hooks/useGroupMutations.ts features/itinerary/hooks/useItineraryMutations.ts features/itinerary/hooks/useOpeningHours.ts features/journal/hooks/useSaveJournal.ts features/members/api.ts features/members/hooks/useMemberMutations.ts features/memo/autosaveState.ts features/memo/hooks/useMemoMutations.ts features/photos/api.ts features/photos/hooks/usePhotoMutations.ts features/plan/hooks/usePlanMutations.ts features/plan/mutations.test.ts features/suggestions/api.ts features/trips/api.ts features/trips/hooks/useTripMutations.ts features/wishlist/api.ts features/wishlist/hooks/useWishMutations.ts lib/authFetch.test.ts lib/authFetch.ts features/auth/sessionMutations.test.ts features/auth/useSessionMutation.ts tests/e2e/r5-session.spec.ts
```


## RC8 candidate — 2026-12-25（未提交／未標記）

本節取代先前 RC7 對 schema、journal timer、rollback 與 lint 基線的目前狀態；歷史證據保留。完整 changed files、規格對應、精確指令與 Owner／coordinator gates 見 [HOTFIX_RC8_READINESS.md](HOTFIX_RC8_READINESS.md)。**NO-GO：browser 因 sandbox BLOCKED，production／OAuth／Storage／Realtime gates 尚未完成。**

- 八表 fixture 對齊 owner metadata、五表僅 fingerprint；加入六個 exact legacy anon policies；13 表匿名 CRUD、outsider 拒絕與 member 正例保持，另加 anon restrictive false guards。
- 新 00500 exact fingerprint cleanup／guarded rollback、00600 locked duplicate precheck＋ticket pair unique index／rollback、獨立 urgent itinerary Realtime drop／rollback。00400 在 only-itinerary fixture 精確還原。
- 預設 core rollback fail-closed；舊 ACL restore 移至需 session confirmation 的獨立檔。UUID public-default minimal authenticated grant 有 snapshot restore；pre/postcheck 補 normalized email/ticket/policy/UUID catalog。
- 票券 API 改 pair select→all matching IDs update／insert，處理 index 後 23505；index 前首次並行 race 明列。admin bind 拒 unknown role／blank email、canonical lower(btrim)。沒有加入 phase-1 功能或自動改歷史資料。
- 日記 timer 在排程時捕捉 session，session change／unmount 清理、換日 flush；dirty/revision guards 保護日記與住宿。實際 handler 記憶體測試涵蓋跨帳號／A-B-A／unmount／same-user refresh。Plan 三表錯誤不再偽裝空看板；mobile photo upload bar 位置修正、對應 expected-fail 轉正常斷言。
- `npm run typecheck` exit 0；`npm test` 32 files PASS，展開 240 tests PASS；`npm run test:db` 54 PASS；`npm run test:scripts` 18 PASS。
- `npm run lint` exit 1：31 errors／6 warnings；R8 全庫 33／6，減少 2 errors、未新增診斷。舊 28／5 是指定檔案範圍，不能混當全庫基準。changed-file eslint：2 errors／1 warning，既有 Day 0 effects／dependency。
- 指定 e2e 命令唯一一次 exit 1：設定階段 loopback `listen EPERM`／spawnSync EPERM，0 cases 執行；不是測試 PASS，也沒有以 skip 代替。`npm run test:e2e:clean` exit 0。新增 browser regressions 全部 NOT VERIFIED，交 coordinator 安排可綁本機 port 的環境。
- report docs 統一 R2 `reconcile-photos.json`／Storage covers `reconcile-covers.json`；此 tree 不含 reconcile.mjs，沒有變更 tool pattern。未執行 build、正式操作、commit/tag/push/merge。


## R11 follow-up — 2026-12-25（未提交）

- 修復 R11 三項 Medium：Plan cached background error 保留住宿編輯器與草稿，inline error／retry 並暫停寫入；journal 以 session user／generation＋trip＋day 的記憶體 store 恢復離頁／換日失敗稿，成功清同一 snapshot、logout/reset 清空；journal saves 同日序列化、等待稿合併最新，舊請求不能晚於新版套用。沿用原 session-generation／abort／unmount timer guards。規格 §2.1(6)、§8、A07/A12；不新增 schema 依賴或改動正式權限。
- 先重現三項失敗再修正。新增 7 項實際 page/hook／queue/store 記憶體回歸，保留原安全斷言；另新增 4 browser cases（3 projects 共 12 cases），涵蓋 dirty→background error→retry、同帳號導航／logout、換日失敗重試及對抗式逆序 backend。
- `npm run typecheck` exit 0；`npm test` exit 0（33 files），展開 **247 PASS／0 fail/skip**；`npm run test:db` exit 0（**54 PASS／0 fail/skip**）；`npm run test:scripts` exit 0（**18 PASS／0 fail/skip**）。9 changed files ESLint exit 1：**2 個既有 errors／1 個既有 warning，零新增診斷**。`git diff --check` exit 0。
- 只對 `rc8-regressions.spec.ts`、`r5-session.spec.ts` 嘗試一次 Playwright，exit 1：設定階段 **loopback listen EPERM 127.0.0.1，0 cases 執行**；未重跑，`npm run test:e2e:clean` exit 0。維持 **NO-GO**，coordinator 需補 browser 驗證，Owner production gates 保留。記憶體草稿只支援同頁籤 client navigation，reload／關閉分頁不保留；queue 不宣稱處理跨裝置 DB 衝突。
- 完整 finding→fix→test／規格對應、11 個本輪變更檔與精確指令見 [HOTFIX_RC8_READINESS.md](HOTFIX_RC8_READINESS.md#r11-三項-medium-修正--2026-12-25)。未讀真實 .env／憑證、未連線正式服務、未用 registry、未 commit/tag/push/merge。
