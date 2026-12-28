# 主線 A 交付結果

程式基底為 007241b，核心提交 d8dbb24、測試／工具提交 3d6f217，工作樹 wt/p4c1-read。這輪新增預設關閉的 list_trips Next route、持久 client／grant／hashed token schema、經 App 真 session 驗證的 consent／revoke 內部服務，以及 broker 查授權 → 短效 authenticated 使用者 JWT → 原 App caller 授權的 resolver。未修改任何既有 SQL、App RLS／roles 權限、日常 manifest、寫入程式或 scripts/ai-gateway。

App 操作由 service API 與 test driver 驗證，尚無 consent UI。這是可供本機驗證與後續 staging 審查的實作，不是已完成供應商 OAuth／公開外部測試。

## 證據分層

| 層次 | 內容 |
| --- | --- |
| unit | 預設停用、requestId／no-store；issuer claims、60 秒期限與缺設定／不安全連線拒絕 |
| PGlite | 真 SQL／RLS：本人同意、跨帳號不可讀／撤／冒名新增、操作 scope 固定、broker 無 App 讀取與新增權、單連線撤銷、token／grant 到期、停用 trusted client、dump 後新引擎仍保留 grant、精確 rollback 與既有函式／ACL／policy 不變 |
| loopback HTTP | 同一 deployable handler，ephemeral 127.0.0.1，測試 Auth／issuer／PostgREST adapter；先限制 grant 再分頁、欄位白名單、即時改名、handler 重建、SDK 第二 grant、其他操作／未知欄位／錯 Host／Origin 拒絕、成員停權與回傳前撤銷拒絕 |
| 靜態部署邊界 | TypeScript 發出後的 route import graph 不含 scripts／tests、舊 runner、fixture／admin／reset、測試登入／issuer、App human adapter；沒有 mock fallback |
| 真 p | 未執行。提供不安裝 4B.2 的全新 p 指令，測真 Auth、受限 broker LOGIN、短效使用者 JWT／PostgREST、真正 handler 子程序重啟與獨立 HTTP／本機 SDK |
| 公開 HTTPS／OAuth／Sites／Claude | 未執行，也沒有主機／URL。真 App MCP 維持 MCP_GRANT_REQUIRED，外部寫入維持關閉 |

檢查均 exit 0：npm run typecheck；變更檔 ESLint 0 errors／warnings；npm test 819 pass；npm run test:scripts 279 pass；env -u DB_TEST_URL npm run test:db 為 PGlite 282 pass。三套皆 0 fail／skipped／cancelled。最後 issuer key／broker 設定與子程序清理補強後，另跑新六項測試，6 pass／0 fail；完整命令、退出碼與原始 log 保存在 owner handoff 的 READ_CHECKS.json／READ_RESULT.md。不借前輪 817／276／281 作本輪結果。

新增 Host 測試曾回 200，原因是 Node fetch 沒有將覆寫的 Host 送出；改用 node:http.request 送實際 header，保留應回 403 的斷言，針對性及 scripts 全套重跑通過。早期 typecheck 的 RPC 型別 union、ACL 測試比對誤認 authenticated 的 EXECUTE 為 PUBLIC，以及靜態圖把 type-only 匯入算成執行路徑，也已修正並重驗。沒有弱化既有測試、刪測試或調整 8 秒限制。

Git index 位於共用 worktree metadata；一般沙箱第一次 git add 回 EROFS，自動審查後僅允許本工作樹明確檔案的 add／commit。測試沒有 EPERM／EROFS 阻擋。日常預設不啟用 route。正式 bundle／瀏覽器／PG17／Supabase 真 Auth 與外部供應商均尚未驗。

## 實作限制與下一步

最先要做的是 coordinator 依 [命令](COORDINATOR_COMMANDS.md) 執行這輪新 p 驗收。通過後仍要本人核准 [staging 包](STAGING.md) 的隔離測試主機與測試 DB、secret 保管、可信 App consent／revoke UI、外部逐使用者 credential store，以及供應商實際 OAuth 參數與 callback。沒有這些接線，不得把 bearer 測試當供應商登入，也不得讓平台帳號切換後沿用前人的 credential。

broker 與 JWT issuer 的設定只保留在 server；issuer 支援 legacy HS256，不能把其他專案密鑰或 foreign provider token 代入。沒有 refresh／交換端點，也沒有真 MCP route。稽核保存與對外流量／並行限流需在外部試用前審查平台設定；現有防護只有 body／頁數／SQL timeout／最小 scope，不宣稱已有完整生產營運保護。

pg 8.23.1 僅從既有 devDependency 移到 runtime dependency，lock 保留原版本／integrity；未執行 npm install，未新增套件。沒有執行 build。尚未實際驗部署平台的 Node pg 封裝、TLS 與 TCP 連線；staging 必須另驗 deployable bundle。

主線 B 的草案／三函式權限由其他工作樹交付，不在本輪驗收範圍。這輪沒有修改它的目錄或寫入程式，也沒有動其他工作樹、3000、B/C、外部服務或模型。
