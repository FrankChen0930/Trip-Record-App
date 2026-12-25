# Human decision log

更新：2026-12-24。僅記已確認方向與仍 OPEN 的選擇，不把研究建議視為使用者決定。歷史決策不等於現在已核准執行遠端操作。

## 已決定

| 日期 | 決定 | 來源／影響 |
|---|---|---|
| 2026-11-29 | 暫時維持 R2 的 r2.dev 公開 URL | 歷史使用者決定，Audit §10.4 記錄；照片隱私風險 P1-8 仍需後續確認，不代表已規劃 private media |
| 2026-11-30 | Google 為主要登入、Email Magic Link 保留；本次不開 RLS，P2b on hold | STATUS dated entry；舊 PIN／localStorage bridge 仍存在，不能宣稱已隔離 |
| 2026-12-24 | Codex 處理大量實作工作，Claude Code 協調與 review，Ruflo 作記憶／路由 | AGENTS／CLAUDE 與 audit；必須實際 codex exec 與 exit／diff／checks，single writer |
| 2026-12-24 | 供多個朋友圈私用；沒有公開註冊、商業化目標；朋友圈／旅程隔離、朋友共規劃 | 本輪使用者確認；安全實作尚未完成 |
| 2026-12-24 | 保留 UI／互動，只做局部調整；沿用 Next.js／React／TS／Supabase／R2／Vercel，免費方案優先，不重寫 | [ADR-0001](../adr/ADR-0001-keep-current-stack.md) |
| 2026-12-24 | AI 協助行前研究、資料輸入與初始日程；使用者在 app 內微調 | 未來方向含 Remote MCP、JSON、Place／來源、多國／多幣別、交通／航班／住宿、maps／offline／備份／協作；詳細設計另議 |
| 2026-12-24 | 採 Phase 0–6 順序；2027 年 1 月中旬韓國行作首次實際驗證 | [Roadmap](../roadmap/ROADMAP.md)；各期設計待使用者與 ChatGPT 確認，不承諾全部行前完成 |
| 2026-12-24 | Phase 0 採 local Supabase（Docker pending）＋PGlite＋mock E2E，inferred baseline／legacy 分離，private／encrypted／capacity-guarded backups | Accepted [ADR index](../adr/README.md)；工具就緒不等於 live 備份或還原已完成 |

## OPEN：產品與設計

來源為 repo 外 [AI handoff §15](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_AI_HANDOFF.md) 與 Phase 0 facts。已確定「要隔離、要備份、多幣別／離線／Place 等未來方向」；以下是尚未決定的行前優先序與具體做法。

| 決策題目 | 待確認內容 |
|---|---|
| 安全與敏感資料 | 出發前安全驗收門檻？是否允許儲存護照／訂位等敏感資料？admin／無群組旅程／跨圈成員、登入與既有綁定如何處理？ |
| 備份與 recovery | 執行時間、專用 read-only credentials、Auth 備份範圍、還原演練、保留期限與異地副本；是否需升級備份／PITR 方案？ |
| 韓國記帳 | 先約定單一幣別，或行前完成 KRW／TWD／FX？歷史帳務與成員文字鍵如何處理？ |
| 離線與 maps | 行前先匯出／截圖備援，或完成離線唯讀？NAVER／Kakao 使用連結或更深整合？韓文名稱與地址如何保存？ |
| 照片隱私 | r2.dev 暫留到何時？是否改 private media／signed delivery？ |
| MCP 時程與授權 | 出發前做或先 CSV／JSON 過渡？帳號是否可自訂 MCP 與 write？OAuth provider、唯讀／寫入、trip grants、撤銷與人工 review？研究指出 ChatGPT 不支持自訂 static API key，不能直接選 PAT 當作已確認方案 |
| 資料模型 | shared Place、來源、餐廳／航班／交通／住宿、多國／時區的最小範圍與遷移方式？ |
| 旅程成員與協作 | 是否改獨立 trip membership／editor／viewer？多人覆寫與歷史帳務名單如何處理？ |
| 品質門檻 | Phase 1 依賴修補、lint、error handling、真機回歸的優先序；Phase 6 實際驗收標準？ |
| Hosting／Preview | ADR-0005 是否採同 app MCP？Preview 資料隔離、Protection、provider callback／CORS、費用與保留策略？ |

## OPEN：Phase 0 人工操作與確認

| 項目 | 待處理／原因 |
|---|---|
| Docker／PostgreSQL client | 選 Docker Desktop WSL integration 或 docker-ce；安裝匹配 server major 的 client，先量測 D: 容量 |
| Credentials 與 backup | 使用者建立 repo 外專用 backup.env 與 passphrase 流程；DB URL、Storage service key、R2 read creds 不交付公開 repo；真實備份未執行 |
| 雲端盤點 | 先前會載入 production credentials 的 inventory 被政策阻擋；待使用者自行執行或另行核准，不讀應用 dotenv 來繞過 |
| Supabase | paused／plan／region／server version、實際 schema／grants／RLS／policies、備份／PITR、Auth providers；成員綁定僅確認聚合狀態，不公開名單 |
| Vercel | plan、Node、Dashboard env 名稱、domains、Fluid、usage、Deployment Protection；production commit 已確認，無需仍列未知 |
| Cloudflare R2 | public access／custom domain、usage、CORS、lifecycle／versioning；Storage covers 也需盤點 |
| Google Cloud | billing、API key 限制／quota、OAuth consent／redirect 與韓國資料品質 |
| ChatGPT | 實際方案、custom MCP 入口、write tools、workspace 權限、callback 與 provider 互通性 |
| 私人設定保存 | 使用者自行將 `.env.local` 存入 password manager；agent 不讀／複製；console 設定與 Ruflo memory 也不在 Git recovery 範圍 |
| 公開 repo 治理 | 是否提交仍 untracked 的 AGENTS／CLAUDE／tooling；是否維持 PUBLIC；安全工作文件與附件的發布範圍 |

任何 OPEN 題目定案時補日期、來源、適用範圍與被取代紀錄。不得把「待確認」改成默認核准。

## 2026-12-24（Phase 0 審查後）

- **Phase 0 PARTIAL 結果已被接受**，改採平行推進：使用者自行處理正式環境登入、Docker、PostgreSQL client 與正式資料備份；Agent 持續進行不依賴正式環境的 Phase 1／2 工作。
- **正式產品規格定案：** [`docs/spec/Trip_Record_Phase_1_2_Spec.md`](../spec/Trip_Record_Phase_1_2_Spec.md)（v1.0，使用者與 ChatGPT 確認）。規格優先於 Phase 0 報告中尚未確認的設計建議；上方 OPEN decisions 中已被規格回答的項目（群組與旅程權限、邀請制、未綁定成員、獨立同行名單、照片私人存取、收藏三種範圍、Owner 遵守一般權限、AI 低影響新增可直接執行、正式行程修改需確認）視為已決定。
- **H2 雲端盤點暫停**：不再執行被 Auto Mode 擋下的指令，`scripts/ops/cloud-inventory.mjs` 保留供日後獨立審查。
- **目前不授權**：讀取 `.env.local`、正式 DB 存取或 migration、修改正式 RLS／grants／Auth、操作正式 R2、修改 repo 可見性、push／merge／deploy、sudo 安裝、產生雲端費用。


## 2026-12-24（Phase 1.1 project health）

- 使用者明確授權本機 A01：lint、定向依賴安全修補、P2-4／P2-5／KI-N1／P2-7、mock 回歸與文件；單一 Codex implementation worker，不自動 commit／push／merge。
- 選定官方 SheetJS CDN 的固定 0.20.3 tarball，保留 XLSX／XLS／CSV；替代方案、風險及可回復性見 [ADR-0006](../adr/ADR-0006-spreadsheet-parser.md)。
- 正式服務、真實 dotenv、SQL／RLS、部署與其他工作包沒有因此取得授權。完成證據見 [Batch 1.1](../phases/phase-1/BATCH_1_1_HEALTH.md)。

## 2026-12-25 — coordinator 核准 Phase 1 batch A

來源：本次 implementation-worker 指派與 [正式規格](../spec/Trip_Record_Phase_1_2_Spec.md) §1.1–1.3、§7.1–7.2。核准本機 `supabase/phase1/` additive SQL／rollback、membership／invitation typed API 與合成測試，不含 UI、production SQL、遠端連線或 Git 提交。平台 Owner 獨立旗標，舊 admin 不升級；group admin 僅 Owner 任命；既有旅程 legacy_group_edit、新旅程 group_shared＋同行共編；不能把整個群組當歷史同行；Owner 平常沒有旅程 bypass。未分離資料採較窄權限，原產品行為不重訂。Owner 標記、6 趟舊主辦人與同行回填屬待確認事實；完整選擇與限制見 [batch A](../phases/phase-1/MEMBERSHIP_INVITATIONS.md)。

## 2026-12-25 — Phase 3 shared ImportService 的本機授權範圍

來源：本次使用者明確指派；沿用正式規格 §6.1 六決策、§6.2 來源、§6.3 權限／模式與 §6.4 共用契約，不改已定產品行為。核准本機服務／MOCK UI（新旗標預設 off）、DRAFT SQL、合成測試與文件；禁止正式環境、真實環境檔、遠端服務及 commit／push／merge／build。另一 worktree 的 server／authz／management／phase1 檔案保持唯讀。DRAFT SQL 本人 memo subset／補空拒絕是現有 schema 與 RLS 的實作限制，並非改成新的產品決策；缺口與結果見 [ImportService](../ai-import/IMPORT_SERVICE.md)。

## 2026-12-25 — Batch 4 指派範圍紀錄

依本次使用者指派，將 B04／B05／A10／K02／K03 的最小實際紀錄、整理／完成／封存／重開、同幣結清及 LOCAL ONLY 合成照片路徑接至既有旗標。起訖時區、整理中及重開原因／版本遵循規格 §2.3；本人確認本人造訪與私人評價遵循 B04／B05，不賦予主辦人代填私人紀錄的權限。本記錄不新增正式啟用／部署／SQL／Git 授權；真本機服務仍待 owner 處理 Docker socket 權限。詳見 [Batch 4 實作與驗證](../phases/phase-2/BATCH4_K02_K03_RECORD_ARCHIVE.md)。
