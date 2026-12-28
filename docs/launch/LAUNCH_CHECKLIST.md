# 上線清單草稿

1. 固定 release SHA；整合 AI worker 三檔／adapter，seal manifest、審核 hash 並提交。保留 DB／授權／資料保存獨立審查結果。
2. Coordinator 跑 `DB_UPGRADE.md` 的 disposable PG17 升級／備份／全新還原命令。最後整合 SHA 跑 affected checks＋一次 npm test / test:scripts / test:db＋隔離 build。
3. Owner 關閉舊站寫入／流量。保存私下 inventory，核對實際 catalog、Owner UUID、ticket duplicates、舊外幣；完整備份 DB、Auth、Storage metadata／bytes（R2 SQL 不動）。
4. Owner 執行 plan → apply → verify；失敗保持維護，以相同 manifest 續跑或還原至全新目標。
5. Owner 依 `ENV.md` 設正式 Vercel env／flags，跑 deploy-env guard；部署由 owner 決定。核對 Google redirects／Maps／R2 CORS，保留回復入口。
6. 舊成員登入原 App，讀寫舊旅程／行程／共用筆記／住宿／日誌／新增本人帳、看舊帳／照片／封面；無關／撤權帳號不能讀。確認住宿沒重複計帳、私人訂位資料沒外洩，再開放朋友使用。

## AI connector（由 wt/launch-ai 填入，未完成不能宣稱可操作）

- [ ] production adapter、正式 grants／confirmations／drafts SQL、rollback、額外 env 名稱。
- [ ] **舊旅程相容**：Phase 3 import.guard 仍拒絕 legacy_eligible／非 participant。本包不改對方路徑；對方須完成受凍結資格限制的支援，或明列哪些 AI 操作仍不可用。
- [ ] 不改既有 Sites plugin；ChatGPT 真正讀寫原 App，確認／版本／undo 通過。
- [ ] Claude remote MCP 真正讀寫原 App、授權可撤銷；無 tunnel／測試 server／MOCK fallback。
- [ ] sealed hash 全鏈 PG17 演練＋外部 OAuth／線上操作證據。

失敗保持停寫；media-only 可復鎖，整體回復用全新 DB 還原，不只切回舊 App。詳 `scripts/prod/backup.md`。
