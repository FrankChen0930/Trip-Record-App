# Hotfix RC9 readiness — LOCAL CANDIDATE / NO-GO

日期：2026-12-26。候選以 annotated tag `hotfix-1.0-rc9` 指到的 commit 為準。RC8 tag 保留在 `881e1cb`，不移動。
**NO-GO：** 本機驗收不能取代正式環境的 gates。沒有 push、merge、部署，也沒有套用正式 SQL。

## RC9 相對 RC8 的變更

| Commit | 修正 | 證據 |
|---|---|---|
| `e70ebab` | `storage_media_relock.sql` 在 RLS 已開啟時不再 ALTER `storage.objects`。該表屬於 `supabase_storage_admin`，RC8 的緊急鎖定會以 42501 失敗。RLS 關閉時仍會報錯停止 | `tests/db/storage-media.test.mjs` 的 RC9 案例；RC8 腳本在同一案例會失敗 |
| `c4fabfd` | 備忘按「完成」立即儲存；小型備忘 PATCH 可在離開頁面後完成；未存內容會觸發瀏覽器離開提醒 | `features/memo/autosave.test.ts`、`lib/supabase/keepaliveFetch.test.ts` |

RC8 不可直接部署：緊急鎖定無法執行，備忘的最後一次編輯可能遺失。

## SQL 核對

貼上前先比對 SHA-256；順序以 [操作手冊](HOTFIX_1_0_RUNBOOK.md) 為準。

| 檔案 | SHA-256 |
|---|---|
| `realtime_drop_trip_itinerary_only.sql` | `32d25dcc6aafd24a72937efc53e5cbd90889d73b86b303e7660724fcd71f9957` |
| `20261225000100_hotfix_rls.sql` | `6a08032f198dbc51c5d4869059e7e9de8bb304d29fd1e413bd22bc4ffa804305` |
| `20261225000500_legacy_anon_policy_cleanup.sql` | `9407a8a31dac0edecfc15f32855e05aa18619cb0d6231ea86a1870b1f6f4ce9e` |
| `20261225000600_ticket_status_unique.sql` | `38495f37416e9db51d262fb7ad6c386007b077a93598b2b2690839d54ea8a347` |
| `20261225000400_realtime_publication.sql` | `a1f120684e58740d70da710ba6755dc3719db0f66fabfc3ec2762bdf9b6d18e6` |
| `20261225000200_storage_media_policies.sql` | `dc18e3dbdc8b831a8bc06b8af707eaf767d15bdc4f125dbf99f3a9e338badae9` |
| `20261225000300_storage_legacy_policy_cleanup.sql` | `e33f39a9076a539f899f30da60c4bc457198a8eec1c86b09915f5961e2029bb2` |
| `storage_media_relock.sql` | `d9a44111b5034e8dea7917aa774fa04b268bb3be585a1e5bc873d7aa73ebf475` |

## 仍需 Owner 完成

- 正式 schema／ACL、Data API、Storage、Realtime 的唯讀前後檢查。
- 真 Google 登入、R2、實體手機。
- 正式備份與還原演練。
- [RC8 readiness](HOTFIX_RC8_READINESS.md) 的其他未完成 gates 仍然有效。
