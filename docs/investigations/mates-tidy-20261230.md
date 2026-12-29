# 2026-12-30：preview 成功、tidy 未提交

範圍：feat/uiux-summary，前次 c44b883、原版 d449e70。僅本機 disposable p / PG17；未連 production，未操作 u/b/c 或 3000/3300。此 worktree 沒有 AGENTS.md；已讀主 checkout 的共享 AGENTS.md、此分支 STATUS.md 與前次 SUMMARY_ZERO.md。所有測試資料均為合成資料。

## 正式事實與結論

Coordinator 提供的單一目標旅程唯讀去識別化事實：2026-12-29 透過 04/05-era AI create_trip 建立（不是 06）；flights=2、lodgings=1、trip_participants=1、app_mates.items=0、history=0、tidy_receipts=0（全 DB 收據也是 0）。Organizer authenticated claims 的 read-only tx：app_can_read_trip=true、app_mates_tidy_preview=3。

因此「已提交，只是回讀失敗」不足以解釋本個案。仍需區分：確認請求未抵達 RPC／交易回滾。**未重現正式根因**；04/05 相同建立路徑、真 PG17 的未變動資料均可成功提交。這項排除與本機結果可信度高；正式失敗原因仍未知。前次 c44b883 的提交後重讀修正仍有價值，但不能再作本目標的主因解釋。

## 08 在 preview 成功後的失敗路徑

以下以同一操作者、08 實際部署定義為準；preview 成功不會保留跨 HTTP 交易鎖。

| 階段 | 可能拒絕／例外 | 分析及本機證據 |
|---|---|---|
| 到達函式前 | 斷線、未送出、session boundary 取消、JWT 過期、RPC schema cache／版本不符、RPC execute 撤銷、uuid/json 輸入轉型錯誤 | 這些不能由成功 preview 排除；不一定有 DB 交易。與函式內錯誤分開。 |
| assert_participant(trip,true) | 42501 / MATES_FORBIDDEN；鎖等待、deadlock、statement/lock timeout、serialization failure | preview 的 false 與 true 最後都呼叫同一 allowed→participant；true 僅先對 trips、目前 member、該趟 participants、目前 member 的 group_members 取 FOR SHARE。08 沒有 06 舊版的「鎖不到 participant 就拒絕」分支。Organizer 可在零 participant 時通過。停權／解除身分綁定／撤銷資格／旅程可見性或 organizer 改變可能使第二次判斷失敗；單刪 organizer 的 participant 不足以拒絕。PG17 測試 false/true、零參加者 organizer、停權與外人均符合。 |
| 輸入 | MATES_INVALID (P0001) | request null、preview SQL null 或不是 array；傳輸不正常或 caller 組裝錯誤。正常 UI 固定 UUID 及 array，沒有此重現。 |
| advisory lock、receipt | 等待／逾時／deadlock；MATES_REPLAY_MISMATCH | trip 級 advisory lock；同 trip/actor/request 的收據若 preview 不同則拒絕，相同則直接回原 result。正式全 DB receipts=0 不支持「碰到既有成功收據」為目前解釋。 |
| source FOR UPDATE | 等待／逾時／deadlock／serialization | 先鎖 flight 再 lodging，各依 id 排序。preview 不取這些鎖。PG17 在 peer 對 trip 持 FOR UPDATE 時，preview=3，confirm 因 55P03 回滾；items/history/receipts 仍全 0。這是本機鎖情境，並非正式發生證據。 |
| tidy_rows <> p_preview | 40001 / MATES_CONFLICT | 候選增加／減少、來源 summary/version 改變、其他人先分享／整理、跨旅程 preview、陣列順序改變、欄位增加／刪除／值改變均可能。來源 update 會自動分享該來源，使候選減少；即使改的是未公開欄位，也會 bump version。已自動分享的新來源不加入待整理集合，08 原本也不因此衝突；測試候選增加採 scratch DB 暫停 sync trigger 後插入來驗證待整理集合變更。 |
| source 取值、sync_source | 型別轉換、NOT NULL / CHECK / FK / UNIQUE 等 DB 例外；trigger／schema/owner/ACL drift；內部資源錯誤 | 在原定義、來源鎖及完整比對下，kind、source UUID/trip 均來自 typed source rows，通常無法從合法舊資料觸發這些錯誤。sync_source 只產生 source_summary、upsert items、insert history；**不呼叫 validate**，不重新套用要求公開 URL 的拒絕式驗證。safe_text 截短或清空，clean_url 不合規則回 null 再轉空字串，decode_query 捕捉錯誤。flight.created_by 不在 tidy 判斷內；lodging 根本沒有 created_by 欄。不能把 app_mates_share 的 created_by／stay member 條件套到 tidy。 |
| 寫入 triggers | 07 unified_capture 可能寫 revisions／解析 ai_unified.operation；異常 trigger、缺表／函式／權限、約束皆可能只在 confirm 失敗 | tidy 不 UPDATE 來源，故不會執行來源 travel_validate、travel_version、shared_booking_sync；items/history/receipt 上的 unified_capture 會執行。正常 07/08 在舊資料上通過。人工在 history BEFORE INSERT raise 23514，可重現成功 preview 後整筆交易回滾，沒有半套 items/history/receipt；此為故障注入。 |
| receipt INSERT、COMMIT | actor/trip FK、request PK、NOT NULL、trigger、磁碟/WAL/連線終止／交易取消等 | 原函式鎖及非 null actor 下不預期重複 PK／失效 FK；仍依 PostgreSQL 原子性全部回滾。回應遺失也可能發生在已提交後，此時應查核同 request 收據；正式的零收據目前不支持已提交，但無當時請求證據不能推斷使用者沒按。 |

## JSON 往返逐項核對

- `tidy_rows` 僅 kind/source_id/status/token **文字** 與 summary；source_summary 的欄位為文字（可空字串／SQL null 轉 JSON null）。不包含 source price、numeric、bigint、version 數值或 timestamptz 物件。source version 僅在伺服器 row token 內。
- 航班 local timestamp 於 SQL 取前 19 字、空格換 T，秒數保留、微秒／offset 不在公開值；住宿只取 YYYY-MM-DD。實際 column 為 timestamp without time zone；帶 offset 的 timestamp literal 依該 column 規則儲存。free_cancel_until 才是 timestamptz，沒有公開。
- 沒有 JS Number／BigInt／-0／浮點精度或指數格式的往返候選。價格 `9007199254740993`、timestamptz offset、私人 notes 均只存在 source，不進公開 preview 或 digest 回傳資料。jsonb 本身也不以數字文字格式、object key order 判斷不相等；array order 則有意義。
- JSON.parse/stringify 保留字串 Unicode code points、null 與空字串，不自動 NFC/NFD；中文字、é、e+combining acute、emoji 測試可提交。若外部程式真的做 normalization／null stripping／新增欄位／重排 array，08 會拒絕；不是瀏覽器標準 JSON 行為。
- d449e70 `tidyPreview` 直接 rpc cast；MatesPanel 把 rows 原樣存 state，僅 map/filter 作顯示／計數。TidyRow 是編譯期型別，不做 runtime whitelist，React key 不會寫進 row。presentation 函式只讀值。**未找到現有 UI mutation／null stripping 或型別掉欄位路徑。**
- 保留的前後回歸：08 人工加上 summary.extra → MATES_CONFLICT／零寫入；09 相同 display object mutation → 只送 token、用 server rows 同步成功。這是防禦性硬化證據，不是正式根因重現。

## 04/05 建立路徑與 d449e70 UI

d449e70 manifest 順序是 01→02→03→04_ai_create→05_ai_expense→06_travel_mates→07→08。新測試明確先裝 01–05，透過原 ai_create_proposal prepare/confirm 建立 9 趟兩航班一住宿／單 participant，再裝 06/07/08；不走 06 的新版 proposal。04 的 flight created_by 由 app_current_member_id default 得到 organizer；lodging 沒有 created_by。06 新增的欄位預設與 08 source_summary 的欄位投影沒有造成 confirm 專用失敗。

原版 API + 原版 MatesPanel 確認按鈕 handler 已透過本機 harness 實際注入錯誤並檢查可見文字（不是 production browser 操作）：

| 回傳錯誤 | d449e70 顯示 |
|---|---|
| MATES_CONFLICT | 資料已被更新，請重新整理並確認差異。 |
| MATES_FORBIDDEN | 你已無此旅程的參與資格，請返回旅程列表。 |
| MATES_INVALID | 請檢查日期、時區與必填欄位。 |
| MATES_REPLAY_MISMATCH | 此確認已使用，請重新預覽。 |
| MATES_PRIVATE_OR_INVALID / MATES_PUBLIC_URL_REQUIRED | 對應隱私／公開連結的專用中文文字；tidy 本身不呼叫其拒絕式 validate。 |
| 原始 SQLSTATE 23503/23505/23514/42501/55P03/57014/40P01/40001/42883、PGRST202，message 非已知 symbolic | 無法完成操作，請確認權限與連線後重試。 |

重跑原版 audit：以 git show d449e70 將 features/travel-mates/api.ts、MatesPanel.tsx 寫入兩個 /tmp 檔，再 `node --experimental-strip-types scripts/ai-connect/tidy-failure-audit.mjs <api檔> <panel檔>`。

原版保持 modal，提供原「確認整理全部摘要」與「取消」，沒有專用重新預覽或 SQLSTATE 顯示。權限／衝突 symbolic 並非一律 generic；未知 DB 例外才是 generic。未處理的 JS/network exception 直接顯示 error.message，session change 則不呈現。

## 09 與 UI 改變、相容性

只新增 `09_mates_tidy_fix.sql`、rollback、manifest 一筆，01–08 與既有 hashes 完全未改。新增 preview_v2 回 `{rows,token}`，token 是伺服器對 trip、版本標記及完整 ordered tidy_rows 計算 SHA-256。確認只送 `{token}`；同一權限／鎖／receipt 順序下重算集合與 digest，再完全使用 server rows 執行同步。候選／summary／source version 的原衝突條件保留，跨旅程 token 拒絕。同 request token mismatch 仍拒絕，相同 request/token 可回原收據。legacy array caller 保留原完整比對，不增加任何授權。

UI 顯示已知 symbolic cause；未知 DB failure 僅顯示經 whitelist 的 SQLSTATE／PGRST code，絕不回顯原始 DB message/details。確定拒絕可重新預覽，產生新 request；結果未明保留 token/session/request，查核重播。c44b883 已儲存後獨立重讀、reload-only 與防雙擊保留。

部署需先 09 再 UI。Rollback 先退新版 UI，再執行 09 rollback（08 function definition、owner、ACL、security definer、search_path 已驗回原樣）；不刪任何 receipt/item/history。09 的 v2 收據保留，但 08 的函式不接受 object 型別重播，故不可在新版確認尚開啟時先退 DB。此輪只本機 commit，未部署／push。

## 驗證與正式剩餘檢查

真本機 Auth/PostgREST：`node --experimental-strip-types scripts/ai-connect/tidy-roundtrip.mjs --layer p`（fresh p）先 01–05 HTTP prepare/confirm 建立兩趟單參加者，再 06/07/08：08 exact JSON roundtrip 提交 3/3/1；09 透過實際 createMatesApi 只送 token、人工 display mutation、同 request 重播，亦為 3/3/1。未啟動 App port。HTTP 驗證會在 p 主 DB 安裝 cluster-wide AI roles；scratch suite 要使用另一個 fresh p 生命週期，不能直接在同一安裝後再跑。

驗證期間一次在 HTTP 安裝後直接重跑 scratch suites，fixture 因 cluster role ai_connect_proposal_reader already exists（42710）失敗；未改產品 SQL 或降低斷言，重建 disposable p 隔離後重跑。

PG17：mates-tidy-fix 9/9、summary-zero 7/7、shared-bookings 13/13，無略過。另 typecheck、受影響 ESLint、runner 7/7、diff/hash checks 通過。npm test 115/115 files；顯式 --test-isolation=none 全部 935/935 cases，無略過。

剩餘僅由 coordinator 在既有唯讀授權範圍核對：當時 confirm 是否送出／抵達 RPC、HTTP status + symbolic message/SQLSTATE/PGRST code、request/actor 對應（只回 aggregate/布林/code）、實際 App build／01–08 seal 與函式 owner/ACL/trigger/timeout 是否相符，以及當時鎖等待／取消紀錄。若無保留的歷史紀錄，不能靠目前 preview=3 回推當時原因。**不呼叫 production app_mates_tidy，不以修改 source 或強制分享試探。**
