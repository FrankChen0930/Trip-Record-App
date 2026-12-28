# 最終交接

Release：`release/launch-1`（本文件所在提交）。已驗證的程式／SQL 與 sealed manifest：`69c5bf1`；後續提交只整理交接文件。Owner handoff 的 `FINAL.md` 另記最終完整 SHA。未 push／deploy，未連 production，未操作 Docker／B／C／3000。

本次實測如下；logs 在 `/home/frank/trip-record-handoffs/launch/run-20261228-1700/logs/`。

| 檢查 | 結果 | log |
| --- | --- | --- |
| `npm run typecheck` | exit 0 | `final-typecheck-rerun.log` |
| `npm run lint` | exit 0；0 errors／5 warnings；後改檔 affected lint 0 | `final-lint.log`、`final-lint-affected.log` |
| `npm test` | 832 通過／0 失敗 | `final-unit-rerun.log` |
| `npm run test:scripts` | 301 通過／0 失敗 | `final-scripts-rerun.log` |
| `env -u DB_TEST_URL npm run test:db` | 308 通過／0 失敗／4 跳過 | `final-db.log` |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | exit 0；只跑一次 | `final-build.log` |
| Legacy AI PGlite／AI 全鏈 PGlite 升級 | 6/6、1/1 | `final-legacy-pglite.log`、`final-upgrade-ai-pglite.log` |
| sealed manifest／獨立 DB 授權審查 | 33 步 hash 相符；兩項必修已修，未見其他必修 | `final-manifest.log`、`final-legacy-review.log` |

首次 unit／scripts 各失敗一項，修正 RPC 測試替身與舊診斷工具處理設定拒絕後重跑通過；原 log 保留。DB 四項跳過是 PG17 並行鎖與實際備份還原，不能算通過。

舊旅程已支援凍結合格成員讀候選／Day 1 正式活動、候選提案→App 本人確認→重播／撤銷；分類、生命週期、撤權與修改保護均有測試。不補造 participant。舊旅程 `create_plan_draft` 回 `LEGACY_DRAFT_UNAVAILABLE`；新版 `list_drafts` 無可讀草案、`get_vote_summary` 無新版票／投票人資料，不能當成完整票況。新版私人訂位、舊住宿／票券的 AI 固定項目讀取、候選以外的 raw import 寫入仍不提供；非凍結名單的後補 participant 仍無舊旅程 AI 寫入權。這些保留 App 的舊／新版 SQL 邊界，後續擴充需另改權限模型。

先前協調者已有 `pg17-ai-production-4.log`（11/11）、`pg17-upgrade-restore-5.log`（app-only 2/2）、`ai-launch-demo-p.log`（OAuth／MCP 草案／確認／撤銷通過）。**這些不是最終 SHA 的證明**；最終 AI 全鏈升級／還原與新 legacy 測試尚缺 PG17，且全新 p 須重跑。

協調者在最終 SHA 依序執行；p 必須全新，demo 中途失敗也執行最後 teardown，不重用既有 p：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
git rev-parse HEAD
DB_TEST_LAUNCH_AI=1 node scripts/local/test-db-real.mjs production-upgrade production-restore
node scripts/local/test-db-real.mjs ai-production
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
node --experimental-strip-types scripts/ai-connect/launch-demo.mjs --layer p
node scripts/local/perf-layer.mjs --layer p teardown
```

Owner 才能核對正式 inventory／備份、停寫、套 DB、設 Vercel／Supabase／Google／R2 與秘密、部署和正式 smoke。AI 另須核對 HS256 signing 相容性、callbacks、Google 返回同意頁，以及 Claude／ChatGPT 公開 HTTPS 實接與 refresh。依唯一 `LAUNCH_CHECKLIST.md` 操作；既有 Sites plugin 無任意 App URL／OAuth 設定，保持原樣，不能列為已串通。ChatGPT custom MCP 是另一條尚未驗證的連線，且須帳號／workspace 有建立權限。

部署條件：**尚未全部滿足**。本機整合檢查已通過；仍缺上述最終協調者演練與 Owner 正式操作／外部實接。可先恢復原 App，AI 保持關閉直到對應驗收通過。舊旅程新版草案等擴充、5 個 lint warnings、額外效能與畫面整理可等上線後，不需 cloud staging。
