# Phase 4A.2 SQL 工具交接

所有真庫指令均由協調者執行；本 worker 未執行 Docker、Supabase CLI、p／B／C、3000、build 或 Playwright。以下不能作為日常 C 升級授權。只採用 `supabase/phase4a1/perf-only.json` 的 reviewed SQL；不使用 `277047e`。

## 完整 DB runner

在本工作樹根目錄執行。一次性 PG17 runner 使用 guarded loopback 55661–55663；不把 DB_TEST_URL 指向 p。新增模式保留所有原測試斷言，只在適用組完成 manifest 後明確套用 reviewed SQL。每個案例開始核對 prosrc md5、owner、角色屬性、SECURITY DEFINER、空 search_path、authenticated／anon／PUBLIC EXECUTE；apply 另比對全部 helper metadata／ACL。原版與 rollback 安裝測試維持原前置條件。

```bash
node scripts/local/test-db-real.mjs --with-reviewed-sql
```

每檔輸出 pass／fail／reviewed_proofs；真庫結果待協調者回填 SQL_COVERAGE.md。每個檔案只有一個 worker 子程序，停用多餘的 Node test 子程序隔離。收集輸出上限 1 MiB；超出、子程序非零、0 pass 或適用組沒有 proof 均失敗。總 PASS 不等於 reviewed SQL 覆蓋率。真並行案例開兩條相同一次性資料庫的連線；PGlite 只序列執行。

相同 opt-in 的離線入口（不用 Docker／憑證）：

```bash
DB_TEST_REVIEWED_SQL=1 npm run test:db
```

## p 的獨立 oracle 與保留資料演練

先完成協調者的空間檢查與 p 隔離檢查。以下假設**新建、尚未 seed 的 p**，原版 manifest，沒有 App／bench／browser 在背景寫入。若 p 已有 seed，不能重跑 seed；若已有 rehearsal/baseline.json，保留證據並用新的可丟棄 p 演練，不覆寫 baseline。perf-sql apply／rollback 維持原有 guard 與 transaction；不編輯該模組。

從 `/home/frank/projects/travel-record-project/my-trip-app-wt-fin` 依序執行，每條 exit 0 才前進：

```bash
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
node --experimental-strip-types scripts/import/bench-real.mjs --layer p seed
node scripts/local/perf-sql.mjs --layer p snapshot
node scripts/local/perf-sql.mjs --layer p apply
node --experimental-strip-types scripts/import/correct-real.mjs --layer p run
node scripts/local/perf-sql.mjs --layer p rollback
node --experimental-strip-types scripts/import/rehearse-upgrade.mjs --layer p snapshot
node --experimental-strip-types scripts/import/rehearse-upgrade.mjs --layer p apply
node --experimental-strip-types scripts/import/rehearse-upgrade.mjs --layer p verify
```

correct-real 先建立真實匯入收據；rollback 只回復函式，既有合成資料及收據留存。snapshot 要求原版指紋、全庫 Auth users 的 synthetic=true、至少一張既有收據，且至少一項可撤銷；空集合不能通過。對每張收據以原 actor、authenticated、8s timeout 呼叫 history 與實際 undo，再 ROLLBACK；不提交撤銷。資料 digest 在 dry-run 前後必須一致。若原 actor 已失權或資料狀態拒絕 undo，演練會失敗，協調者應保留失敗證據並查明原因，不能略過收據。

協調者重啟**精確 p DB 容器**，不執行 stop／down／reset／seed，也不重啟 B／C：

```bash
docker restart supabase_db_trip-record-local-p
for attempt in $(seq 1 30); do
  docker exec supabase_db_trip-record-local-p pg_isready -U postgres -d postgres && break
  sleep 1
done
node --experimental-strip-types scripts/import/rehearse-upgrade.mjs --layer p verify
node --experimental-strip-types scripts/import/rehearse-upgrade.mjs --layer p rollback
node scripts/local/perf-sql.mjs --layer p apply
node --experimental-strip-types scripts/import/oracle-read.mjs --layer p
```

最後保持 reviewed 狀態，交回效能工作者。oracle 額外旅程與 correct-real 旅程留在 p 供核對，拆 p 時一起移除，不影響固定 seed。真 PG runner 可在停止 App／browser 後另外執行；它不連 p。

oracle 只輸出每角色 PASS／FAIL 及 shape／version／places／records／forbidden 差異數。固定 200 種子預期由 `candidateFixture` 的 n=1..200 定義建立，不使用 read／payload 的結果，也不使用原版 200 timeout 當 baseline。候選 ID 取自 seed 的原始表 snapshot，排序按 UUID；價格按 n、零元、KRW／JPY／TWD 小數位及旅程 fallback 計算。trigger 的既定語意為非空欄位 value、空欄位 missing；清除原價格後為 cleared，缺成本與零元分開。version 用獨立原始表查詢組合與 MD5；由 PG 序列化 jsonb，保留 numeric scale，避免 JS parse 後改變版本。version 查詢不呼叫 read／payload。

另建等價 200 筆旅程：第 198 筆加精確 ID 的 RESTRICTIVE fence、第 200 筆軟刪除、第 199 筆清除價格；兩位 actor 各有已知私人來源 record，另加旅伴私人備註。逐角色比完整 places／records／version，另驗 forbidden IDs／文字。既有 seed 200 預期為 records=[]；額外情境驗各自兩筆、依 changes.seq 排序（刻意與 content／ID 順序相反）、他人來源及私人備註不出現。oracle 檢查後只移除自己命名的 policy；資料保留到 p 拆除。它不產生 OAuth 或外部模型請求。

rehearsal 的 `.local-supabase/p/rehearsal/` 只存函式 metadata／definition hashes（md5 與 SHA-256）、prosrc md5、資料及收據 digest、每張收據 dry-run undo 的 digest／可撤數，沒有原始業務列、Auth session 或密碼。逐表涵蓋 public 與 app_import（含 receipts／changes／sources／previews），另含 synthetic auth.users／identities；不含會自動過期的 Auth sessions／tokens。按 jsonb 列文字排序；不把 volatile 統計或 sequence 狀態當業務資料。apply、verify、重啟後 verify、rollback 均與同一 baseline 比對；rollback 要求完整函式摘要精確回復。純 digest 單元測試另外驗 key／row 排序、重複列、陣列順序、NULL／missing 與權限漂移。

## UI 與舊 JSON 路徑的既有證據

本次未改 UI／parser，不複製瀏覽器測試：

- `tests/e2e/ai-candidates.spec.ts` 的 `P4A.1 selection at 360／390／430／1440` 案在初次對話預覽明確驗全部未勾選、已選 0；重新預覽亦驗 0。`tests/local/ai-candidates.spec.ts` 保留真 p 選三筆及重送流程。
- `tests/e2e/ai-candidates.spec.ts` 的 `A07: existing JSON file entry` 驗舊 JSON 選檔入口；`tests/e2e/ai-import.spec.ts` 驗進階 JSON 貼上。
- 上輪 handoff `OFFLINE.md`：零選取相關 AI suites 桌機／手機各 18/18（含重疊案例），獨立 JSON 選檔 1/1、進階貼上 1/1；`CORRECTNESS.md` 真 p import 1/1、ai-candidates 3/3、ai-chatgpt 2/2。這些是上一輪證據，本 worker 未重跑。
- 本輪 correct-real 先證 reviewed 函式生效，再驗 preview 的 candidates／votes／itinerary 不變；剛確認只增加選取的 3 筆，重送後**完整 dataSnapshot** 不變。保留真 JWT 的兩請求 race、fresh history、版本／撤權重驗與全部 undo protections。

上一輪腳本數以 handoff `logs/offline-scripts.log`（受測 14e8772，205 pass）及 OFFLINE.md 為準；169 不作本輪基準。上一輪手機第 2 輪與主 CSV 第 3 輪不合併；效能與失敗 RPC 細查由協調者及效能工作者負責。
