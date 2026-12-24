# Phase 2 純邏輯基礎

**DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA**

依據：[產品規格 v1.0](../../spec/Trip_Record_Phase_1_2_Spec.md) §3、§4、§5、§6、§10。這批是本機可執行的單元及契約基礎，沒有 UI、資料庫 adapter、migration、外部查證或正式環境驗收。全新型別不代表 inferred baseline 已經具備對應欄位。未變更既有產品程式，也未連接任何服務。

## 檔案與介面

每個模組各附同名 `.test.ts`，使用 Node `node:test`、合成固定 ID、範例名稱及網址。

| 模組 | 主要介面 | 規格／驗收 |
|---|---|---|
| `lib/domain/money.ts` | `Money`, `fromDecimal`, `add`, `subtract`, `sumByCurrency`, `convert`, `allocate`, `splitEqual` | §4.2、B09 |
| `lib/domain/budget.ts` | `CategoryBudget`, `Estimate`, `PaymentEvent`, `Order`, `LedgerExpense`, `varianceReport`, `paymentToLedger` | §4.2、B08–B09 |
| `lib/domain/time.ts` | `LocalDateTime`, `toEpoch`, `durationMinutes`, `tripDay`, `nights`, `sortTimeline` | §4.3、B06、B10–B11 |
| `lib/domain/itinerary.ts` | `TimelineItem`, `createTimelineItem`, `detectConflicts`, `tripDateChange`, `includedInCost` | §4.3、B08 |
| `lib/domain/voting.ts` | `setVote`, `summarizeVotes`, `rankCandidates` | §3.3、B03 |
| `lib/domain/candidates.ts` | `Candidate`, `ScheduleLink`, 清單關聯、安排與退回 | §3.2、B02 |
| `lib/domain/place.ts` | `Place`, `PlaceContext`, `PlaceSnapshot`, `createManualPlace`, `snapshotPlace` | §3.1、B01 |
| `lib/domain/visits.ts` | `PlannedVisit`, `ActualVisit`, `PrivateVisitReview`, 每日確認、代登與本人更正 | §3.4、B04–B05 |
| `lib/domain/sources.ts` | `SourceRecord`, `FieldAttribution`, `sourceBadges`, `recordVerification`, `visibleSources` | §6.2、C01 |
| `lib/domain/trip.ts` | 多目的地／結算幣別／旅程偏好型別、授權偏好優先序 | §4.1、B07 |
| `lib/domain/travel.ts` | 共用航段／住宿／交通、私人訂單／文件、準備狀態、離線清單型別 | §5、B10–B14 邏輯部分 |
| `lib/domain/import-contract.ts` | 驗證、預覽綁定、匯入／補空／防重／撤銷規劃器 | §6、C02–C04、C06、C09 契約 |

詳細 JSON 欄位與回應語意見 [IMPORT_CONTRACT_v1.md](IMPORT_CONTRACT_v1.md)。

## 確切行為

金額外部儲存為 `{amountMinor: string, currency}`，不含 bigint；計算暫時使用 `BigInt()`，沒有 BigInt literal、enum、namespace 或其他需轉譯的語法。KRW／JPY 指數 0；TWD／USD／EUR 指數 2。十進位輸入必須是字串，超出幣別小數精度直接拒絕，整數數值輸入必須是 safe integer。同幣才能加減；分幣合計保留每筆重複金額，絕不隱含換算。

手動匯率意義是「一單位 from 主要幣值可換幾單位 to 主要幣值」，使用正數十進位字串。快照保留方向、日期、來源及取整。支援 half-away-from-zero、toward-zero、floor、ceil；先作有理數運算，最後才對目的幣最小單位取整。分攤接受非負十進位權重，建議以字串傳入；零份額保留，至少一人正權重。最大餘數分配，餘數相同按 member ID UTF-16 字典順序，與輸入陣列順序及執行地區無關。退款先按絕對值分攤再還原負號；合計保證等於原額。

預估單價 × 數量，person／night 再乘參與人數；night 在此明確表示每人每晚。每房每晚請用 group，quantity = 房間數 × 晚數。未知單價或數量傳 null，報告的已知小計附 `hasUnknown`，不能顯示成完整零額。未選備案排除。每人預估從項目總額依同一最大餘數規則分攤；實支用 `memberAmounts`，缺分攤者標未知，不能把整筆支出算給每個人。輸入的預算 scope 必須明確為 trip 或 person，person 記錄帶 memberId。

付款事件與帳務分軌：pending 現場款不算已付；已付即使拒絕入帳仍算 paid。`paymentToLedger` 用付款事件 ID 建立唯一邏輯引用，預設均分參與者；需要自訂分攤可在 APP 確認時提供已驗證的 memberAmounts。接受重試回傳同一筆，拒絕／稍後不寫。`bookedToLedger` 由確認帳務重新推導，不信任事件旗標。已確認 expense 才算實支，transfer／repayment 排除；ID 與 paymentEventId 防重。同筆訂單付款不再與實支加總。已知實支取代 `actualExpenseId` 對應預估，其他預估仍保留。自訂分類依 customLabel 分開。報告為每類、每幣已知小計、預算減實支、預估減實支及投影；訂單摘要另提供 paid／actual（未入帳明確 0）／pending／paidUnbooked。

當地日期用嚴格 Gregorian `YYYY-MM-DD`；時間用 `HH:mm[:ss]`，時區使用 Intl 支援的 IANA 名稱，拒絕固定 offset 字串。台北 08:00 → 首爾 11:30 為 150 分鐘。DST 不存在／重複時間拒絕，交由使用者明確消歧，不猜前後偏移。Day 1 = 起始日期，前一天 = Day 0，再前一天 = Day -1。日期差用當地日期的 UTC 日序，與裝置時區或 localStorage 無關。排序先列有時間的項目並依實際 instant 排，再列未定時項目依日期及 ID 排；不為日期項目假造時間。入住含當天、退房不含。

預設全員參與，明確的空陣列保留為無參與者。衝突僅限同方案、已啟用項目、共同成員及半開區間 `[start,end)` 重疊；相接不衝突。固定／已訂項目只回傳警告，任何函式都不自動搬移。改旅程日期只列出範圍外項目。無地點的集合、休息等不生成假地點。

投票維持每人每候選一份目前意見，修改與撤回重新計算。eligible 只含 bound 且 canVote 的同行者，0 分也計入回覆，未回覆單列；同分同 rank（competition ranking）。名冊固定 ID 與 `canVote` 由呼叫端提供，不匯入 Phase 1 authz。

Place 僅含可共用客觀資料；個人標籤、推薦者、清單、投票、造訪、心得與私有來源保留在另有權限的 context。私人地址及不明分店必須先留原 scope，不得直接升成公共 Place。snapshot 深拷貝完成時的名稱／地址／費用；之後更動新資料不改歷史。型別分離本身不等於跨群組授權，Phase 1／資料 adapter 仍須做投影。

足跡必須人確認，不以時間經過或 GPS 推定。daily confirm 只對原定參與者建紀錄，取消／調整未到者留 not_visited，稍後完全不寫；已確認紀錄重跑不覆寫，pending 可確認。代登保留 registrar；本人更正只許本人，之後批次確認不能覆蓋。臨時到訪與舊日補登用穩定 visit ID；不同 visit ID 允許同地重訪。評分與心得另存 PrivateVisitReview，不放共用 Place 或批次確認輸入。

來源保留多筆 claims 和 adopted source/value。最後成功查證日用於週期，剛好達門檻即 stale；無成功日期顯示 unverified。stale 可以與 official／consistent／ai_estimate 並存。unconfirmed 失敗保持原成功日期；不把取得日當公告日。`visibleSources` 只投影已授權的 visibility＋scope ID，`visibleAttribution` 同時移除不可見 claim 及 adopted value，呼叫者必須由伺服器產生帶類型的 scope 清單。實際造訪日的當地公休、特殊假日、訂位限制需要外部查證結果，不在這批離線函式中推測。

## 建議預設與本機技術決策

| 依據 | 採用值 | 實作／後續 |
|---|---|---|
| §3.1 建議主觀標籤留收藏／旅程 | tags 在 PlaceContext；匯入候選／收藏的 tags 為 scoped | 不補入共享客觀欄位 |
| §3.3 建議五級分數 | +3、+2、0、−1、−3 | 未投不產生 0 分票 |
| §3.4 建議同行者可協助當天原定參與者登記 | confirmDay 收 canRegister、registrarMemberId；保留本人更正 | APP 提供人類確認及當前資格 |
| §4.2 建議首版手動匯率與付款快照 | 手動正十進位 rate；方向／日期／來源／rounding 必填 | 沒快照一律分幣 |
| §4.3 建議依實際日期一致顯示 | 起始日 Day 1，前一天 Day 0，之前負數 | 不讀舊偏好 |
| §5.2 預設均分住宿成員 | splitEqual；進階房型先分房價再按成員分攤 | UI／訂房 adapter 後接 |
| §6.2 建議查證週期 | name/address 180d；hours/menu/price/tickets/reservation/status 30d；general_transport 14d | 個人心得不過期；指定班次出發前另查 |
| §6.4 建議記憶體測試 | 陣列傳入 prior、places、UndoRow | 無 DB 寫入 |
| §6.4 建議執行者＋目標＋請求 ID＋內容摘要 | canonical JSON＋SHA-256 | 服務端唯一約束／交易 Phase 3 接 |
| §6.5 建議主辦人確認整份方案替換 | 保留為後續方案服務規則，不在本批實作整份切換 | 不把一般 canWrite 視為可切整份方案 |
| §6.5 建議回收桶保留 30 天 | 後續 adapter／回收桶服務採 30 天 | 本批撤銷規劃不刪實體物件 |
| §6.4 本機限制（規格未定數值） | 500 列、UTF-8 1 MiB、單字串 10,000 字元、深度 12、物件 100 欄 | 拒絕超限；無新增依賴 |
| §4.2 本機分攤決策 | 最大餘數，ID UTF-16 字典穩定排序；FX 示例採半遠離零 | 呼叫端明確傳 rounding |
| §4.3 本機 DST 決策 | gap／fold 拒絕；未定時項目獨立尾段 | 避免無聲猜測時刻 |

規格已定案的產品選擇沒有重新詢問。這批無需使用者新增決策。

## 與既有資料的映射邊界

**DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA**

| 既有 inferred 欄位 | 新邏輯所需 | 對接前處理 |
|---|---|---|
| trip_expenses.amount（numeric、無幣別） | amountMinor＋currency | 逐筆確認歷史幣別，不能按新旅程幣別重解讀 |
| payer／participants／member_name（文字） | 固定 member ID | 人工映射歧義，不以同名直接合併 |
| trip_itinerary.day／start_time／end_time（無時區） | date＋端點 local time＋IANA timezone＋planId | 不從舊 Day 偏好猜日期；缺時間維持空白 |
| wish_places 全站／trip_bucket_list | 公共 Place＋scoped context／candidate links | 先核對歸屬與可見性；私有資料不得跨圈共用 |
| 每日 trip_accommodations | 一筆多晚 stay＋獨立訂單／付款 | 僅在訂單與連續日期可確認時合併 |
| 無付款事件唯一引用 | paymentEventId | Phase 3 交易與唯一約束；純函式防重不能解決並行 DB 寫入 |

## 驗收範圍與交接

| 案例 | 本批結果層級 | 尚未涵蓋 |
|---|---|---|
| B01 | PARTIAL：型別／快照／context 分離 | 真實跨群組讀寫隔離 |
| B02、B03 | PASS：單元邏輯 | UI、資料持久化／多人並行 |
| B04、B05 | PASS：足跡邏輯部分 | 手機流程、照片／私人心得權限 |
| B06 | PARTIAL：日期／時區／未定時 | 地圖、語言、目的地 UI |
| B07 | PASS：當次 > 旅程 > 已授權個人預設，原設定不變 | 私人預設讀取與 UI 授權 |
| B08、B09 | PASS：指定邏輯／契約 | 實際帳務與行程整合 |
| B10–B12 | PASS：耗時／晚數／交通摘要；其餘 PARTIAL | 文件隔離、換宿／轉機提示、UI |
| B13–B14 | PARTIAL：狀態／文件／離線型別與預設 | 票夾與下載、實機斷網 |
| C01 | PASS：時效與來源邏輯；外部查證 NOT VERIFIED | 實際公休／預約／停業查證 |
| C02–C04、C06、C09 | PASS：純契約（見匯入文件） | DB 交易、OAuth、受控寫入 |
| C05、C07–C08 | PARTIAL／後續：方案 ID 分離、授權參數與撤銷保護介面 | 整份快照切換、個人化讀取、回收桶與歷史復原 |

Phase 3 須接共用 JSON／CSV／Excel adapter、欄位對應、經核對的 schema、transaction／unique constraint、版本及 expected-old 比對、preview receipt 與 apply 分開、防重結果持久化、逐相依群提交／回復及批次撤銷。Phase 4 只透過同一服務接 OAuth／MCP，重查當前 scope，不接受任意 SQL／表名／角色，不繼承維護模式。UI 與 Phase 1 授權接入仍是獨立工作。Phase 5–6 留跨幣結清、導航、離線實體檔案保護、實機及多人驗收。

## 驗證方式

Node v24.19.0。專案 tsconfig 沒有 allowImportingTsExtensions，因此新模組 runtime `.ts` 匯入局部加上附原因的 `@ts-expect-error TS5097`；type-only 匯入不需 suppression。沒有修改設定。測試本身被 tsconfig.check.json 排除，另用 Node 直接 type stripping 驗證。

要求的命令：

```sh
node --experimental-strip-types --test "lib/**/*.test.ts"
npm_config_offline=true npx tsc --noEmit -p tsconfig.check.json
npm_config_offline=true npx eslint lib/domain/*.ts
```

本環境預設隔離 runner 只顯示檔案層級摘要；另跑下面命令取得所有具名斷言的實際證據，不能只用檔案數稱為案例數：

```sh
node --experimental-strip-types --test --test-isolation=none "lib/**/*.test.ts"
```

精確筆數與 exit code 在同目錄 [VERIFICATION.md](VERIFICATION.md) 記錄。既有 MODULE_TYPELESS_PACKAGE_JSON warning 保留，未修改 package.json。
