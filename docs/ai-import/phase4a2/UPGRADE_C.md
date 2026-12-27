# 日常 C 升級與回復清單

**NOT executed／本輪未執行，尚未取得日常 C 升級授權。** 本文件供擁有者後續決定；p 演練、離線測試及上輪 reviewed SQL 審查都不等於 C 授權。目前 C、3000 與主要試用 checkout 均不得操作。以下每格由未來獲授權的操作者填時間、SHA、結果；缺一項即停止切換。

## 授權及版本

- [ ] 擁有者明確授權本次 C 維護時段、允許的短暫停寫及回復責任人。先確認另一位使用者沒有待確認預覽；維持既有重新授權、版本檢查與撤銷保護。
- [ ] 先讀本輪協調者 RESULT／效能矩陣、SQL_COVERAGE 及 p 重啟演練輸出；真 PG／真 p 尚未回填時，不把離線 PASS 當作驗收完成。未解的 57014、授權／私人資料／rollback 漂移應暫緩。
- [ ] 記錄現行 C 專案 `trip-record-local-c`、API 55521、DB 55522、既有 App 埠／checkout／SHA。只核對身份，不改指向；拒絕 B／p／遠端或不符的容器綁定。
- [ ] Windows D 保留原 60 GiB 啟動門檻，另估備份及回復尖峰；備份不足就停止，不刪既有 volume、備份或降低門檻。
- [ ] 核對 `supabase/phase4a1/perf-only.json`：apply SHA-256 `a7555fb7ab31d2c7cd57523f3ff08321a6be2398959edbc65fbcbaf3e283f435`；rollback SHA-256 `d9c3930f0a88f31dc0a54f1e0a7b7a3fc27e826183bfd56fbfac321bf08c36ff`。不使用 277047e，不編輯 SQL，不加入一般啟動／upgrade manifest。

## 本機備份與回復準備

- [ ] 在 repo 外建立擁有者專用、0700 的本機備份目錄；備份僅本機、加密、0600，不加入 Git、handoff 或公開 log。先檢查加密工具及可用空間，不臨時安裝套件。
- [ ] 暫停應用層寫入後，以**精確 C 容器**的既有本機管理員作一致性 logical backup。必須包含 `public`、`app_import`、Auth、原角色／ACL／role settings，尤其收據、changes、sources、previews；只備份 public 會漏收據。另保存加密的本機設定及 Storage 檔案／清冊，不擷取外部 R2 或遠端。憑證只交給擁有者既有私密流程，不顯示於 argv、終端、文件或 log。
- [ ] 操作者可沿既有私人備份流程執行 `pg_dump -Fc`（完整本機 postgres DB）與 `pg_dumpall --globals-only`，直接串流加密；啟用 pipefail，兩端皆成功才接受。不直接輸出 dump／globals。記錄加密檔的 SHA-256、bytes、時間與工具版本。既有 db-public-backup 工具不能單獨滿足 app_import／Auth／globals 的保存需求。
- [ ] 在另一個可丟棄、隔離的本機 restore 目標驗證解密、TOC、還原、角色／ACL、收據可見及安全撤銷，確認能用；不在 C 上試還原，不在 3000 開測試服務。備份存在不等於已驗證可回復。
- [ ] 從 C 保存 `pg_get_functiondef`、md5(prosrc)、函式定義 md5、proowner／owner、prosecdef、proconfig、proacl；另存相關 helpers 的相同摘要。資料列只保存私密備份；公開紀錄只列 digest／counts。
- [ ] 核對 C 原版 prosrc=`93ce45a531e0350117550e503aef3a17`、owner=`app_import_adapter`、NOLOGIN／NOSUPERUSER／NOBYPASSRLS／NOINHERIT、SECURITY DEFINER、固定空 search_path。authenticated 可執行，anon／PUBLIC 不可執行，timeout 仍 8s。未知版本／ACL 漂移就停止，不重述 grants 掩蓋差異。

## 套用與驗收

- [ ] **先補上經審查的 C 操作入口，再另取執行授權。** 本輪工具 `perf-sql.mjs`／`rehearse-upgrade.mjs` 嚴格只接受 p，不能把 `--layer p` 改成 c、繞過 guard 或複用 p 的 original.json。C 入口應沿用 `perfTransaction` 的 apply／rollback guards，使用 C 當場擷取的 baseline，在 COMMIT 前比對原有 ACL、owner、search_path、secdef 及全部 helper。它目前尚未實作／執行。
- [ ] 由該入口只套 reviewed SQL 的單一函式替換；保留逐列 RLS、guard、權限、RPC 契約及現有 App 功能。先前備份不取代交易內的漂移檢查。
- [ ] 套用後核對 prosrc=`e47f7a2468fab08224dcfaf302bad3af`；owner、角色屬性、SECURITY DEFINER、空 search_path、ACL 與 baseline 完全相同，其他 helper definition／metadata 不變。確認 PostgREST schema cache 已重載。
- [ ] 使用本人授權的旅程分別以 organizer／member 讀取；記錄候選排序、版本、本人來源可見、他人私人內容不外露、零元／未知成本與幣別，公開只列通過／差異數。不可把 p 的 seed／測試帳號塞入日常 C。
- [ ] 人工貼入對話預覽初始 0 勾選；預覽前後候選／投票／正式行程 digest 不變。本人選 3 筆確認，只增 3，刷新／重送不增；舊 JSON 選檔及既有來源、版本失效／撤權拒絕正常。這些寫入僅在擁有者另授權的日常測試旅程進行。
- [ ] 既有收據仍可見，對已授權且可寫的收據用 rollback dry-run 驗安全撤銷結果；保留 voted／edited_later／private_notes_by_others／placed 原因，不真正提交撤銷日常資料。
- [ ] 擁有者授權後才安排 C 重啟驗持久化；重啟前後函式指紋／ACL／資料及收據 digest 相同。回復前後都保留去識別證據。

## 何時與如何回復

- [ ] 發現資料／權限／私人內容不符、8s timeout、未釐清的重送／撤銷錯誤或持續劣化，停止新增確認，保存差異及錯誤碼。不得提高 timeout、取消重新授權、版本或 undo 檢查。
- [ ] 只透過上述 C 入口執行 reviewed rollback；要求目前為已知 reviewed 指紋、權限未漂移，並在同一交易 COMMIT 前與 C 原始 baseline 比完整函式定義及 metadata。**不回復整個舊 DB 來回滾這個函式**，避免丟掉套用後已合法新增的資料／收據。
- [ ] rollback 後原 prosrc、完整 function definition、owner／ACL／config／secdef 精確回復；其他函式與所有業務資料、收據 digest 不變；重新核對 history／dry-run undo 及 PostgREST 讀取。原版 200 筆曾逾時，回復後慢查詢不是可忽略的成功，但也不能只憑速度判斷函式回復。
- [ ] 若 rollback 因漂移拒絕，保持停寫並交擁有者處理，不改 hash／ACL 硬套。只有日常資料確有損壞且另獲授權時，才進入已驗證的加密備份災難回復流程。

## 觀察紀錄

記錄各次 preview／confirm_preview／confirm／apply 的成功／57014／其他失敗、首輪／暖機耗時、RPC 次數、候選與收據增量、CPU／記憶體／I/O／等待鎖。區分 HTTP、畫面等待、SQL；不重複加總巢狀耗時。保留每輪與所有失敗，不只報最後一輪。未來解除停寫、結束維護及保留／清除本次私密備份，均由擁有者決定。
