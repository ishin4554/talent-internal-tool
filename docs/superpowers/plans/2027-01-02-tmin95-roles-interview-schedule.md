# MIN-95 招募角色＋角色面試官＋依角色排面試時間

**Goal:** 一場招募可設定多個角色、每個角色指定面試官；報名表自動有「報名角色」題；依角色彙整可面試時段、面試官在打分畫面勾時間、系統建議面試時間由操作者確認（一個角色一個時間，排不進的人只列出、不設個別時間，2027-01-02 min 決定）；換關信帶入 `{{interviewTime}}` 並可寄給該角色面試官（同角色同時段只寄一封）。

**Not doing:** 及格線、自動判定；人選改角色；舊 `targetRole` 自動轉角色（舊招募沒有角色 = 一切照舊）；面試長度以外的會議室 / 連結管理。

## Data model

- `RecruitEvent.roles?: RecruitRole[]`（`{ id, name, interviewerIds }`），`RecruitEvent.scheduleFieldKey?`（用哪一題可面試時段；只有一題時自動）。
- 系統題 `appliedRole`（radio、必填、system），選項 = 角色名稱，`syncRoleField` 維持同步；沒有角色時移除。
- `Candidate.roleId?`：報名時由答案對到角色 id。
- 新 repo 實體：
  - `InterviewerSlots { eventId, roleId, userId, slots, updatedAt }`（每位面試官每個角色一筆，互不覆蓋）。
  - `RoleSchedule { eventId, roleId, time: string|null, individual: Record<candidateId, slotId>, updatedAt }`（operator 寫）。
- `EmailRecipient` 加 `'interviewers'`；`OutboxEmail.group?: { key, candidateIds, subject, body, vars, rendered }` 讓 pending 的面試官信可以合併。

## Tasks

1. **shared/roles.ts**：`ROLE_FIELD_KEY`、`syncRoleField`、`roleIdForAnswer`、`findRole`、`canSeeCandidate`（operator 全部；scorer 只看自己被指定的角色；沒有角色的招募照舊）、`scheduleField`。測 `tests/roles.test.ts`。
2. **eventConfig**：角色名稱必填 / 不重複；`scheduleFieldKey` 指向存在的時段題；收件人選面試官但沒有角色時提示。
3. **shared/interviewSchedule.ts**：`roleSlotSummary`（角色人選 + 面試官時段逐格計數）、`suggestTime`（面試官 ≥1 且人選最多，平手取面試官多、再取最早）、`effectiveTime`、`unavailableFor`、`formatSlot`。測 `tests/interviewSchedule.test.ts`。
4. **workflow**：`templateVars` 加 `interviewTime`、`role`（角色名，沒角色用 targetRole）；`moveCandidate` 接 context（角色面試官 email、面試時間），`interviewers` 收件人產生帶 `group` 的信；`mergeGroupedEmail`。測 `tests/workflow*.test.ts`。
5. **repo**：SQLite 新表 `interviewer_slots`、`role_schedules`；Firestore 新 collection；`commitMove` 對有 group 的信合併到同 key、同收件人、尚未編輯的 pending 信。repo 測試兩種 store 都跑。
6. **API**：
   - `PUT /events/:id`：sync 角色題、驗證面試官存在、自動給沒權限的面試官 scorer、擋刪除仍有人選的角色。
   - `GET /events/:id/staff`（operator）：可指定的使用者。
   - scorer 可見範圍：candidates 列表 / 詳細 / 打分都擋。
   - `GET /events/:id/interviews`、`PUT /events/:id/roles/:roleId/my-slots`、`PUT .../schedule`、`PUT .../schedule/individual/:candidateId`。
   - public apply 存 `roleId`；move 帶入角色 context。
   - duplicate：角色一起複製，面試官跟著「一併複製成員」。
7. **UI**：設定頁「招募角色」區（名稱、面試官多選、時段題選擇）；Email 收件人加「該角色的面試官」與變數說明；打分面板旁「面試時間」勾選；新分頁「面試安排」（建議、確認、排不進去的名單＋個別時間）；卡片顯示角色。
8. **E2E**（SQLite + Firestore）＋截圖；README 更新。
