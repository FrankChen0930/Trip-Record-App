# ADR-0004：Repo 外、加密、容量受控的備份

- 日期：2026-12-24
- Status：Accepted

## Context

GitHub repo 是 PUBLIC。Git clone 無法復原 DB、Auth、封面、R2 或 provider 設定。WSL df 的剩餘容量也不等於 Windows D: 的 vhdx 可用空間。

## Decision

備份放 repo 外的 private directory（預設 `/home/frank/trip-record-backups`，mode 700），使用專用 outside-repo backup.env，不載入應用 dotenv。真實資料備份以 GPG symmetric AES256 加密、manifest／SHA-256 檢查，再作隔離還原演練。passphrase 由使用者流程建立並另存 password manager，不公開或與密文共存唯一副本。

所有 dump／download／encrypt／restore 需正數 max-bytes、容量預估與 host drive 檢查。D: free 低於 50 GB 停止大量寫入；工具以 50 GiB 保留計算，Phase 0 budget 10 GB。不產生無上限日誌或自動背景備份。

## Consequences

Git bundle 已驗完整性與還原；真實 DB／R2／Storage 僅工具 ready，未執行、未驗完整性或還原；passphrase 尚未建立。不同步磁碟亦尚待決定。工具成功與 dry-run 不能當作資料復原證據，執行 live 備份需另行授權。

細節與未涵蓋的 Auth／Storage recovery 邊界見 [Backup and recovery](../ops/BACKUP_AND_RECOVERY.md)。
