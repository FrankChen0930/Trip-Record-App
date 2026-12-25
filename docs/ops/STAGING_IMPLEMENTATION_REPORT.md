# WTB4 整合與 Staging 本機交付報告

日期：2026-12-25。工作樹：`feat/korea-upgrade-phase-1 @ fb1af820c2a9ae201789b075bc8d04bab2074006` 加既有大量未提交內容。已整合 WTB4.patch 的 BK1／S1／S2，所有變更保持未提交；既有 ImportService、Phase 1 server layer、R10 與 RC8 保留。本次沒有 commit／push／merge、npm install、build、e2e、雲端／正式服務請求，也未讀取任何真實 .env／credentials。Sibling worktree 未修改；禁止觸碰的 user files 未修改。

## 決策、衝突解決與規格依據

| 決策／結果 | 規格依據與證據 |
|---|---|
| 三個 reject 逐一整合，保留目前 RC8 | 兩份 hotfix 文件僅補 CLI flags／時間／名稱；bootstrap 抽出共用 bootstrapServices，保留 uuid_ossp 的 extensions schema 與現行 baseline 六個 legacy anon policies；所有 .rej／.orig 已清除 |
| BK1 報告名稱與錯誤碼 | §7.2.1、§7.2.6–7、A12；reconcile-photos.json／reconcile-covers.json，--backup-root 取代無效 --config，明確 DB snapshot time；路徑／symlink／700/600／禁止覆寫與容量限制保留，aggregate JSON 增加固定 code／安全 hint |
| A 使用目前 checkout reconciled baseline | §7.2.1、§7.2.7；generator 從本樹逐 byte 重建 snapshots、SHA256、provenance；測試逐檔對目前來源比較，拒絕 stale snapshots |
| B 按 RC8 runbook 順序 | §2.1、§7.2；A→urgent itinerary drop→00100→00500→00600→00200（外包 transaction），共五份必要 forward；00400 在 optional metadata，明示位置為 00600 後／00200 前，預設 init 不執行；其 forward／rollback 均有 hash 並由分層測試演練；00300 caller cleanup、maintenance unlock 不自動納入 |
| C 包含全部現有編號 drafts | §0.3、§6.4–6.5、§7.2、A12、C04/C06；Phase 1 membership／00500–00900（六檔）→Phase 2 currency／bookings（兩檔）→Phase 3 import ledger（一檔）。A/B/C 累積 files 數為 4／9／18；C blocked=[]，無需 partial override |
| Ledger、帳務與 reset | §1.3、§2.1、§6.4–6.5、§7.2.3–7；累積 C schema 測試新增／重試不重複／安全撤銷，原 text payer／participants／amount 不變；reset 清除 C 專用 NOLOGIN app_import_writer role，重建 B→C 成功，保留並修復 Storage lockdown／保留 unrelated policy |
| 新 helper 納入預設測試 | §11.1；test:scripts 同時收集 scripts/**/*.test.ts 與 scripts/**/*.test.mjs，S1 的十三項測試不再只靠手動單跑；沒有刪除、skip 或放寬任何測試 |
| 文件 CLI 持續回歸 | §7.2、A12；掃描整個 docs（包含所有 STAGING_*.md）的 shell fences，使用真實離線 parser；本次驗證 41 條 backup/drill 命令，staging 文件目前沒有這兩類可執行範例（0 條），未來新增會自動納入並測未知旗標拒絕 |
| Deploy guard 與環境隔離 | §0.2–0.3、§2.1；純函式與無 dotenv CLI，只印變數名稱／狀態；guard 尚未接入平台 Build Command，不代表雲端設定已完成 |
| UI 與真驗收界線 | §8、§10、§11.1；不修改 UI／tokens／三主題／BottomTabs；真服務矩陣仍 Not Tested／Blocked，本機 PGlite 不是 OAuth、JWT delivery、R2 或 Realtime 驗收 |

Snapshots 來源 HEAD 為本 checkout 的 fb1af82，加 sourceDirty=true 與每檔 SHA256；不是原 S2 的 sibling hotfix HEAD。不得將 integration HEAD 當核准 hotfix candidate；coordinator 仍須固定正式候選與完整 diff／SQL hashes。所有表超出 fingerprint 的 defaults／完整 constraints／indexes、production extension schema／ACL、所有新增 Phase 欄位與表的 production 相容性均 **UNVERIFIED**。

Phase 3 不再因「沒有 SQL」阻擋本機分層。現行 ledger draft 僅支援 actor-owned trip_memos 的 note／guide／checklist 新增；fill 因 field-state metadata 未核實而拒絕，其他種類 fail closed。這不代表完整匯入契約或正式端到端已完成。C rollback 先保存 receipts／安全撤銷匯入，再依 Phase 3→Phase 2 bookings／currency→Phase 1 00900 至 00500／membership 的資料 gates；B rollback 保持 RLS enabled、anon revoked、私有 ACL snapshot，不還原 insecure legacy ACL。

## 本次實際指令結果

| 精確指令 | Exit／結果 |
|---|---|
| `git apply --reject /tmp/claude-1000/s/625481265074/scratchpad/p3/WTB4.patch` | 1；其餘檔套用，指定三檔各一 reject，已逐一手動整合 |
| `node scripts/staging/generate-layers.mjs .` | 0；PASS LAYERS；初次同步 git subprocess 遇 EPERM，改用非同步 execFile 後成功，沒有略過 Git provenance 檢查 |
| `node scripts/staging/generate-seed.mjs` | 0；PASS SEED |
| `node scripts/staging/generate-health.mjs` | 0；PASS HEALTH；僅 in-memory PGlite |
| `npm run typecheck` | 0；0 TypeScript errors，最終新增 regression assertions 後已重跑 |
| `npm_config_offline=true npx eslint .` | 0；0 errors／5 warnings，最終修改後已重跑；offline 禁止下載 |
| `npm test` | 0；Node 預設 isolation reporter：67 test-file entries PASS／0 fail／0 skipped（不是把內部案例數當成 67） |
| `npm run test:db` | 0；108 tests PASS／0 fail／0 skipped，包含累積 Phase 1/2/3 layering、ledger、reset→B→C |
| `npm run test:scripts` | 1；最終 141 tests：130 PASS／11 fail／0 skipped／0 cancelled；受阻項見下方 |
| `node --experimental-strip-types --test --test-isolation=none scripts/staging/staging.test.ts scripts/backup/docs-cli.test.ts` | 0；13 PASS／0 fail／0 skipped；含 byte-for-byte provenance 與全部 41 條文件 backup/drill CLI |
| `node --experimental-strip-types --test --test-isolation=none scripts/dev/staging-env-check.test.mjs` | 1；12/13 PASS，CLI subprocess 輸出為空；最終也已完整納入 test:scripts 的 141 項 |
| `npm run verify:isolation` | 1；listen EPERM 127.0.0.1，在 Next 啟動前受阻；本輪產生的暫存 probe source 已清除 |
| 下方完全合成 env 的 `npm run verify:deploy-env` | 0；PASS DEPLOY_ENV，沒有讀真實 env 或連線 |
| 同樣合成 env 改用 demo-prod ref／trip-photos | 1；FAIL NEXT_PUBLIC_SUPABASE_URL／FAIL R2_BUCKET，僅印變數名稱 |
| `node --experimental-strip-types --test --test-isolation=none scripts/backup/docs-cli.test.ts` | 最終文件修改後重跑：0；4 PASS／0 fail／0 skipped；41 CLI examples |
| staging 文件本機連結／reject artifacts 檢查 | PASS；0 missing links、0 .rej／.orig |
| `git diff --check` | 0；無 whitespace errors |
| build／e2e | 依任務未執行 |

五項 lint warnings 均為既有 `<img>`：app/page.tsx、expense/page.tsx、AuthStatus.tsx、TripHero.tsx、StableMasonry.tsx；本次整合未修改這些檔案。

Deploy verifier 的精確合成命令（env -i 清空繼承值）：

```sh
env -i PATH="$PATH" VERCEL_ENV=preview TRIP_RECORD_EXPECTED_ENV=staging NEXT_PUBLIC_SUPABASE_URL=https://demo-stage.supabase.co R2_BUCKET=trip-photos-staging TRIP_RECORD_ALLOWED_SUPABASE_REFS=demo-stage TRIP_RECORD_FORBIDDEN_SUPABASE_REFS=demo-prod npm run verify:deploy-env
```

拒絕案例的精確合成命令（exit 1）：

```sh
env -i PATH="$PATH" VERCEL_ENV=preview TRIP_RECORD_EXPECTED_ENV=staging NEXT_PUBLIC_SUPABASE_URL=https://demo-prod.supabase.co R2_BUCKET=trip-photos TRIP_RECORD_ALLOWED_SUPABASE_REFS=demo-prod TRIP_RECORD_FORBIDDEN_SUPABASE_REFS=demo-prod npm run verify:deploy-env
```

`test:scripts` 十一個失敗位置：

- `scripts/backup/preflight-errors.test.ts:86:1`
- `scripts/backup/reconcile.test.ts:75:1`
- `scripts/backup/recovery.test.ts:164:1`
- `scripts/dev/currency-isolation.test.ts:26:1`
- `scripts/dev/e2e-ports.test.ts:28:1`
- `scripts/dev/e2e-servers.test.ts:36:1`
- `scripts/dev/e2e-servers.test.ts:62:1`
- `scripts/dev/isolation.test.ts:27:1`
- `scripts/dev/isolation.test.ts:58:1`
- `scripts/dev/staging-env-check.test.mjs:78:1`
- `scripts/import/validate-import.test.ts:111:1`

這些失敗出現空 subprocess stdout／JSON parsing errors、spawnSync EPERM 或 loopback listen EPERM；沒有因而更改測試。獨立、無檔案／網路的合成 child probe 回傳 `{errorCode:"EPERM",status:0,stdoutBytes:0,stderrBytes:0}`，說明不能把 status=0 或空輸出當成成功。由 coordinator 在允許 subprocess 與 loopback 的離線環境重跑 `npm run test:scripts`、`npm run verify:isolation`；本報告不把這些檢查標成 PASS。原始本次短期 logs 在 `/tmp/wtb4-*.log`，未放入公開 repo。

## Open items

- Coordinator 重跑上述兩個受沙箱限制的檢查，固定核准 hotfix candidate SHA／SQL hashes；本輪沒有任何 commit。
- Owner 建立獨立 staging，設定 Preview branch vars／Protection／Build Command、獨立 OAuth test client、staging R2 bucket/token，再按十六項矩陣驗真服務；本次未建立或接觸這些資源。
- Phase 1 media batch B／restrictive pending fence、00300 cleanup 與真 caller gates、production UUID ACL／五表未核實細節仍開放；不得為通過 staging 而解鎖或假造 production 相容性。
- Phase 1/2/3 為 synthetic-only drafts，歷史身份 mapping、currency 認定、私人文件與匯入完整範圍仍須原規格及對應產品驗收。
- psql loader 逐檔 commit，非整批原子；失敗維持 API OFF／安全前綴，依 reset/recovery 操作。Reset 不刪 managed Auth、Storage 或 R2 bytes；完整服務重建仍是 owner 工作。

## 本次整合檔案清單

以下列出補丁與手動整合範圍，共 82 檔（含 generated snapshots／manifests）。其他原先未提交檔案保持原有工作，未算成本次成果。

- `docs/hotfix/HOTFIX_1_0_DEPLOYMENT.md`
- `docs/hotfix/HOTFIX_1_0_RUNBOOK.md`
- `docs/ops/MEDIA_BACKUP_RUNBOOK.md`
- `docs/ops/STAGING_ACCEPTANCE_MATRIX.md`
- `docs/ops/STAGING_ENVIRONMENT_MATRIX.md`
- `docs/ops/STAGING_IMPLEMENTATION_REPORT.md`
- `docs/ops/STAGING_RESET_AND_RECOVERY.md`
- `docs/ops/STAGING_SETUP_RUNBOOK.md`
- `docs/reports/BACKUP_CLI_AUDIT_20261225.md`
- `docs/reports/OWNER_ACTIONS_20261225.md`
- `lib/env/deploy.mjs`
- `lib/env/deploy.test.ts`
- `lib/env/index.ts`
- `lib/env/url.mjs`
- `package.json`
- `scripts/backup/capacity-plan.mjs`
- `scripts/backup/cleanup-plan.mjs`
- `scripts/backup/cli-options.mjs`
- `scripts/backup/common.mjs`
- `scripts/backup/config-cli.mjs`
- `scripts/backup/db-public-backup.sh`
- `scripts/backup/docs-cli.test.ts`
- `scripts/backup/dump-inspect.mjs`
- `scripts/backup/manifest.mjs`
- `scripts/backup/media-archive.mjs`
- `scripts/backup/media-flow.mjs`
- `scripts/backup/offsite-list.mjs`
- `scripts/backup/operator-options.mjs`
- `scripts/backup/preflight.mjs`
- `scripts/backup/r2-credentials.mjs`
- `scripts/backup/r2-download.mjs`
- `scripts/backup/r2-inventory.mjs`
- `scripts/backup/reconcile.mjs`
- `scripts/backup/reconcile.sh`
- `scripts/backup/reconcile.test.ts`
- `scripts/backup/restore-drill.sh`
- `scripts/backup/storage-backup.mjs`
- `scripts/backup/verify.mjs`
- `scripts/dev/staging-env-check.mjs`
- `scripts/dev/staging-env-check.test.mjs`
- `scripts/dev/verify-deploy-env.mjs`
- `scripts/drill/concurrency-invite.sh`
- `scripts/drill/drill.sh`
- `scripts/drill/runner.mjs`
- `scripts/staging/cli.mjs`
- `scripts/staging/common.mjs`
- `scripts/staging/generate-health.mjs`
- `scripts/staging/generate-layers.mjs`
- `scripts/staging/generate-seed.mjs`
- `scripts/staging/staging-health.mjs`
- `scripts/staging/staging-init.mjs`
- `scripts/staging/staging-reset.mjs`
- `scripts/staging/staging-seed.mjs`
- `scripts/staging/staging.test.ts`
- `supabase/staging/README.md`
- `supabase/staging/health-policy-fingerprints.json`
- `supabase/staging/health.sql`
- `supabase/staging/hotfix_baseline.json`
- `supabase/staging/legacy-acl.sql`
- `supabase/staging/legacy_baseline.json`
- `supabase/staging/prerequisites.sql`
- `supabase/staging/provenance.json`
- `supabase/staging/reset.sql`
- `supabase/staging/seed.sql`
- `supabase/staging/snapshots/20261224000000_baseline_inferred.sql`
- `supabase/staging/snapshots/hotfix/20261225000100_hotfix_rls.rollback.sql`
- `supabase/staging/snapshots/hotfix/20261225000100_hotfix_rls.sql`
- `supabase/staging/snapshots/hotfix/20261225000200_storage_media_policies.rollback.sql`
- `supabase/staging/snapshots/hotfix/20261225000200_storage_media_policies.sql`
- `supabase/staging/snapshots/hotfix/20261225000400_realtime_publication.rollback.sql`
- `supabase/staging/snapshots/hotfix/20261225000400_realtime_publication.sql`
- `supabase/staging/snapshots/hotfix/20261225000500_legacy_anon_policy_cleanup.rollback.sql`
- `supabase/staging/snapshots/hotfix/20261225000500_legacy_anon_policy_cleanup.sql`
- `supabase/staging/snapshots/hotfix/20261225000600_ticket_status_unique.rollback.sql`
- `supabase/staging/snapshots/hotfix/20261225000600_ticket_status_unique.sql`
- `supabase/staging/snapshots/hotfix/realtime_drop_trip_itinerary_only.rollback.sql`
- `supabase/staging/snapshots/hotfix/realtime_drop_trip_itinerary_only.sql`
- `supabase/staging/snapshots/hotfix/storage_media_relock.sql`
- `supabase/staging/upgrade.json`
- `tests/db/bootstrap.mjs`
- `tests/db/staging-bootstrap.mjs`
- `tests/db/staging-layers.test.mjs`
