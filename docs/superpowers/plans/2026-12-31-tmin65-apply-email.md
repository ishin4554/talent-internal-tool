# MIN-65 報名送出時自動寄信（可設定內容）

**Goal:** 每場招募可以設定「報名送出時」要寄的信；報名送出後在背景直接寄出（不進「待寄出」等人確認）。

**Out of scope:** 信件排程／延遲寄送、HTML 信、換關信的預覽、per-email 速率限制以外的新防護機制。

## Decisions
- 設定存在 `RecruitEvent.applyEmails?: { enabled, actions: EmailAction[] }`。optional：舊資料沒有這欄就是關閉。預設（新事件）關閉。複製招募用 structuredClone，自動一起複製。
- 開啟但沒有任何信 → 設定檢查擋下；指定 Email 格式沿用換關信的檢查。
- 變數同換關信：`{{name}}`、`{{email}}`、`{{event}}`、`{{role}}`、報名欄位 key；`{{to}}` 是第一個狀態名稱，`{{from}}` 空白。
- 防濫用：重複報名（`duplicate`）不寄；另外用 repo 的原子標記 `claimApplyMail(eventId, email)` 保證同一場、同一個報名 Email 只寄一次（同時送出兩次也只寄一次）。報名 API 沿用每 IP 每 10 分鐘 20 次的速率限制。
- 寄信流程：background 裡 `claimApplyMail` → `insertEmail`（pending）→ `claimEmail`（sending，原子，避免跟「待寄出」手動寄送重複）→ `deliver`（sent／failed／logged）。整段失敗只記 log，報名照樣 201。寄失敗的信是 `failed`，會出現在「待寄出」可以重寄。

## Tasks
1. `shared/workflow.ts` `applyEmailsFor(event, cand)`：關閉／沒設定回 []；變數帶入；header 單行化。（tests/applyEmail.test.ts）
2. `shared/eventConfig.ts`：開啟但沒信、指定收件人格式錯 → issue（target `applyEmails`）。（tests/eventConfig.test.ts）
3. Repo `claimApplyMail`：SQLite 表 `apply_mail`（PK event_id+email）、Firestore `applyMail` doc `create()`。（tests/repo.test.ts，SQLite＋Firestore）
4. `server/applyMail.ts` + public apply route + `eventSchema`。（tests/api.test.ts：開啟會寄、關閉不寄、變數、重複不寄、寄失敗仍 201 且紀錄是 failed）
5. UI：抽出 `EmailActionsEditor`（換關信沿用）；招募流程區塊下加 `ApplyEmailSettings`（開關、信件、預覽）。
6. E2E：設定頁打開報名信 → 預覽 → 儲存 → 公開報名 → 寄信紀錄看到確認信（logged）→ 再報一次不再寄。截圖 + 影片。
