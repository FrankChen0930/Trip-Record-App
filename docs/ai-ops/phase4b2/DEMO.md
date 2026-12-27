# 示範與協調者命令

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

目前可實跑的是三個已支援操作的示範，**不是完整雨天草案核心示範**。create_plan_draft 保持 DRAFT_IMPORT_UNSUPPORTED；輸出明列 coreDemoComplete=false、B=null、draftStops=[]。不能用這條命令宣稱四站草案已建立／重登後可讀。

## 已實跑的離線命令

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/write-demo.mjs --layer mock
```

mock 使用記憶體 PGlite 的真實 SQL/RLS/RPC（先 A 再 B），Auth/PostgREST 是合成 adapter，無網路／Docker，不是真 PG17。測試驅動明示呼叫 App prepare → confirm → execute，人工貼入不自動確認。新資料只有名稱與 ai/unconfirmed 來源，不聲稱查證營業時間／費用。

預先建立「安國站周邊室內餐廳（店家待選）」；候選沒有日期限制，因此未排除 Day 3。新 fixture N=4；A 新增三筆到 7，重送仍 7且完整收據相等。B 拒絕且不寫入，因此 A 此次無草案依賴、可以撤回三筆到 4。另批無依賴三筆全部撤回；混合三筆中一筆經合成旅伴投 0 而保護、另外兩筆撤回，最後 5。正式方案／原活動／固定項目／票券全量內部比對不變（不輸出私人值）。每次重新建立 session；PGlite 不稱為真 Auth 重登。測試另直接建立既有草案外鍵引用，確認 placed 保護；這不是 B 已由新操作建立。

示範輸出含本次 A 的真合成 batch UUID；B 為 null，候選前後數、重送相等、各批移除／保護數及 officialPlanDiff。重跑同一真 p 時重用唯一合成餐廳，混合批使用本輪唯一名稱；保護項目仍保留，N 會反映實際數量，不硬改回舊 N。real suite 的舊四讀 oracle 要求乾淨 seed，所以 suite 只在全新 seed 跑一次，之後才 demo。

## 全新 p，只有協調者執行

請完整依 [整合協調者命令](../phase4c/COORDINATOR_COMMANDS.md) 執行：preflight → up → seed 一次 → reviewed A → profile-off → query B → 新確認物件 apply/status → 寫入 suite → 寫入 demo → gateway demo 兩次 → 新物件 rollback → B rollback/verify → A status → teardown。

真 p 的舊四讀 oracle 要求乾淨 seed，寫入 suite 會先跑九項唯讀回歸，再跑寫入；不要在寫入 demo 後重跑需要乾淨 fixture 的 suite。每步成功才繼續，rollback/verify 失敗保留 p。新物件 apply/status 會列出 owner、rolsuper、rolbypassrls；此輸出是權限證據，不是已證明最小權限。
