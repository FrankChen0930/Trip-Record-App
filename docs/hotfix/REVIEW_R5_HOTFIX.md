# Independent R5 — session continuations (2026-12-25)

本文件處理本輪 independent R5 摘錄的 session continuation／401 recovery／Google-only copy；不是既有 media reference-integrity 的 R5-1 編號。所有變更未 commit、未 push／merge；保留 coordinator 原先 `HOTFIX_1_0_DEPLOYMENT.md` 的未提交修改。

## Disposition

| 摘錄 | 處置 | 回歸證據 |
|---|---|---|
| HIGH：A 刪除等待 autosave 或照片壓縮後，以 B session 接續送請求 | 已實作。每個 action 捕捉 `{ userId, generation }` 與 signal；在 request factory 執行前及完成／拒絕後檢查。`SessionChangedError` 為終止錯誤。相同 user refresh 保留 operation，A→B→A 也不能復活舊 operation。 | `features/auth/sessionMutations.test.ts`：delete-awaiting-flush、delayed compression、presign／main PUT／thumbnail／第二檔案換帳號、autosave fake timer、plan／cover／member／wishlist 多階段寫入；`tests/e2e/r5-session.spec.ts` 三種 viewport。 |
| INFO：authFetch 只有一次 token lookup，無 401 recovery／並行 refresh 證據 | 已實作。只有 401 可取得較新的同 user token 後重送一次；refresh 後讀取 `getSession`；相同 generation／user／failed token 共用 refresh promise，保留 settled 結果以處理延遲到達的並行 401。reset 時清除。 | `lib/authFetch.test.ts`：concurrent refresh、settled refresh＋stale lookup、unchanged token、refresh error、第二次仍 401、403／400／500 不重試、refresh／lookup 中換帳號、SDK identity 不一致。 |
| LOW：殘留「登入連結已失效」 | 改為「登入驗證已失效，請重新登入」，沿用錯誤分類並保留既有測試。 | `features/auth/errors.test.ts`。 |

## Implementation and audit

`features/auth/useSessionMutation.ts` 在每次 `mutate`／`mutateAsync` 呼叫建立獨立 envelope，涵蓋 async `onMutate`／離線等待。舊操作不能於 optimistic await 後才重新捕捉 B，不能執行 hook／per-call 的 success、rollback、error toast 或 invalidate callbacks。mutation 不自動 retry。`mutateAsync` 仍傳遞型別化取消錯誤，頁面 catch 靜默結束；一般錯誤處理保留。

所有九個 `features/*/hooks/use*Mutations.ts` 與 `journal/hooks/useSaveJournal.ts` 已逐一套用；跨步驟以 `operation.run(() => request)` 檢查，PostgREST builder 附上 operation abort signal。memo autosave queue 在建立時捕捉 operation，timer writer 不能轉用新 session。照片原檔 PUT 支援 signal；縮圖失敗 fallback 與逐檔 catch 遇到 session change 必須直接終止整批。plan assign／unassign 的補償刪除也禁止跨 session。trip 建立、cover upload、cover UPDATE，member 建立後逐群組寫入，以及 wishlist 手動／背景 status loop 均涵蓋。

另外涵蓋 `useOpeningHours` 的 Places → JSON → DB cache 寫回、members API 相容 fallback、photos／wishlist／suggestions API 的 JSON await。所有頁面的確認對話框以 `confirmInSession` 拒絕 A 開啟、B 才確認的操作；plan 清單解析的 JSON await 與匯入迴圈保留同一 operation；舊 `SpreadsheetImport` 的動態套件載入、檔案讀取、insert 與完成回呼同樣受守衛保護，並新增實際元件 handler 的延遲 insert 回歸。單請求 expenses／itinerary／journal／groups／wishlist CRUD 同樣經 mutation envelope，沒有新增 schema 欄位依賴。

已送出的請求不保證伺服器撤銷；Storage upload 沿用 SDK 能力，不能宣稱已簽 URL 或已建立 row 被撤回。跨 session 取消後不發出補償請求，既有 bounded orphan cleanup／owner gates 繼續適用。

## Spec decisions

- 以 `docs/spec/Trip_Record_Phase_1_2_Spec.md` §2.1(6) 的切換帳號／登出清理及失效權限為依據；加上 generation 來阻止已開始工作的後續請求，不擴張使用者權限。
- §1.1、§1.3 的 Google 驗證與固定成員綁定：延續本輪已決定的 Google-only hotfix，不新增 magic-link UI 或改動入會規則。
- §8：保留繁體中文、components/ui、CSS tokens、三套主題、mobile BottomTabs；頁面只補終止處理及確認 guard，沒有改版。
- 目前 worktree 缺少 canonical spec 與 `docs/database/SCHEMA.md`。規格唯讀參照 `/home/frank/projects/travel-record-project/my-trip-app/docs/spec/Trip_Record_Phase_1_2_Spec.md`；未複製／修改該來源。沒有加入依賴未核實 columns 的功能或 SQL。

## Validation

兩個核心回歸在 HEAD 原始 memo／photo hook 上先驗 RED：均為 `Missing expected rejection (SessionChangedError)`；測試替身提供正常 presign／upload／insert 回應，沒有依賴服務失敗。修正後同樣案例通過。focused 測試另外採 deferred promises 與 Node fake timer；Playwright 使用完整 mock backend、loopback、合成影像與帳號，B 在同一旅程也有合法存取權，不能以 RLS 拒絕冒充 client cancellation。

本次恢復執行已重新驗證：typecheck exit 0；unit 234/234、DB 46/46、scripts 18/18；隔離 build exit 0。e2e 唯一一次 exit 0：133 正常通過、4 既有 expected failures、4 既有 skips（CLI 137 passed／4 skipped，7.0m）；R5 三情境 × 三 viewport 全部 9/9 通過，clean exit 0。精確命令與完整 lint 參數見 [acceptance 本輪 R5 表格](HOTFIX_1_0_ACCEPTANCE.md)。ESLint 的四個 `react-hooks/set-state-in-effect` 錯誤已分別以 `git show HEAD:<file>` 經 `eslint --stdin --stdin-filename <file>` 證實原本存在：places share-target effect、expense roster defaults、plan accommodation defaults、plan day-zero preference。另將 `SpreadsheetImport.tsx` 納入 lint 後，HEAD 原有的 24 errors／3 warnings 也完整列入（診斷相同），本輪總計 28 errors／5 warnings。沒有停用規則、改測試或以其他 command 隱藏錯誤。

## Files changed

- `features/auth/sessionBoundary.ts`、`features/auth/useSessionMutation.ts`、`features/auth/sessionMutations.test.ts`、`features/auth/errors.ts`、`features/auth/errors.test.ts`。
- `lib/authFetch.ts`、`lib/authFetch.test.ts`。
- `features/memo/hooks/useMemoMutations.ts`、`features/memo/autosaveState.ts`。
- `features/photos/hooks/usePhotoMutations.ts`、`features/photos/api.ts`。
- `features/plan/hooks/usePlanMutations.ts`、`features/plan/mutations.test.ts`。
- `features/trips/hooks/useTripMutations.ts`、`features/trips/api.ts`。
- `features/members/hooks/useMemberMutations.ts`、`features/members/api.ts`。
- `features/wishlist/hooks/useWishMutations.ts`、`features/wishlist/api.ts`、`features/suggestions/api.ts`。
- `features/expenses/hooks/useExpenseMutations.ts`、`features/itinerary/hooks/useItineraryMutations.ts`、`features/itinerary/hooks/useOpeningHours.ts`、`features/groups/hooks/useGroupMutations.ts`、`features/journal/hooks/useSaveJournal.ts`。
- `app/page.tsx`、`app/groups/page.tsx`、`app/members/page.tsx`、`app/places/page.tsx`、`app/trip/[id]/page.tsx`、`app/trip/[id]/expense/page.tsx`、`app/trip/[id]/memo/page.tsx`、`app/trip/[id]/photos/page.tsx`、`app/trip/[id]/plan/page.tsx`。
- `components/SpreadsheetImport.tsx`：檔案解析／insert 完成的 session guard。
- `tests/e2e/r5-session.spec.ts`、`docs/hotfix/HOTFIX_1_0_ACCEPTANCE.md`、`docs/hotfix/REVIEW_R5_HOTFIX.md`。

## Open items

28 個既有 ESLint errors（含舊試算表 24 個）待 coordinator 另排修正；本輪不改 UI 初始化行為。真實 OAuth／JWT refresh、正式 caller-role／RLS／Storage gates 未驗證；Data API 保持 owner 已停用狀態。本機驗證不授權恢復正式服務。
