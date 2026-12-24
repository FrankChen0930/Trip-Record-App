# Hotfix 1.0 — Independent re-review R4（2026-12-25）

審查者：獨立唯讀 Codex worker，對 commit `HEAD` vs `104a202` 以 git snapshot 在記憶體 PGlite 重現。
審查者的最終報告因外部服務內容過濾中斷而未產生；以下由協調者依其執行紀錄（重現測試輸出）整理，僅列有實際重現證據的結果。

## R3 修正覆核

R3-1、R3-2、R3-3、R3-4、R3-5、R3-6 的 regression tests 在審查者的獨立副本中全數通過；cover 路徑對 malformed／legacy／traversal 名稱皆以 42501 拒絕，未出現 UUID cast 錯誤。

## 新發現

| ID | 嚴重度 | 重現結果 | 修正方向 |
|---|---|---|---|
| R4-1 | High（功能） | member 與 admin 執行 `insert into trips ... returning id` 皆 42501（不加 RETURNING 則成功）。App 寫入已改為 `.select('id')`，建立旅程會失敗。 | trips 的 SELECT／USING 直接以列欄位判斷（`app_is_admin() or group_id = any(app_member_group_ids())`），不要以 id 回查 trips。 |
| R4-2 | Medium | caller 的 Google identity_data `email_verified` 為非布林值時，`::boolean` 拋出 22P02，整個認領中止（包括其他 identity 有效的情況）。 | 以文字比較 `lower(identity_data->>'email_verified') = 'true'`。 |
| R4-3 | Medium（相容性） | 欄位 default 使用「未被欄位擁有」的 sequence 時，撤權後 INSERT 失敗（permission denied for sequence）。 | 也對 13 表欄位 default 中 `nextval()` 參照的 sequence 授 USAGE；preflight 列出。 |
| R4-4 | Low | 成員在自己旅程插入任意 `storage_path` 的照片列，可用 `app_photo_object_shared` 探測他群組是否存在該路徑（1 bit；key 為隨機 UUID）。 | trip_photos INSERT/UPDATE WITH CHECK 要求 `storage_path` 位於 `trips/<trip_id>/` 前綴（或為 NULL／外部 URL 列）。 |
| R4-5 | Low（UX） | 批次 update（例如整趟行程改預設交通）合法影響 0 列時，被當作權限錯誤。 | 只對以 id 指定的單列 mutation 要求回傳列；批次操作不要求。 |
