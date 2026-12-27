# PGlite 原始 A/B 證據

引擎為安裝的 @electric-sql/pglite 0.6.4 所用 PostgreSQL WASM，**不是 PG17 實測**。最終 targeted 命令：

```bash
node --experimental-strip-types --test --test-isolation=none tests/db/import-read-ab.test.mjs tests/db/import-read-ab-concurrency.test.mjs
```

exit 0，9 pass／0 fail／0 skipped；記錄 `/tmp/p4b-ab-final.log`。下列完整保留最終一次 A/B/A/B 的全部 24 筆計時與 12 筆獨立 plan 結果，沒有挑最快樣本。時序為 A0、B1、A2、B3；每一格先做不計時完整 oracle 比對及暖機，再只量下一次完整 read query。DDL、role／JWT setup、比較斷言、EXPLAIN 不在計時內。測試期間也有完整 DB 回歸收尾，不把 wall time 當隔離主機基準。

actor 1 為主辦人，2 為旅伴；ms 含 Node query round-trip 與 JSON 解析。只有兩筆／版本／角色，不能推論 PG17 或 browser 加速比。候選 plan roots 的 buffers 另一次 EXPLAIN 取得，不與 timing 列混用。shared-read 都為零，只說這次 PGlite 計數如此，不推定真磁碟行為。

| 筆數 | 角色 | A 兩筆 ms | B 兩筆 ms | 候選 scans A→B | 處理列 A→B | shared-hit A→B |
| --- | --- | --- | --- | --- | --- | --- |
| 5 | 主辦人 | 16.408／13.375 | 12.642／16.908 | 2→1 | 10→5 | 304→152 |
| 5 | 旅伴 | 11.652／12.418 | 9.003／8.805 | 2→1 | 10→5 | 394→197 |
| 50 | 主辦人 | 70.066／65.832 | 47.226／43.892 | 2→1 | 100→50 | 3012→1506 |
| 50 | 旅伴 | 71.626／75.901 | 58.386／43.229 | 2→1 | 100→50 | 3912→1956 |
| 200 | 主辦人 | 460.243／213.942 | 175.330／187.899 | 2→1 | 400→200 | 12040→6020 |
| 200 | 旅伴 | 388.530／344.686 | 260.837／164.987 | 2→1 | 400→200 | 15640→7820 |

```csv
engine,size,actor,phase,variant,iteration,ms,candidate_scans,candidate_rows,shared_hit_blocks,shared_read_blocks
PGlite,5,1,timing,A,0,16.408,,,,
PGlite,5,2,timing,A,0,11.652,,,,
PGlite,5,1,timing,B,1,12.642,,,,
PGlite,5,2,timing,B,1,9.003,,,,
PGlite,5,1,timing,A,2,13.375,,,,
PGlite,5,2,timing,A,2,12.418,,,,
PGlite,5,1,timing,B,3,16.908,,,,
PGlite,5,2,timing,B,3,8.805,,,,
PGlite,5,1,candidate_plan,A,,,2,10,304,0
PGlite,5,2,candidate_plan,A,,,2,10,394,0
PGlite,5,1,candidate_plan,B,,,1,5,152,0
PGlite,5,2,candidate_plan,B,,,1,5,197,0
PGlite,50,1,timing,A,0,70.066,,,,
PGlite,50,2,timing,A,0,71.626,,,,
PGlite,50,1,timing,B,1,47.226,,,,
PGlite,50,2,timing,B,1,58.386,,,,
PGlite,50,1,timing,A,2,65.832,,,,
PGlite,50,2,timing,A,2,75.901,,,,
PGlite,50,1,timing,B,3,43.892,,,,
PGlite,50,2,timing,B,3,43.229,,,,
PGlite,50,1,candidate_plan,A,,,2,100,3012,0
PGlite,50,2,candidate_plan,A,,,2,100,3912,0
PGlite,50,1,candidate_plan,B,,,1,50,1506,0
PGlite,50,2,candidate_plan,B,,,1,50,1956,0
PGlite,200,1,timing,A,0,460.243,,,,
PGlite,200,2,timing,A,0,388.530,,,,
PGlite,200,1,timing,B,1,175.330,,,,
PGlite,200,2,timing,B,1,260.837,,,,
PGlite,200,1,timing,A,2,213.942,,,,
PGlite,200,2,timing,A,2,344.686,,,,
PGlite,200,1,timing,B,3,187.899,,,,
PGlite,200,2,timing,B,3,164.987,,,,
PGlite,200,1,candidate_plan,A,,,2,400,12040,0
PGlite,200,2,candidate_plan,A,,,2,400,15640,0
PGlite,200,1,candidate_plan,B,,,1,200,6020,0
PGlite,200,2,candidate_plan,B,,,1,200,7820,0
```

第一個開發驗證 `/tmp/p4b-ab-first.log` 的 4 案與單獨並行檔 1 案也曾通過；最終以這份 9 案為準，不加總重疊覆蓋。全套 test:db 另有 263/263，含這 9 案，但其餘既有案例不宣稱都使用 B。第一次與最後一次 plan 數一致；沒有對 PGlite permission functions 做插樁，helper-call 次數留待 PG17 auto_explain。
