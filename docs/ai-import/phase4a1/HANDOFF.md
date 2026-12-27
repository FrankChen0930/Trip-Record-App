# Phase 4A.1 最終交付位置

交付目錄：`/home/frank/trip-record-handoffs/ai-preview-perf/run-20261227-1925/`。

從 `RESULT.md` 開始；`PERF.md`／`perf-summary.csv` 列每尺寸、版本、裝置的首輪與暖機資料，`CORRECTNESS.md` 分開真 PG 與 PGlite，`REVIEW.md`／`SQL/` 保存 reviewed SQL 與 rollback 副本，`CHATGPT.md`／`UI.md` 說明補測與選取行為，`REPRO.md`／`OFFLINE.md` 列命令與檢查，`screenshots/MANIFEST.csv` 列 20 張合成截圖來源與雜湊。原始證據留在交付目錄，repo 不附 raw。

app＋SQL 在 `47c2328..14e8772` 完全相同；本次最終離線檢查採 `14e8772`。後續本提交只新增文件。真庫結果由協調者完成：只在 disposable p 套 reviewed SQL，p 已拆除；獨立 PG17 regression 使用自己的可丟棄 DB。日常 C、3000 與主要試用 checkout 未改動，alpha 試用旅程 7 → 7。

rollback 已驗 exact_original=true、privileges=unchanged。200 筆 read 仍約 1.9–2.1 秒，預覽會讀兩次；手機 RAF 第 2 輪曾在 confirm_preview 出現 1 次 57014 與 4 次斷言失敗，第 3 輪通過仍不能掩蓋波動。暫不建議升級日常 C；正式環境維持 NO-GO，由擁有者決定是否安排隔離 production-build 重驗與後續升級。

本文件工作者沒有操作 Docker、3000、B/C、遠端、其他 checkout，沒有改 app／SQL／套件／環境或讀取憑證。若另授權真庫重驗，精確 LOCAL_SUITE 為 `import`、`ai-candidates`、`ai-chatgpt`、`p-perf`，命令見交付 `REPRO.md`；本輪已完成真庫不需再跑。

最終離線結果：typecheck exit 0；變更檔 ESLint 0 errors／14 非支援檔忽略 warnings；單元 796/796、腳本 205/205、PGlite 252/252，皆 0 failed／0 skipped；隔離 build 17/17；AI mock 桌機與手機各 18/18、phase4a-final 12/12、獨立 JSON 選檔 1/1，額外進階 JSON 貼上 1/1。完整命令及首次額外選檔排隊程序 SIGTERM（0 案）後重跑紀錄在交付 OFFLINE.md；有重疊案例，不相加成覆蓋數。
