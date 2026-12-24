# ADR-0006：試算表解析器使用官方 SheetJS 0.20.3

- 日期：2026-12-24
- 狀態：Accepted／Implemented；使用者核准 Phase 1.1 的技術選型範圍
- 對應：A01、P1-5；[批次報告](../phases/phase-1/BATCH_1_1_HEALTH.md)

## 決策與依據

將 npm registry 的 `xlsx@0.18.5` 改為固定官方 tarball：
`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`。保留套件名稱 `xlsx`、瀏覽器按需 `import('xlsx')`、第一張工作表、既有橫／縱格式及預覽後確認匯入流程。

本輪實際讀取 [官方版本清單](https://cdn.sheetjs.com/xlsx.lst)，最新列為 **0.20.3**；[官方 CDN 說明](https://cdn.sheetjs.com/xlsx/) 指出 0.18.6 起 Node 套件改在該 CDN 發布。驗證 tarball HTTP 200 並實際 npm install；package-lock 保存固定 URL 與 SHA-512 integrity。沒有使用浮動的 `latest` URL，也沒有在瀏覽器執行 CDN script。這是核准的官方來源例外，其餘套件只走 npm registry。

舊版本的 prototype pollution（GHSA-4r6h-8v6p-xvw6）與 ReDoS（GHSA-5pgg-2g8v-p4x9）會接觸使用者選取的試算表，屬可達的瀏覽器解析面。升級後 production/full npm audit 皆無公告；tarball 套件的 audit 涵蓋不等同 registry 的逐版保證，另以公告受影響範圍 `<0.19.3`、`<0.20.2` 核對 **0.20.3 在範圍外**。

## 評估選項

| 選項 | 相容與成本 | 決定 |
|---|---|---|
| 官方 SheetJS 0.20.3 | 沿用 `read`、`sheet_to_json`、型別及動態載入；支援 `.xlsx`、舊 BIFF `.xls`、`.csv`；不增加執行期依賴 | 採用，解析／匯入風險最小 |
| ExcelJS 4.4.0 | registry description 說明 XLSX／CSV；沒有對等 BIFF `.xls` reader。引入 zip、串流、CSV 等依賴，需重寫解析與另補 `.xls` | 不採用，不符合三格式保留要求 |
| read-excel-file 9.3.32 + PapaParse 5.7.2 | 前者讀 `.xlsx`、後者讀 `.csv`；仍缺 `.xls`，需維護兩種不同 API、時間／型別轉換 | 不採用 |

替代套件版本與能力以本輪 `npm view` registry metadata（ExcelJS description、read-excel-file README）為依據；沒有下載外站文件，也沒有以套件存在宣稱實際替代實作已驗證。

## 實作與驗證

- `components/SpreadsheetImport.tsx` 的所有 explicit-any 改成 `SheetCell` 聯集、`ParsedRow` 與 `unknown` catch；純解析搬到 `features/itinerary/spreadsheet.ts`。
- 四個純函式／解析測試：三種格式寫出合成檔再讀回，包含繁中內容、日期、時間、交通、備註；橫向格式另驗 Excel 序列時間。產生的二進位資料只在記憶體。
- Browser mock 各桌面／Pixel／iPhone 專案驗證 CSV、XLSX、XLS 預覽，並確認按下確認前沒有 itinerary POST。不是正式 DB 寫入或真機驗證。
- 實際命令與結果見批次報告；沒有改變原有日期／交通預設或直接匯入路徑。

## 風險與回復

官方 tarball 可用性影響冷安裝；lockfile integrity 固定內容，但不能取代上游持續維護或對大型惡意檔案的資源限制。Web Worker／大小上限不在本批範圍。日後更新須重查官方清單、公告與三格式回歸。

如需回復，整體回復這批 package.json／lockfile／解析器程式，再用 npm ci 還原本機相依；不得只換 lockfile，也不得重新公開使用有已知公告的舊解析器。沒有資料遷移可回復，正式部署另需授權。
