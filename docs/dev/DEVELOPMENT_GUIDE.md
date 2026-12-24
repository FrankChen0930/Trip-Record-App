# 開發指南

更新：2026-12-24。使用 WSL checkout `/home/frank/projects/travel-record-project/my-trip-app`。先讀 [環境隔離契約](ENVIRONMENTS.md)，不要把舊本機操作當成安全的 dev 環境。

## WSL 與依賴

在 WSL 內安裝依賴，不沿用 Windows `node_modules` 或 `.next`。目前本機 Node 24.19、npm 11.17，package 尚未固定 engines；正式 runtime 未確認。新環境以 lockfile 執行 `npm ci`；本次文件工作沒有重新安裝。

不得讀取、列印、複製或載入既有 `.env.local`／其他真實 `.env*`。範例檔是名稱與合成 placeholder，不是正式設定。複製 repo 不會搬移遠端 DB、R2、Auth redirects 或 CORS。

```bash
npm ci
npm run typecheck
npm test
npm run test:db
npm run test:scripts
npm run dev:isolated
```

`dev:isolated` 使用 `with-isolated-env.mjs` 覆寫 catalog 中所有環境變數、丟棄繼承 credentials／preloader，將 DB／API 限在 loopback。它不讀真實 dotenv；Next child 仍可能自行讀 `.env.local`，已明確設定的 process env 優先。它是 credential isolation，並非 network sandbox；OSM／OSRM 等公開網路仍可能被呼叫。

不要用裸 `npm run dev`／`npm run build` 作本機實驗，Next 會自動載入 dotenv。APP_ENV 或 NODE_ENV 單獨設定不足以隔離。隔離 build 的參考指令如下，可能下載 Google Fonts：

```bash
node scripts/dev/with-isolated-env.mjs -- npm run build
npm run lint
```

## DB 與 Docker

Docker 尚未安裝，本機 Supabase 未啟動；`psql`／`pg_dump` 也尚缺。以下 setup 只檢查狀態，目前預期回報 BLOCKED，不安裝、不啟動服務：

```bash
bash scripts/setup/local-setup.sh
bash scripts/setup/test-setup.sh
```

Supabase CLI 3.8.0 使用 `supabase/config.jsonc`；勿另建競爭的 config.toml。本機 Postgres 17 是本機選擇，正式 major 未知。待人工安裝 Docker 與配對 client 後，依 [ENVIRONMENTS](ENVIRONMENTS.md) 的 guard/reset/seed 流程執行；不得 link／push 遠端或套用 p2b。local Auth 真正可用的 local-only key 仍需經審查的 launcher；placeholder 不能登入。

PGlite 的 `test:db` 可離線執行，只驗 inferred schema／合成關聯，不模擬完整 Supabase 或授權。資料案例見 [SEED_DATA](SEED_DATA.md)。

## Playwright

```bash
npm run test:e2e
npm run test:e2e:local
npm run test:e2e:clean
```

Chromium 所需 user-space libs 路徑：`/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu`；`playwright.config.ts` 於啟動 browser 設定 `LD_LIBRARY_PATH`。不要因此使用 sudo 或重新安裝系統套件。

Mock harness 從無真實 dotenv 的暫存 snapshot 啟動 Next，攔截 browser／server 外部請求。Pixel 7 與 iPhone 14 都是 Chromium emulation，不是實機或 WebKit。本機 Supabase layer 目前 9 cases 全部 skip，不能算通過。指令與範圍詳見 [Testing guide](../testing/TESTING_GUIDE.md)。

## 結果與工作限制

依 Phase 0 facts：typecheck PASS；unit 73/73、DB 8/8、scripts 17/17；隔離 build PASS。全 repo lint 170 problems（71 errors／99 warnings）未改善；production audit 9 項未改善。Mock E2E：49 pass、13 expected failures、4 skipped、0 unexpected failures。[Progress](../phases/PROGRESS.md) 與 [Baseline results](../testing/BASELINE_RESULTS.md) 記錄限制；本文件未重新執行產品測試。

此 checkout 僅允許一位 writer。不可自動 commit／push／merge／deploy、操作正式資料或縮圖回填。日誌、測試 artifacts 與備份均須有上限；WSL vhdx 在 Windows D:，D: 可用空間低於 50 GB 時停止大量寫入（工具採 50 GiB 保留門檻）。
