# JSON／AI Import Contract 1.0

**DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA**

規格來源：[§6.1–6.5、§10 C](../../spec/Trip_Record_Phase_1_2_Spec.md)。實作：[import-contract.ts](../../../lib/domain/import-contract.ts)；示例：[valid-korea.json](../../../lib/domain/fixtures/import/valid-korea.json)、[invalid-sensitive.json](../../../lib/domain/fixtures/import/invalid-sensitive.json)。這些合成範例不是實際店家或訂單。JSON 本體必須嚴格符合欄位清單，不放 comment／角色等額外欄位；可選 synthetic boolean 明示合成資料。機器結構 Schema 與完整使用指南見 [AI 匯入索引](../../ai-import/README.md)。

## 請求與欄位映射

```ts
interface ImportRequest {
  schema_version: '1.0';
  synthetic?: boolean;
  request_id: string;
  mode: 'direct' | 'preview' | 'mixed';
  target: { type: 'trip' | 'group' | 'personal'; id: string };
  items: {
    client_ref: string;
    kind: ImportKind;
    payload: Record<string, JsonValue>;
    sources: ImportSource[];
    depends_on: string[];
    intent?: 'discuss' | 'want' | 'must' | 'backup' | 'rejected';
  }[];
}
```

根物件、target、item、source、payload 及巢狀結構皆有明列欄位，未知欄位拒絕，不靜默丟棄。request_id 非空、上限 128 字元；client_ref 批內唯一。target 必須有固定 ID；`resolveTarget` 面對零個或多個解析結果一律拒絕，不靠同名選一趟。actorMemberId／canWrite／allowedTargets 等由受驗證呼叫端另傳，JSON 無法提供角色或操作人。

規格 §6.4 的 `place` 範例在此正規化為 `payload`，金額 `amount` 正規化為明確的 `amount_minor` 字串；不自動猜原始數值的幣值單位。CSV／Excel adapter 必須做一次有記錄的欄位映射後再走相同驗證。

| 欄位／群組 | wire format | domain format／語意 |
|---|---|---|
| version / request / mode | schema_version, request_id, mode | 固定 1.0、批次防重、執行模式 |
| target | type + id | 受授權的明確目標，不含任意表名 |
| item identity | client_ref, kind | 批內關聯引用，不當資料庫主鍵 |
| intent | discuss/want/must/backup/rejected | Candidate.intent；scheduled 由目前方案推導，不能匯入偽裝 |
| name_zh / name_local / name_en | string | Place.nameZh / nameLocal / nameEn |
| map_ids | google/naver/kakao/osm → ID string | Place.maps 各平台識別碼；比較不能跨平台 |
| official_branch_id | string | 已核實官方分店 ID；服務端需驗證來源，不能僅信任檔案聲稱 |
| lat / lng | finite number | −90…90 / −180…180 |
| timezone | Intl 支援 IANA 名稱 | timeZone；固定 offset 字串拒絕 |
| start / end / departure / arrival / check_in / check_out | `{date,time?,timezone}` | LocalDateTime；time 未知仍保持未定，航段需具體時間 |
| date / start_date / end_date | YYYY-MM-DD | 嚴格當地日曆日期，不接受不存在的日期 |
| estimated_cost / amount / budget | `{amount_minor,currency,unit?}` | Money.amountMinor；KRW/JPY 0 位，TWD/USD/EUR 2 位；unit person/item/night/person_night/group |
| participants | string[] | 固定 member ID；服務端驗證這些 ID 是授權目標同行者 |
| place_ref / item_ref | client_ref | 必須列於 depends_on，指向同一批內項目；既有 place 請走確定識別碼匹配 |
| list_ids / tags | string[] | 收藏／候選 scoped context，不補進公共 Place |
| source dates | obtained_on / last_verified_on / checked_on | SourceRecord.obtainedOn / lastVerifiedOn；checked_on 為本次檢查日，不自動刷新成功日期 |
| sources[].field | string | 欄位歸因；保留多個來源與採用值 |

第一版 payload 欄位如下（每列未列者拒絕）。這是非敏感匯入白名單，完整的私人訂單／文件型別不等於可由 AI 匯入。

| kind | payload 欄位 |
|---|---|
| place | name_zh, name_local, name_en, branch, category, address, country, city, district, description, url, lat, lng, timezone, map_ids, official_branch_id, estimated_cost, hours, reservation_required, website |
| candidate / favorite | place 的欄位 + place_ref, list_ids, tags |
| trip | name, country, city, start_date, end_date, timezone, currency, destinations |
| preferences | pace, interests, avoid, budget, free_time_minutes |
| itinerary | name, plan_id, place_ref, date, start, end, participants, category, transport, constraint, must_schedule, backup, backup_selected |
| flight | name, airline, flight_number, departure_airport, arrival_airport, departure, arrival, participants, url |
| lodging | name, place_ref, address, check_in, check_out, participants, rooms, estimated_cost, url |
| transport | name, mode, operator, route, departure_station, arrival_station, departure, arrival, participants, estimated_cost, url |
| reservation | name, place_ref, date, start, participants, url, status |
| estimate | name, category, estimated_cost, quantity, participants, item_ref |
| guide | title, text, url, place_ref |
| note | title, text, place_ref |
| checklist | title, text, done |
| plan_draft | name, description |
| budget | category, custom_label, scope, member_id, amount |
| settings | timezone, currency, start_date, end_date |

place category 使用 `attraction, restaurant, cafe, shopping, lodging, entertainment, nightlife, transport, amenity, emergency_medical, other`。`cafe` 含咖啡甜點；主觀標籤放關聯。未知維持缺欄位，不填猜測。Place／candidate／favorite 至少名稱、url 或 place_ref；單純備選不要求日期、時間、交通。itinerary 至少 date。flight 要兩端 date/time/timezone。草稿可缺其他細節，Phase 3 正式領域寫入前應使用對應 entity 的完整性檢查，不能把一筆不完整草稿直接視為可訂班機／飯店。

destinations 各列白名單為 country, city, timezone, currency, start_date, end_date。陣列 participants／list_ids／tags／interests／avoid 為字串陣列；rooms／quantity／free_time_minutes 為非負 safe integer；done／must_schedule／backup／backup_selected／reservation_required 為 boolean。其餘一般欄位字串。預估單價的 unknown 用缺欄位，domain 接口轉 null；zero 仍是已知零元。預算 scope／category 等業務完整性由 adapter 與領域模型共同檢查，不做模糊別名轉換。

sources 每筆必要 `platform, obtained_on, visibility, field`，可選 `url,title,provider,last_verified_on,checked_on,status,description,cited_source_refs`。platform 為 manual, friend, map, instagram, threads, facebook, youtube, tiktok, blog, official, ai, file, historical_visit；visibility 為 public/personal/group/trip；status 為 estimate/verified/unconfirmed。所有 url／website 必須 HTTPS，拒絕內含帳密的 URL。AI 整理的 provider 記整理者，cited_source_refs 保留實際來源，不把取得日當公告日。來源 visibility 不是授權證據，呼叫服務須另外驗證目前 scope，private sources 不進共享投影。

上限採 500 列、UTF-8 1 MiB、單字串 10,000 字元、巢狀深度 12、每物件 100 欄。限制是合成契約的本機決策，非儲存配額。NaN／Infinity／undefined／function／cycle 不屬於可接受 JSON。日期範圍與有時間的端點順序檢查不靠裝置時區；DST gap／fold 拒絕，不能自行消歧。

## 有效與無效範例

有效的最小備選不必有地圖、日期、時間或交通：

```json
{
  "schema_version": "1.0",
  "request_id": "demo-minimal-01",
  "mode": "direct",
  "target": {"type": "trip", "id": "demo-trip-01"},
  "items": [{
    "client_ref": "cafe-01",
    "kind": "candidate",
    "payload": {
      "name_zh": "範例咖啡廳",
      "name_local": "예시 카페",
      "country": "KR",
      "estimated_cost": {"amount_minor": "6000", "currency": "KRW", "unit": "person"}
    },
    "sources": [],
    "depends_on": [],
    "intent": "want"
  }]
}
```

無效的 payload 範例（完整無效 fixture 包含額外根 actor_id，整份應拒絕）：

```json
{
  "name_zh": "範例咖啡廳",
  "booking_code": "DEMO-REFUSED",
  "lat": 91,
  "timezone": "Invalid/Zone",
  "url": "http://example.org/demo"
}
```

`validateImport` 回傳 `{ok:false, issues:[{path,reason}]}`，不回顯秘密值；`parseImport` 另檢查 JSON 解析與原始位元組。未知根欄位／結構錯誤拒絕整批。只有「結構其餘均有效，但某 payload 包含已列敏感欄位」時，`planImport` 可把該列回報 rejected，其他獨立列依模式繼續；不會寫入敏感值。未知欄位不等於可允許的新業務欄位。

## 授權、預覽與相依性

`ImportPermission` 是純輸入，不做登入或查表。呼叫端必須從目前受驗證工作階段產生 actorMemberId、canWrite、allowedTargets、canFillSharedPlaces、allowPersonalPreferences；requireBatchConfirmation／atomicBatch 對應平台確認及整批交易設定。傳入維護模式沒有任何額外入口。敏感欄位無論角色或 confirmed 皆拒絕。

| 操作 | 規劃器行為 |
|---|---|
| candidate/favorite/place/guide/note/checklist/plan_draft 安全新增 | direct 或 mixed 可產生 add operation |
| 確定相同地點的客觀空欄位 | canFillSharedPlaces 且來源均 public 才產生 fill／link；否則 pending_review |
| 旅程、行程、航段、住宿、交通、預約、預估費用、分類預算、settings | 沒有正確 preview confirmation 一律 pending_review |
| 個人偏好 | 需 allowPersonalPreferences + personal target；旅程 scope 不包含它 |
| 非 trip 目標要求 trip-only entity | rejected |
| 實際入帳、足跡、票碼、私人文件、評分／投票、角色／成員／權限 | 非此契約的可用工具，敏感輸入拒絕 |

preview mode 在確認前不產生可執行 operations，另用 previewOperations 回傳可展示的逐欄提案（與 expectedPlaces 快照比較），pending_review 明示 preview_confirmation_required。`makePreview` 綁定 actor、target、完整內容 digest、目前版本及 expectedPlaces 客觀欄位舊值快照，confirmed 初值 false。人類 APP 確認後由受控服務傳入 confirmed；不能把 JSON 的任何欄位當成確認。若 target／actor／內容／版本變了，回報 preview invalidated，要求重算；place 欄位快照與 apply 當前索引逐值比較；其他領域的 version 應涵蓋所有相依舊值。這裡不發送確認對話，也不產生可任意重用的授權。

同一 connected dependency component 一起成功或一起阻擋，包含反向依賴；不留下已建立 place 卻失敗的孤兒關聯。depends_on 未知、self-reference、cycle 或 place_ref／item_ref 未列於 depends_on 都拒絕。mixed 的獨立安全列可繼續。atomicBatch=true 時，只要一列阻擋，整批都不產生 operations。Phase 3 必須用交易實現此原子邊界，純陣列規劃本身沒有 DB 原子性。

## 補空與防重

`planMerge` 只接受服務端已可信的 MatchPlace 索引。精確相同 map platform ID 或已核實官方 branch ID 才自動匹配；同值但不同平台不能匹配。多個確定匹配回報 ambiguous_identity。同名或近似包含地址僅回報 possible_duplicate_only，保留兩家店，不自動合併。

FieldCell 有 value、state（value/missing/cleared/not_applicable）及 locked。只有不存在的 cell，或未鎖且沒有 cleared／not_applicable 標記的 null／空字串可補。0、false、N/A、明確清空與人工鎖定保持不動；既有不同值列出 existing_value，整列 pending_review，不能順便補部分欄位。review／rating／vote／private_note 等不屬於補空。相同 Place 仍可建立新的 scoped list／trip 關聯，link operation 與公共欄位更新必須在同一交易分開儲存。

`canonical` 對 object keys 排序、保留 array 順序，SHA-256 對完整 normalized request 摘要。防重 key = hash(actor,target,request_id,contentDigest)。同 actor＋target＋request_id 找到 prior 時：內容相同回既有結果、operations=[]；不同內容 throw Idempotency content conflict。重送前先重新驗證當前 canWrite／target，以及涉及的個人／共享填值 scope，撤權不能取得舊回應。key 不取代 DB unique(actor,target,request_id)；並行寫入由 Phase 3 處理。

`receipt` 是記憶體模擬的回放記錄候選值。**預覽／待確認結果不能當作已提交的 prior receipt 儲存**，否則會阻擋後續 apply。Phase 3 應分 preview receipt、committed batch、failed components；只在對應原子群提交後持久化 committed receipt。部分成功以新 request_id 重送只含失敗相依群，保留原 client_ref／batch lineage；這批尚未實作持久化的失敗列重試服務。模擬回應遺失是把第一個結果保留在 prior，再重送而不產生第二組 operations。

## 回應語意

ImportResponse 有 schema_version、batch_id、source、status、at、phase、items、totals、input_count、planned_write_count、applied_count。時間一律由 options.now 注入。`PlannedImport.previewOperations` 是供預覽的原始提案，不能直接寫入；只有 operations 經授權、確認及相依群檢查。這是**規劃結果**，status=planned／replayed，applied_count 固定 0；operations 不是實際寫入成功通知。phase=preview 表示尚待確認的預覽；其餘 apply 表示可供受控 adapter 執行的規劃，仍非 committed。

每列結果互斥：

| result | 語意 | retryable／undo |
|---|---|---|
| added | 安全新增或新 scoped link | 目前規劃可撤回；實際仍須重新查引用 |
| filled | 確定同地點且僅補空（可伴隨新關聯） | 同上；保留舊值及欄位來源 |
| skipped | 已有相同值、沒有需要新增的 place 欄位 | 無寫入，不需撤銷 |
| pending_review | 衝突、可能重複、需預覽確認或相依群待確認 | 需人處理，不當作可無腦重試 |
| rejected | 無對應 scope／目標類別或敏感欄位 | 不重試，先修權限或資料 |
| failed | 模擬執行失敗／相依群不能完成 | retryable=true；Phase 3 完成交易回復後才重試 |

每列含 client_ref、可選 target_id、warnings、conflict_reasons、retryable、undo_eligible。undo_eligible 僅表示「若此計畫提交且未被使用，當前可進撤銷試算」，不是保證未來可刪。目前沒有需額外推測的警告時 warnings=[]。totals 六項和永遠等於 input_count，items 一列一個 result；planned_write_count 與 applied_count 分開，避免把預覽算成新增成功。新 ID 由 adapter 產生並回填，planner 不用假 ID 代表已建資料。

## 撤銷契約

UndoRow 由服務查當前狀態，含 batchId、scheduled、hasNotes、referenced、hasPayment、changedByOthers、undone，以及可選欄位 before/written/current/locked。planUndo 需 canWrite。只選本批未使用關聯，欄位 current 仍等於本批 written 且未鎖才復原；已排程、筆記、其他引用、付款、他人修改均列原因保留。保守採整 row 保護，不跨過已修改欄位撤回其他欄位。

`applyUndoPlan` 是陣列模擬，重新查資格旗標與 current 值，也要求 canWrite；狀態有異動則拒絕過期試算。標成 undone、欄位回 before，原始輸入不變。相同計畫再套一次無副作用。C06 的 50 列中 3 scheduled、另 2 hasNotes，恰好 45 可撤銷，5 保護。後續不得由客戶端自行宣稱 scheduled=false 或 hasPayment=false；須交易中查真實關聯、版本與目前權限。這不是資料庫 delete 或實體物件清理。

## Phase 3／4 必接項目

1. JSON／CSV／Excel 經同一白名單與欄位對應，使用已核對的 schema；不要直接寫 inferred baseline。
2. 由 Phase 1 授權投影 actor、target、當前會員與可見欄位；server 重新驗證 sources、官方 branch 識別、member/list/plan IDs 的歸屬，不信任外部字串中的指令。
3. 分開新增 scoped link、共用欄位填值與 provenance，實現 connected dependency transaction、錯誤回復、版本／expected-old 比較、唯一付款與匯入約束。
4. 預覽／確認收據由伺服器保存或完整性保護；確認僅限本次 actor/target/content/version，狀態改變重算；MCP 不可自填 confirmed。
5. durable batch receipt、逐列結果、失敗列重試、撤銷與欄位歷史、來源可見性及撤權檢查；同步刷新 APP 對應頁面。
6. Phase 4 OAuth/MCP 限 scope 呼叫共用服務；禁止任意 SQL、任意表、提升角色、維護模式、私人票碼／詳細帳務／實際足跡工具。

契約測試通過只代表離線行為，不能宣稱跨群隔離、DB 並行、真實查證、整批復原或正式服務已通過。

## 交付變更紀錄（2026-12-25）

- 保留 1.0 既有 18 種 kind；沒有新增別名 kind。新增根 synthetic?: boolean、sources[].checked_on?: YYYY-MM-DD、transport.payload.departure_station/arrival_station?: string，保留既有來源必要欄位及行為。
- 補齊 [draft 2020-12 Schema](../../ai-import/IMPORT_SCHEMA.json)、[20 列韓國合成範例](../../ai-import/EXAMPLE_KOREA_TRIP.json)、[完整 ChatGPT 指南](../../ai-import/CHATGPT_IMPORT_GUIDE.md) 與三個單一拒絕情境 fixture。分類、幣別與敏感欄位白名單沿用現有契約。
- 收緊 mode／target.type／intent／來源 visibility/status／money.unit 的 enum 型別：拒絕可被 String() 轉成合法字串的陣列，避免預覽模式被錯誤解讀；既有合法字串行為保留。
- Schema 為結構投影，x-import-contract 列語意 profile；一般 Schema 引擎不表達相依圖、跨欄日期順序、DST、序列化位元組或 UTF-16 長度。完整接受規則仍是 validateImport，不能聲稱標準 Schema 單獨驗證等價。schema.mjs 產生器及獨立子集 checker 測試防止欄位／enum／required 與範例漂移。
- `node scripts/import/validate-import.mjs <file.json>` 使用共用 parser／validator／planner，固定空合成狀態 preview，輸出六種結果計數、逐列原因與 JSON pointers，不套用寫入。驗證成功不代表所有列獲授權。
- favorite 是清單項目而非清單容器建立；participants 缺省全員由 Phase 3 adapter 解析。本契約與正式 UI／endpoint／writer 的接線 NOT STARTED，所有依賴正式 DB 欄位的映射均未驗證。
