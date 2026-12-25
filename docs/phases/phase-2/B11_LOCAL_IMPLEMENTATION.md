# B11 住宿提醒與分房分攤（2026-12-26）

本輪只實作 B11。未提交、推送、啟動 Docker、讀取實際 `.env*`／憑證或操作遠端服務。

- 追加 `supabase/phase4/20261226000500_lodging_allocation.sql` 與 matching rollback；
  不修改既有 phase4 SQL。原 upgrade manifest 的 28 筆 forward entries（含 digest）
  完整保留，只追加一筆；原 rollback entries 為新清單完整後綴。
  沿用既有 phase4 排序、strict-prefix upgrade 工具，不 reset／reseed。
  重新產生 manifests／provenance 及 B/C policy fingerprints（fingerprint 內容未變）。
- `lodging_stays.rooms` 保存房名、房型、同一住宿幣別的各房總價及入住成員。
  `app_save_lodging` 鎖旅程，驗證 operations fence、當前有效資格、旅程角色、
  writable lifecycle、住宿版本與成員。沿用原 booking RPC，一個交易更新住宿、
  成員、timeline reference 與分房；版本沿用既有 trigger，回傳最後版本。
  新欄位無客戶端寫入 grant；新函式明確撤銷預設 EXECUTE，僅公開 RPC 授權 authenticated。
- 非空分房要求每位住宿成員恰好分到一間房，成員不得重複或跨旅程，
  房價為非負整數最小貨幣單位，合計必須等於住宿總價。
  Deferred constraint triggers 也阻擋舊 RPC／REST 造成不一致。
- 旅行票夾依成員及當地日期列出空缺、重疊、換宿與行李寄放提醒。
  入住日包含、退房日不計一晚；不同小組住不同飯店不算重疊。
  提醒不阻擋夜車、紅眼航班等例外。未知旅程日期不推測晚數。
- 不分房時預設全體住宿成員平分；分房時各房成員平分房價，沿用 money domain
  的最小貨幣單位及穩定餘數分配。顯示各房及個人金額，保存後可再次編輯。
  此為訂單分攤預覽，不自動建立支出；付款與確認入帳沿用既有流程。
- `NEXT_PUBLIC_FEATURE_LODGING_ALLOCATION` 預設 off，local layer C 與
  phase1-management mock server 開啟。API 使用既有 session mutation／query invalidation hooks。
- rollback 停用新 RPC，保留分房、約束及既有住宿資料；搭配關閉 flag。
  重套 migration 可重新開啟功能。

## 實際驗證

| 命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx eslint .` | exit 0；0 errors、5 個既有圖片 warnings |
| `npm test` | exit 0；80 個測試檔 passed、0 failed |
| 全部 DB 檔案逐檔 `node --test --test-isolation=none`，`xargs -P 3` | exit 0；25 檔、237 passed、0 failed、0 skipped |
| B11 PGlite 定向測試 | 4 passed、0 failed |
| `npm run test:scripts` | exit 1；150 passed、13 failed、0 skipped，共 163 項 |
| manifest generator、B/C policy generator | exit 0 |
| local `feature-b11` 的 `--list` | exit 0；1 test／1 file |
| local `features` 的 `--list` | exit 0；5 tests／5 files |
| manifest prefix／rollback suffix 比對、`git diff --check` | exit 0 |

PGlite 包含兩筆多晚住宿合計四晚、正確分房、無分房預設、非法 JSON／金額／成員、
舊寫入路徑約束、stale version 原子拒絕、outsider、其他圈、one-off 本旅程正向與
跨旅程拒絕、已撤銷／停權、anon、封存、EXECUTE ACL、重套與保留資料的 rollback。
model 測試另涵蓋閏日、退房邊界、分組、重疊／缺住宿及最小貨幣單位餘數。

scripts 的 13 個失敗與既有 subprocess／CLI 輸出斷言相同：backup preflight-errors、
reconcile、recovery；demo mock；dev currency-isolation、e2e-ports、e2e-servers（2 項）、
isolation（2 項）、staging-env-check；import validate-import；local verify。
獨立執行 `spawnSync(process.execPath, ['-e', 'console.log(123)'])` 重現
`error.code=EPERM`、`status=0`、stdout 及 stderr 均 0 bytes。
沒有放寬權限或修改這些斷言；已更新 migration 追加數量及 features suite 清單預期。

## 交給協調者的驗收

- Mock：`tests/e2e/feature-b11.spec.ts`，phase1-management project。
- 真本機：`tests/local/feature-b11.spec.ts`，`LOCAL_LAYER=c`、`LOCAL_SUITE=feature-b11`；
  亦納入 `LOCAL_SUITE=features`。共用 UI flow 建立兩筆住宿、驗證錯誤分房、總價不符、
  空缺／重疊／換宿、編輯、reload 與 re-login 持久化。真本機另驗證 DB 資料及同行者登入讀取。
- 本輪未執行瀏覽器 e2e、真實 Supabase 追加升級或真實持久化測試；依指示由協調者執行。
  PGlite 與離線測試清單不能取代真實 stack 驗收。
