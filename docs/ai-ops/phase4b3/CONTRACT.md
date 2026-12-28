# 4B.3 內部草案契約

起點為 `007241b`，分支 `wt/p4b3-draft`。這輪只處理副線 B。新物件位於 `supabase/phase4b3/`，不列入日常啟動或升級清單。原通用 import apply、既有 SQL、App RLS 與既有角色的資料表權限均保留。

可信 App／合成驅動使用 `InternalOperations.prepare` → 獨立 `confirm` → `execute`。模型、HTTP 或 MCP 的 JSON 不能指定身分、channel、grant 或 confirmed。真 MCP 仍回 `MCP_GRANT_REQUIRED`；既有外部讀取入口仍拒絕寫入。本輪沒有新增 route。

```json
{
  "operation": "create_plan_draft",
  "scope": {
    "tripId": "44000000-0000-4000-8000-000000000080",
    "requestId": "synthetic-draft-request",
    "expectedVersion": "LATEST_IMPORT_SNAPSHOT_PLACEHOLDER"
  },
  "name": "第三天｜雨天室內備案",
  "active": false,
  "placements": [
    {"candidateId":"44000000-0000-4000-8000-000000000081","day":3,"start":"10:00","end":"11:00"}
  ]
}
```

candidateId 是登入者目前可用、同旅程且未回收的候選 UUID；可以先由既有 preview 的 `DUPLICATE.targetId` 取得，也可以使用已授權查詢取得的 ID。這輪不接受名稱冒充 ID、隱含 planRef 或空 plan_id。每站必須有整數 day 和 HH:mm 起訖；區間採前含後不含，同日相鄰區間允許，重疊、跨午夜與缺少結束時間拒絕。最多 100 站。草案名稱 1–80 字。

新 RPC `ai_ops_p4b3_draft` 專供草案，以 prepare/read/confirm/execute 四個 action 保存上層確認契約；不呼叫或複製通用 import apply。prepare 重新驗權、版本、候選、日期、時間與容量，保存完整內容、排除版本的 identity、SHA-256 preview hash、snapshot 和已解析站點。預覽輸出會供 App 顯示，呼叫 prepare 不代表確認。confirm 另由可信使用者事件觸發。

snapshot 同時綁完整 import version、當下 Day 0、起訖曆日、起點時區及 active plan。日期為起點時區的當地曆日：`start_date + day - (day_zero ? 0 : 1)`，不把當地午夜先換成 UTC。設定即使直接改變而未推進 import version，也須重新確認。到期或未成功的版本／內容更新會核發新 authorizationId；舊 ID 失效。

execute 在一個交易重新 guard，鎖順序沿用 trip → membership/state → confirmation → ledger；所有 compliant plan writers 共用 trip 父列鎖。驗證通過後才建立 batch、DB UUID 的非 active plan，並將每站明確綁到此 plan。即使沒有 active plan，也不啟用新草案；不收編舊活動。任何站點或 trigger 失敗，plan、站點、batch、成功 result 和版本一併回復。

完整 Receipt 保存在 `app_import.batches`，沿用 batchId／actorId／target／requestId／digest／at／counts／createdIds／updatedIds／pending／warnings／committed／appliedHashes／sources，另加 draftId。App 安全摘要只增加 draftId。result 和業務資料在同交易提交；成功後先重新驗權，再回原完整 Receipt，replayed 放在外層。成功重送可跨確認期限；同 requestId 改內容拒絕。原 ledger 的 actor/trip/requestId 唯一鍵仍生效。

撤銷沿用既有 change ledger、純讀 preview 及原 undo。不建立另一套刪除引擎。候選被草案引用時回 placed；修改後的站點受 edited_later 保護，父 plan 因仍有子項受 referenced_plan 保護；active plan 的站點也受 active_plan 保護。撤銷仍可部分完成，只有成功刪除的 ID 才列入 undoableIds。只修改 plan 名稱時，原 undo 可能先撤未修改的站點再保留 plan，這是既有逐列撤銷語義，並非保證整份草案一律不可部分撤。

4B.2 沒有安裝本輪 migration 時，舊候選／撤銷路徑繼續工作，缺少確認仍回原錯誤。新草案缺少 RPC 會拒絕；沒有 mock fallback。`contracts.ts` 的 FutureInput 仍是外部停用的歷史型別，新內部型別以 `internal.ts` 為準。
