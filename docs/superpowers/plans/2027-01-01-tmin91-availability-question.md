# MIN-91 時間調查改成報名表題型

Goal: 報名表新增題型「可面試時段」（`type: 'availability'`），報名者填表時直接勾時段；移除 MIN-62 的「時間調查」階段、專屬連結、`{{availabilityLink}}`／`{{availabilityDeadline}}`、重寄連結。「時間調查」分頁改成統計這一題的答案。

Not doing: 轉換舊資料（正式站還沒人用）；只保證讀到舊的 `stage.availability` 不會壞（讀取時丟掉）。

## Tasks

1. shared：`FieldType` 加 `availability`，`FormField.availability?: AvailabilityConfig`（拿掉 `linkTtlDays`）；`Stage.availability` 刪除。
   - `availabilityIssues(label, config)` 驗設定；`eventConfigIssues` 對時段題檢查。
   - `validateSubmission`：答案要是字串陣列、每格都在範圍內、必填至少 1 格；存成排序過的 id 陣列。
   - `changeFieldType` 切到時段題時給預設設定（台灣今天 +7 天起 5 天晚上），切走就拿掉。
   - `summarizeAvailability(field, people)`：每格人數、已填名單、還沒填名單（沒有回答這題的人）。
   - `formatFieldAnswer(field, value)`：時段題顯示合併區段（「1/18（一）19:00–20:30」），用在名單、卡片、面板、HR 通知信變數。確認信照 MIN-90 不帶答案。
   - `normalizeEvent`：讀事件時丟掉舊的 `stage.availability`。
2. server：schema 加 `formField.availability`、stage 拿掉；repo 讀事件時 normalize；刪 invite 表／方法、公開連結路由、重寄、move 時產生連結；`GET /events/:id/availability` 改成依時段題統計。
3. web：題型選單加「可面試時段」，FieldCard 編輯設定；FieldInput 用 SlotPicker；統計頁依題目切換；面板用合併區段；刪 AvailabilityForm / AvailabilitySettings / AvailabilitySection、狀態類型選單、相關 api。
4. tests：unit（時段產生、答案驗證、統計、舊設定可讀、信件變數）、API（報名驗證、統計、舊設定 PUT/GET）、e2e（編輯器設定 → 報名桌機/手機 → 統計 → 面板，附截圖）；SQLite + Firestore 都跑。
5. README 更新。
