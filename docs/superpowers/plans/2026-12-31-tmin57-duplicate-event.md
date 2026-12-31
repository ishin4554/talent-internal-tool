# MIN-57 複製招募（設定相同，不含名單）

**Goal:** 一鍵複製招募事件：基本資料、報名表、階段與打分表、流程與寄信設定都一樣，名單和寄信都不帶過去。

**Out of scope:** 跨事件搬人選、批次複製、複製後自動開放報名。

## Decisions
- 內部 id（stage／criterion／transition）**沿用**：人選、打分、寄信都用 `eventId`／`candidateId` 區分，stage id 只在同一個事件裡有意義，沿用不會讓資料混在一起（有測試證明兩邊互不影響）。沿用 id 也讓 transition 的 `from`／`to` 不用重新對應。
- 新事件：標題加「（複本）」（最多 120 字，超過就截斷原標題）、狀態一律是草稿、新的 `id`／`createdAt`。
- 權限：要對原事件有 operate 權限（admin 或該事件 operator）。`copyMembers`（預設 true）把原事件的成員與角色一起複製。複製的人如果不是 admin，一定會拿到新事件的 operator，不然會複製出自己看不到的事件。

## Tasks
1. `shared/duplicate.ts` `duplicateEventInput(event)`：深拷貝設定、加「（複本）」、狀態草稿。（tests/duplicate.test.ts）
2. `server/duplicate.ts` `duplicateEvent(repo, source, { actor, copyMembers })`：建立新事件、複製權限。用 `makeRepo` 測，`pnpm test` 跑 SQLite，`pnpm test:firestore` 跑 Firestore：設定相等、名單和寄信是空的、兩邊互不影響、權限複製和不複製。（tests/duplicateRepo.test.ts）
3. API `POST /api/events/:id/duplicate` `{ copyMembers }`：只有 operator 或 admin 能用，scorer 回 403、看不到這個事件的人回 404。（tests/api.test.ts）
4. UI：`ConfirmDialog` 可以放額外內容；新增 `DuplicateEventButton`（確認框寫出會複製什麼、不複製名單，附「一併複製成員與角色」勾選框）。放在首頁每一列和設定頁。成功後到新事件的設定頁。
5. E2E：複製第八屆助理招募 demo → 12 題、流程、寄信設定都在，名單是空的 → 在新事件的報名頁送出一筆，原事件看不到。錄影片。
