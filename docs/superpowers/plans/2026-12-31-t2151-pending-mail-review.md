# T-2151 寄信加「待寄出」審核區 — Plan

**Goal:** 移動人選時產生的信件不再立即寄出，改成「待寄出」；新增「待寄信件」檢查區，可編輯、逐封或批次寄出、取消、刪除；寄出後記錄時間與結果，失敗可重寄。

**刻意不做：** 不改 workflow 設定資料結構（Transition / EmailAction 不動）；不做排程寄送；不做寄送佇列 worker（寄出仍在 request 內同步做）；登入碼信件照舊直接寄。

## 狀態機

`pending`(待寄出) → `sending`(寄送中, 原子 claim 防重寄) → `sent` | `logged` | `failed`
`pending | failed` → `cancelled`（保留紀錄）；`pending | failed | cancelled` 可刪除；`failed` 可重寄。
寄出成功記 `sentAt`；每次嘗試記 `attemptedAt`。

## Tasks

1. **types + repo port**：`OutboxEmail.status` 加 `sending | cancelled`，加 `sentAt? / attemptedAt?`；Repo 加 `findEmail / deleteEmail / claimEmail(id)`（pending|failed → sending，原子；其他狀態回 null）。SQLite + Firestore 實作。測試：`tests/repo.test.ts`。
2. **delivery**：成功記 `sentAt`、清 `error`；失敗記 `error`；兩者都記 `attemptedAt`。測試：`tests/delivery.test.ts`。
3. **move 不寄信**：`POST /candidates/:id/move` 只 commit，回傳 pending 信件；mailer 不被呼叫。測試：`tests/delivery.test.ts` 改寫、`tests/api.test.ts`。
4. **outbox routes**（`server/routes/outbox.ts`，掛 `/api/outbox`，皆需 operator）：
   - `PATCH /:id` 編輯 to/subject/body（只限 pending|failed，否則 409）
   - `POST /send {ids}` 逐封 claim → deliver，回傳結果＋略過清單
   - `POST /:id/cancel`
   - `DELETE /:id`（sent/logged/sending 不可刪）
   測試：`tests/outbox.test.ts`（權限、狀態限制、重寄、批次、編輯驗證）。
5. **前端**：
   - `mailSummary` 加待寄出計數；`MailItem` 標籤改「待寄出 / 寄送中 / 已取消」＋寄出時間。
   - 新頁 `src/pages/PendingMail.tsx`（tab「待寄信件 (N)」）：列出 pending+failed，顯示收件人、主旨、內文、候選人（點開 detail panel）、事件；勾選批次寄出；逐封寄出／編輯／取消／刪除。
   - `MoveActions` 按鈕文字「N 封信待寄」，移動後提示到待寄信件確認。
   - `CandidatePanel` 信件區標題改「信件」，pending 可見。
   - workflow 編輯器文字：「切換時寄 N 封信」→「切換時產生 N 封待寄信」。
6. **驗證**：typecheck、全部測試、e2e 更新；demo.db 實測 mail 檔行數；錄影。
