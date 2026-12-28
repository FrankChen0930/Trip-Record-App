# 本次交接檢查

分支 `release/launch-1`。沒有連 production、讀 dotenv／真實備份、跑 Docker／Supabase CLI、部署、push 或修改 Sites plugin。沒有改 AI worker 所屬路徑。

- `npm run typecheck`：通過。
- Changed-file ESLint：通過，0 errors／warnings。
- 受影響測試（upgrade runner／PGlite chain／真實 layout／membership API／env／server 授權）：22 通過，0 fail／skip。最後微調 backup schema 範圍並新增隔離命令部署拒絕測試後已重跑。
- `npm test`：825 通過，0 fail／skip。
- `npm run test:scripts`：289 通過，0 fail／skip；之後新增的隔離命令部署拒絕測試已納入上列 22 項。
- `env -u DB_TEST_URL -u DB_TEST_DISPOSABLE -u DB_TEST_CONTAINER npm run test:db`：295 項，293 通過、2 skipped、0 fail。略過 PG17 雙連線競態與 production 實體備份／還原。
- `node scripts/dev/with-isolated-env.mjs -- npm run build`：exit 0；Next 16.5.3 webpack、TypeScript、17 個 static pages 完成。使用隔離 development APP_ENV／offline harness，不是正式服務驗收。
- Restore snapshot SQL 另在 PGlite 執行成功；不代表已完成 pg_dump／pg_restore。
- `git diff --check`／JS syntax checks：通過。

DB／授權／資料保存獨立複審通過。初審發現的 extension query 歧義、legacy layout／名單、SQL transaction 邊界、progress 前綴均已修復；審查者獨立測試 6/6 通過。

仍未驗證：PG17 實體備份／全新還原、Supabase managed-role／ownership／實際 catalog、真正 OAuth／R2／Storage bytes／Vercel、AI 三檔及原 App 外部操作。AI legacy import 限制見 `LAUNCH_CHECKLIST.md`。完整 manifest 在 AI 三檔未整合／未封存 hash 前會拒絕；App-only 測試不代表全 release 可上線。

Coordinator 先執行：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
node scripts/local/test-db-real.mjs production-upgrade production-restore
```

AI 整合後依序：

```bash
node scripts/prod/seal-manifest.mjs
git diff -- supabase/production/manifest.json
DB_TEST_LAUNCH_AI=1 node scripts/local/test-db-real.mjs production-upgrade production-restore
```

審核並提交 sealed hash 後再演練。最後整合 SHA 應重跑整合檢查。Owner 正式 inventory／backup／apply／verify 及復原命令見 `DB_UPGRADE.md` 和 `scripts/prod/backup.md`。
