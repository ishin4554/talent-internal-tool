# MIN-98 打分者專用頁面 Implementation Plan

**Goal:** 面試官（scorer）不用看板：一頁看自己負責角色的待 review 名單（平均分、誰還沒打）、點開打分看評語、頁面上方勾這個角色的面試時間。

**Not doing:** 移關 / 寄信（操作者照舊在看板做）、新的權限層級、改 MIN-95 的面試時間邏輯（一個角色一個時間）。

**Architecture:**
- `shared/review.ts`：純函式 `reviewGroups()` 把報名者、分數、面試官組成「每個角色一組」的名單；`ReviewOverview` 型別前後端共用。
- `GET /api/events/:id/review`：只回自己是面試官的角色（無角色的招募 = 一組全部，面試官 = 該場 scorer）。報名者另外再過 `canSeeCandidate`。
- 前端 `src/pages/review/`：`ReviewPage`（角色切換、面試時間卡、名單、篩選）＋ `ReviewPanel`（報名資料＋ `ScorePanel`，沒有移動按鈕）。
- `EventPage`：scorer 只 render 打分頁（沒有 tabs / 看板）；operator 是某角色面試官時多一個「我的面試」tab。
- `InterviewTimeCard` 改成以角色為單位的 `RoleTimeCard`，從人選面板搬到打分頁；人選面板改放連結。
- `Home`：只有 scorer 權限、而且只有一場招募的人，登入後直接進那場的打分頁。

## Tasks
1. `tests/review.test.ts`：`reviewGroups` 分組、平均分、missing（含自己）、無角色招募、不能打分的階段。→ 實作 `shared/review.ts`。
2. `tests/review.api.test.ts`：scorer 只拿到自己角色；別的角色的報名者拿不到（review + candidates/:id 404）；outsider 404；scorer 不能 move（403）；存 my-slots 後 operator 的 `/interviews` 讀得到。→ 實作 route。
3. 前端：抽 `AnswerView`、`RoleTimeCard`、`ReviewPage`、`ReviewPanel`；EventPage / Home / CandidatePanel 接線；CSS（手機）。
4. e2e：`e2e/scorer-review.spec.ts`（名單桌機＋手機、打分、面試時間 → 面試安排讀到、頁面沒有移動按鈕）；更新舊 spec 裡 scorer 走看板的段落。
5. 全套：`pnpm test`、`pnpm test:firestore`、`pnpm e2e`、`pnpm e2e:firestore`、`pnpm build`。
