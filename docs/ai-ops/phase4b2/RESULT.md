# Phase 4B2 結果：三項內部操作可離線驗，草案與完整核心示範未完成

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

本次整合結果以 INTEGRATED_EVIDENCE.md 為準。以下是來源分支 `wt/p4b2-write` 的歷史紀錄；其中未執行、空間讀值、logs 路徑與測試總數只適用來源版本，不是目前整合狀態。來源工作樹不提供本輪操作命令。

## 來源分支證據


| 新操作 | mock／PGlite | 真 p |
| --- | --- | --- |
| list_activity | 通過：本人、同旅程、仍有未撤項目的批次；只輸出摘要 | 未執行 |
| add_candidates | 通過：明確選取、去重、只新增、未知費用 NULL、完整收據重送不重寫 | 未執行 |
| create_plan_draft | 保持 DRAFT_IMPORT_UNSUPPORTED；只有拒絕不寫入測試，未實作建立 | 未執行／仍阻擋 |
| undo_action | 通過：App 預覽＋獨立確認；完整／部分撤回、保護理由、原收據重檢查及重送不改動 | 未執行 |

**整份寫入規格尚未完成。** 既有 import SQL 新建草案後須省略 plan_id 才能選取該草案，候選參照透過批次 ref 或 preview 的 DUPLICATE.targetId，不能直接傳任意既有 UUID，Day 固定從 1 計算；在本輪禁止改既有 SQL 的範圍下，無法同時保證新草案、明確 planId、既有候選與 Day 0 的單筆原子寫入。因此依規格停止受影響操作，不用兩次交易或自動啟用方案替代。三份草案上限／時間衝突／錯誤參照／無 active plan 的完整新草案寫入驗收仍缺。

候選與草案是外鍵參照：trip_itinerary.candidate_id 指到同旅程候選；舊 undo 的 placed 會保護引用。不是單純複製名稱，所以真正 B 成功後不能硬湊候選回 N。PGlite 另對既有草案外鍵驗 placed 預覽保護；這不是已建立四站 B 的證據。

最短**已實跑的支援操作**示範：

```bash
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/write-demo.mjs --layer mock
```

本次 A=9237c8a0-78d9-4f4f-9bd4-4fd6d0c0d836；B=null，coreDemoComplete=false、draftStops=[]。餐廳預建後 N=4；A 到 7，原 requestId 重送仍 7、完整 receipt 相等；因 B 沒有建立，A 實際無依賴、撤回三筆到 4。另一批三筆全撤；混合三筆撤兩筆／因合成旅伴投 0 保留一筆，最後 5。officialPlanDiff=0，全量正式方案／活動／固定項目／票券內部比對不變。完整短輸出見交接 logs/demo.log。不能把這段當成核心 A→B→undo A／四站重讀驗收。

## 可信任確認

原 ImportService 的 hash／snapshot／requestId／原 receipt 可重用，但既有 preview 不代表同意，也沒保存 selection／操作與確認時點。新增隔離測試確認表和三個新函式，綁 caller Auth user、member、trip、操作、內容、selection、版本、requestId 與期限。App/test driver 另行觸發 confirm，AI 只供資料。刷新用新 ID，舊 UI confirm 失效；未成功者到期／版本／範圍／完整收據變動需重新確認。成功者重授權後回原收據，replayed 在外層。工具輸出採白名單，完整收據只在內部比對。

真正 MCP 仍拒絕 MCP_GRANT_REQUIRED，既有 executeRead 對四個預留操作仍 WRITE_TOOLS_DISABLED；沒有外部 route／模型／MCP server。App 入口仍保留 localImportEnabled，只有合成測試驅動使用相同 session/core 呼叫。不是已可從 ChatGPT／Claude 聊天寫入 App。

## 本輪精確檢查

| 命令 | 結果／界線 |
| --- | --- |
| npm run typecheck | exit 0，無診斷 |
| npx --no-install tsc --noEmit --incremental false -p scripts/ai-ops/tsconfig.json | exit 0，含新 driver 與 local suite |
| npx --no-install eslint lib/ai-ops/internal*.ts scripts/ai-ops/write-*.mjs scripts/ai-ops/write-session.ts scripts/ai-ops/real.mjs tests/db/ai-ops-write.test.mjs tests/local/ai-ops-write.ts | exit 0，0 errors／0 warnings |
| npm test | exit 0，815 pass／0 fail／0 skipped／0 cancelled；不是舊的檔案層級 93 |
| npm run test:scripts | 最終 exit 0，267 pass／0 fail／0 skipped／0 cancelled（包含同 fixture 兩次示範及寫入邊界） |
| env -u DB_TEST_URL npm run test:db | exit 0，PGlite 276 pass／0 fail／0 skipped／0 cancelled。此完整 suite 在最後追加 receipt-only undo 重檢查前執行；其後變更另跑下一列，不冒稱整套再跑過 |
| node --experimental-strip-types --test tests/db/ai-ops-write.test.mjs | 最終 exit 0，11 pass／0 fail／0 skipped／0 cancelled；包含旅伴正向新增／撤回、raw content 錯綁、完整 receipt-only 變動、舊確認失效、到期、撤權／換帳號／跨旅程、零選取、重送及部分保護。每次先 A→B，驗新函式指紋與舊函式／policy 不變 |
| NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-ops/write-demo.mjs --layer mock | exit 0，支援操作短輸出如上，核心草案明列未完成 |
| git diff --check／staged diff 檢查 | exit 0；未刪測試或降低斷言 |

scripts 另以同 fixture 連跑兩次示範和寫入邊界檢查；舊四讀回歸含 timezone=null、Day 0、跨日固定交通、0／未投、回收排除及私人欄位不輸出。沒有把完整 DB suite 全數當成 query B 或本輪寫入直接覆蓋。Node typeless-package warning 保留，不為消除警告改套件。

獨立 reviewer 的問題與修正、保留的失敗見 [REVIEW.md](REVIEW.md)。所有失敗原 log 仍在 /tmp，交接只留必要摘要；沒有覆蓋失敗證據。舊檔案／既有 RLS／permission functions／roles／grants／8 秒／A/B SQL／packages／env／startup manifests 均未修改；lib/import 完全未修改。

## 版本、空間與未驗

基底 69606a5；與瀏覽器程式 92d63bc 之間只有 docs/phase4b/HANDOFF.md。工作分支 wt/p4b2-write；提交清單見交接 VERSIONS.md 和 git log。未 push／merge／rebase／touch main/hotfix/tags/其他工作樹，未進入日常 checkout。

本輪只讀 df：D 掛載點 available=71,592,157,184 bytes，WSL available=774,394,822,656 bytes；D 比 60 GiB 門檻多 7,167,647,744 bytes。本環境沒有 powershell.exe/pwsh，因此 Windows 原生 free bytes 尚待協調者核對。離線 logs 合計小於 1 MiB、文件僅少量文字；未建映像／volume／build，真 p 的 volume/WAL/映像尖峰未知，無已驗證的額外所需 GiB，不據此保證能啟動。原 preflight 和門檻不變，由協調者重新執行；不刪兩個 WSL 發行版、快取、既有工作樹或備份。

未驗：真 p／真 Supabase Auth／PostgREST 新 RPC、PG17 並行 confirm/apply、真庫 B→A rollback、瀏覽器、完整四站草案與 reload／re-login、不依賴 mock 的外部 grant、ChatGPT／Claude、正式模式、實體手機、日常 C 升級與備份還原。沒有執行 Docker／Supabase CLI／local:up/down/seed/reset／build/install／Playwright；沒有讀 env 或 credentials，沒有碰 3000 或 B/C，沒有外部傳輸。

協調者**必須從本 worktree** 按 [DEMO.md](DEMO.md) 依序 preflight → 新 p up → Auth polling → seed → A → B → test-only confirmations → suite → demo → 移除新物件 → B→A → verify → 精確 p teardown。文件列出完整命令及中斷時的收尾條件；真庫命令未實跑，不標成已可用。下一階段共用介面與兩個客戶端分別需要的身分／grant，見 [PHASE4C.md](PHASE4C.md)。
