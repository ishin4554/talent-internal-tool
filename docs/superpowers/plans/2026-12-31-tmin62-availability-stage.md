# MIN-62 時間調查階段 Implementation Plan

**Goal:** 新增「時間調查」階段：報名者用專屬連結（免登入）勾選可面試時段，operator 看熱度表、每人時段、未填名單；詳細面板顯示填寫結果。

**刻意不做：** 面試官 / HR 時間、時段成立條件、自動排程、團體面試、通知信帶入面試時間。

**Architecture:**
- `Stage.availability?: AvailabilityConfig` 存在 = 時間調查階段（不能有打分項目）。設定：日期範圍、每天起訖、每格分鐘、連結有效天數。時間一律是台灣當地時間字串，不做時區換算。
- 純函式在 `shared/availability.ts`：產生時段、設定驗證、選取清理、連結可用性、統計、時段合併成區間。
- 每位人選 × 每個調查階段一筆 `AvailabilityInvite`（token、到期時間、已選時段、送出時間），存在新的 `availability` 表 / collection。token 是 32 bytes 隨機值，連結本身就是授權。
- 進入調查階段時（move）產生新 token，信件可用 `{{availabilityLink}}`、`{{availabilityDeadline}}`；commit 成功後才存 invite。operator 可「重寄連結」：換新 token、延長期限、產生一封待寄信（走既有待寄信件審核）。
- 公開 API：`GET/PUT /api/public/availability/:token`。只有本人 token、未過期、人選仍在該階段才能讀寫。
- operator API：`GET /api/events/:id/availability`（統計）、`POST /api/candidates/:id/availability/resend`；人選詳細資料帶 `availability`。

## Tasks
1. `shared/availability.ts` + `tests/availability.test.ts`：generateSlots、availabilityIssues、sanitizeSlots、inviteState、summarizeAvailability、slotRanges。
2. 型別 / schema / eventConfig 接上驗證（stage 的 availability、有調查設定就不能有打分項目）。
3. Repo：`saveInvite`、`findInviteByToken`、`updateInviteSlots`（token 不符就不寫）、`invitesForEvent`、`invitesForCandidate`，SQLite + Firestore，`tests/repo.test.ts` 兩邊都跑。
4. API：move 產生連結與變數、公開讀寫、統計、重寄、詳細資料；`tests/availabilityApi.test.ts`（權限：別人 token / 過期 / 離開階段 / 非 operator）。
5. UI：StageDetail 階段類型與設定、公開填寫頁（格子點選 + 拖曳，手機可用）、事件「時間調查」分頁（熱度表、點格子看名單、每人時段、未填）、詳細面板區塊（重寄、複製連結）。
6. E2E：設定調查階段 → 移動人選 → 待寄信含連結 → 報名者填寫（桌機、手機）→ 統計 → 面板；SQLite 與 Firestore 都跑，用另一組 port。截圖。
