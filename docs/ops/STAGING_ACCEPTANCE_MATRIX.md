# Staging 驗收矩陣

此表記錄**真 staging 驗收**，目前沒有執行任何雲端案例。本機 tests 不能替代真 OAuth／SDK／Realtime；規格 §2.1、§7.2、§10、§11.1。狀態只填 `Not Tested` 或 `Blocked（原因）`；執行後由 owner 在私有證據中記實際結果，公開只回角色代號、case 名稱、PASS/FAIL/counts。

Production 結構證據僅以 [SCHEMA](../database/SCHEMA.md) 的 owner fingerprints 為準；八表 reconciliation 是本機 RC8 形狀校正。所有表的 defaults／constraints／indexes、Phase 1/2/3 新表與欄位、extension ACL 超出 fingerprint 的細節均為 **production UNVERIFIED**。
**Hotfix 候選必須在 hotfix branch 的 coordinator 核准 SHA 驗收，不能用 phase-1 integration branch。** staging manifest 記錄來源 HEAD 及 dirty SQL hashes；HEAD 本身未包含未提交 reconciliation，不能直接當最終候選。先固定 candidate SHA、source diff／manifest hashes、部署 SHA，任一更動重新評估相應案例。B 是 hotfix；C 是獨立 Phase 1/2/3 drafts 演練，兩者權限預期不可混用。

Actors：O=owner 額外測試帳號（hotfix admin）、A=朋友圈甲 ordinary member、B=朋友圈乙 ordinary member、U=預填 email 未綁定 member、X=已登入但未受邀／未綁定、N=anon。業務名稱、demo UUID、email 皆合成；真 Google identity 只由 owner 私下管理，不入 repo／log。所有負例先有對應可讀的 own 正例，避免 `200 []` 或空 bucket 假證明隔離。

| #／項目 | How（Automated／Manual） | 工具／腳本 | Actor | 預期 | Status | 必留證據 |
|---|---|---|---|---|---|---|
| 01 真 Google OAuth | Manual | 受保護 Preview＋獨立 Google test client；setup §5 | O/A/B/U | 經 staging Supabase callback，回同一精確 Preview `/`；取消與 refresh 正常，未繞過平台保護 | Blocked（owner 尚未建立 staging／test client） | candidate/deploy SHA、角色、步驟、UTC、回跳 host 代號；無 URL hash/code/HAR |
| 02 已綁定登入 | Manual | setup §7.2 claim／member RPC；不同 browser profiles | A/B | 保留固定 member UUID，只取得本人當前有效群組能力；不重複建 member | Not Tested | own 正例、既有 member ID 一致的 boolean、登入前後 counts |
| 03 未綁定首次認領 | Manual | B：verified-email claim RPC；C：指定邀請／管理員確認 | U | B verified Google email 唯一匹配才 claim，競態不能誤綁；C claim 回 INVITATION_REQUIRED，不自動認領（§1.3） | Not Tested | stage、RPC 代號／狀態碼、重跑結果、綁定唯一性；無 email/UID |
| 04 未受邀拒絕 | Manual | setup actor/RPC/API matrix | X | 不可列名冊／旅程／私密內容、不可自己升權／任命管理員／入群 | Not Tested | 每表／RPC／route 負例、SQLSTATE／HTTP、rows count；先檢查正例 |
| 05 anon 拒絕 | Automated＋Manual | `staging-health.mjs` B；setup §7 caller probes | N | public table/column/RPC 無 grants；Storage media=0，寫入拒絕；不能拿 postgres 成功作證 | Not Tested | names-only health 結果、實際 anon HTTP／SQLSTATE、操作別 |
| 06 admin 與 member | Manual | setup §7.1–7.4；hotfix-rls／phase1-membership local tests | O/A | B admin 規則依 hotfix；C 群組 admin／平台 owner 非私人資料 bypass，非同行不能讀私人票夾（§1.1–1.2） | Not Tested | 各 stage／各角色讀寫與管理 RPC 結果、未越權負例 |
| 07 跨朋友圈隔離 | Manual | setup §7 的 own/other probes | A/B | 甲只可讀寫甲允許內容，乙反向亦然；跨 trip FK／move／reference 注入拒絕 | Not Tested | 雙向正負例、scope、rows count、SQLSTATE；不附 rows |
| 08 舊旅程相容性 | Automated＋Manual | staging-layers／baseline／phase1-membership；真 Preview | A/B/U | 歷史 trip IDs、文字 payer/participants、金額與票券快照保留；未知 uploader 不推定；C snapshot 不推成所有歷史同行（§7.2） | Not Tested | migration 前後 counts／總額／hash 比對、未知關係清單代號 |
| 09 票券新增／更新 | Automated＋Manual | B 的 00600；UI／ticket caller probes | A/B | 無虛構 legacy pair UNIQUE；00600 後同 pair 不重複，更新正確、跨旅程拒絕；不以其他 NOT NULL error 當授權成功 | Not Tested | 初次新增／更新／重送／並行結果，pair counts、23505 處理 |
| 10 photo/thumb/video signed URLs | Manual | Preview photos API＋R2 synthetic bytes；setup §6–7 | A/B/X/N | 私人原圖／縮圖／影片僅授權 caller 取得短效 URL，foreign/missing keys 不回；MIME／size／CORS 符合，撤權後拒新簽 | Blocked（尚無 staging bucket/token／真 caller；C media batch B 未完成） | 各媒體類型操作、狀態碼、size/type／到期行為；不記 signed URL/token |
| 11 封面讀取／更新 | Manual | Preview cover API／Storage caller gates | A/B/O/N | own 讀寫正例、foreign 與 hostile reference 拒絕；lockdown 解鎖須 owner 另循 runbook 驗證 | Blocked（Storage caller gates／候選解鎖尚未執行） | metadata/bytes 正反例與清理結果，不留 object URL |
| 12 登出／換帳號隔離 | Automated＋Manual | session/cache unit tests＋真 browser profiles | A→B→N | 快取清除、舊 timer／subscription 停止；離線不可沿用 A 的私人內容（§2.1.6） | Not Tested | 切換順序、畫面摘要、訂閱事件數、重整後結果 |
| 13 Realtime 前後比較 | Manual | urgent drop／00400 SQL、setup Realtime probes | A/B/X，owner catalog | A 僅 itinerary publication，B 移除 app tables；既有連線與重連皆不洩漏 foreign 事件；Data API OFF 不代表 WS 停止 | Blocked（無真 WAL/websocket staging 驗收） | publication 前後 membership／replica identity、各 actor 事件 counts、斷線重連 |
| 14 mobile／desktop／PWA | Manual | 實機 browser／既有 PWA；本次不跑 e2e/build | A/B | 繁中、三主題、BottomTabs、窄寬畫面、離線／更新／安裝基本正常；拒絕有錯誤提示（§8） | Not Tested | 裝置／viewport／theme 代號、操作結果；截圖遮身份，無私密媒體 |
| 15 migration／rollback／reapply | Automated＋Manual | `npm run test:db` staging-layers；operator psql 依 manifest | Operator | A→B→C（含最新 Phase 1 operations／Phase 2／Phase 3 ledger drafts）、B→安全 rollback→B；seed 重跑、reset→重建；Phase 3 交易／重試／安全撤銷另驗 | Not Tested（真 staging；本機分層測試見報告） | manifest／SQL SHA、順序、exit、counts／帳務 invariant、rollback 仍 anon denied |
| 16 core RLS／storage policies／grants | Automated＋Manual | B `staging-health.mjs`、preflight/postcheck、完整 caller matrix | N/X/A/B/O，owner catalog | 13 表 RLS、anon table/column/RPC revoke；完整 policy fingerprint、private buckets、default UUID ACL 正常，unknown policies 不靜默刪（§2.1） | Not Tested | 每表每操作／policy fingerprint 結果、ACL／UUID default 正例、drift 負例 |

## 留證與停止條件

每批記 candidate SHA、layer、manifest hashes、fixture 版本、操作者代號、UTC、case ID、預期／實得、工具 exit 與清理結果。公開報告不放 refs、hosts、emails、憑證、真 UID、SQL rows、簽名連結或完整錯誤訊息。Health CLI 只印 PASS/FAIL＋檔名，細項 counts 由 owner 私有 SQL aggregate 留證。任何負例洩漏、正例失敗或 fingerprint drift：停止該 stage，staging API OFF，媒體先 relock，保留無敏感摘要，不改測試求綠。

本機證據另外記於本次交付報告；`health` 為 B＋seed 專用，不支援 C，不能把 C 的不同 policy 定義改成 health 例外。C 依 Phase 1/2/3 tests 與上述人工矩陣驗收。Phase 2 新欄位／表、五張 fingerprint-only 表的 defaults／約束、正式 extension ACL 與 Supabase services 仍 **UNVERIFIED**。
