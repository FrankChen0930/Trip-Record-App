# 上線清單

先由協調者在最終 SHA 跑 `FINAL.md` 的 PG17 全鏈／AI 與全新 p 命令；保留結果。未完成前，不把先前 app-only 演練當作最終通過。

1. **備份**：Owner 私下核對 catalog、Owner Auth UUID、重複票券與舊外幣；完整保存 DB／Auth／roles／ACL／app_*／ai_*、Storage metadata／bytes 與 R2 物件。私有目錄放 repo 外；保留原 DB。依 `DB_UPGRADE.md`、repo `scripts/prod/backup.md` 操作。
2. **維護時段**：關閉舊站寫入／流量；若備份後仍有寫入，停寫後補最後一份一致備份。預留中斷與回復時間。
3. **DB 升級**：用已提交 sealed manifest，依 `DB_UPGRADE.md` 跑 plan → apply → verify，明確給 Owner UUID。失敗保持停寫，修復後用同 manifest 續跑；必要時把備份還原到全新目標，核對後啟動對應舊 App。不要只切回舊 App 或倒跑整串 phase rollback。
4. **Vercel env**：依 `ENV.md` 設原 Supabase／R2／Google／Maps 與 flags；AI 先關。Build command=`npm run verify:deploy-env && npm run build`。核對 Google→Supabase callback、App redirects、私有媒體／R2 CORS；不設 local auth／mock／測試憑證。
5. **部署**：Owner 部署最終 SHA 到原 Vercel。保留維護與回復入口；不需 cloud staging。
6. **Smoke**：用舊成員登入，讀寫舊旅程／行程／候選／共用筆記／住宿／日誌、新增本人帳；看舊帳／照片／封面，確認住宿不重複計帳。無關／撤權帳號不能讀，私人訂位資料不能外洩。通過後開放朋友使用；媒體故障可先復鎖。
7. **啟用 AI**：依 `AI_CONNECT.md` 設 broker 專用 LOGIN、原 Supabase 可接受的 HS256 secret、精確 callbacks；確認相容才開 `app_import.state.enabled`、AI server flags 與公開匯入旗標，公開旗標改動需重建。本人 Google 登入需回同一 OAuth 同意頁。舊旅程可讀候選／Day 1 正式活動，可提候選→App 確認→撤銷；新版草案、投票與私人訂位不開。非凍結名單的後補 participant 仍無舊旅程 AI 寫入權。候選分類只開原 App 的 attraction／accommodation／note（匯入 lodging 對應 accommodation）。
8. **連接 Claude**：custom connector URL=`https://APP_HOST_PLACEHOLDER/api/mcp`，OAuth 選 Automatic registration／DCR；不選 CIMD，不填共用 secret。從實際頁核對完整 callback 再加 allowlist。實測讀取、候選與新旅程四站草案提案→App 本人確認→讀取→撤銷後拒絕。正式 HTTPS／Google／Claude 尚未驗證，見 [Claude 說明](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)。
9. **連接 ChatGPT（未驗證）**：既有 **Sites plugin 沒有任意 App URL／OAuth 設定欄位，保持原樣**，不能宣稱已能操作原 App。若帳號／workspace 有 custom MCP 權限，在 ChatGPT web 的 Plugins → ＋ → Add custom MCP server，URL 填同一 `/api/mcp`、驗證選 OAuth；舊介面則 Settings／Workspace settings → Apps → Create。使用 DCR／PKCE，先核對實際 callback 加 allowlist；建立後在聊天 @ 選新連線，重做讀取／提案／App 確認／撤銷測試。這是另一條原 App 連線，不是改 Sites plugin；若帳號沒有入口，先確認方案／管理權限，不能靠 App env 解鎖。平台相容性與 refresh 行為均待實接，見 [OpenAI 說明](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)。

AI 故障先關 flags，保留已寫資料與 ledger；DB schema rollback 另有資料損失取捨，先備份再做。外部 AI 尚未通過時，可先恢復原 App，但不得標示 AI 已可用。
