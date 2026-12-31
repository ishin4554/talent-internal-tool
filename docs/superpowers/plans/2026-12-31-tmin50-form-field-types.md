# MIN-50 報名表支援第八屆助理招募表單的所有題型

**Goal:** 報名表能完整重現「第八屆曼陀號計畫－助理招募」Google 表單：多選核取方塊、單選選項按鈕、題目說明、區段標題、有格式的表單開頭說明、「必須全部勾選」的確認題。

**Out of scope:** 分頁式區段（表單沒有分支邏輯，單頁＋區段標題就夠）、「其他」選項、Google 自動收集 Email（工具本來就有必填 email 欄位）。

**Back-compat:** 舊的 `select`（下拉）與 `checkbox`（單一勾選，布林值）語意不變；新欄位屬性都是 optional。

## Data model（`shared/types.ts`）
- `FieldType` 加 `radio`（單選按鈕，答案 string）、`checkboxes`（多選，答案 string[]）、`section`（區段標題，不收答案）。
- `FormField` 加 `description?: string`、`requireAll?: boolean`（只對 checkboxes）。
- `Answers` 值型別加 `string[]`。

## Tasks
1. `shared/form.ts` 驗證：radio 必須是選項之一；checkboxes 收 string[]，濾掉不在選項的、去重、依選項順序、required 至少一個、requireAll 全勾；section 不收答案。（tests/form.test.ts）
2. `shared/answers.ts` 新增 `formatAnswer`（陣列用「、」串、true/false → 是/否）與 `answerFields`（排除 section）。（tests/answers.test.ts）
3. `shared/filter.ts`：陣列答案的欄位篩選用「包含」、全文搜尋包含陣列內容。（tests/filter.test.ts）
4. `shared/workflow.ts` `templateVars`：陣列答案轉成「、」串接。（tests/workflow.test.ts）
5. `shared/eventConfig.ts`：radio / checkboxes 需至少一個選項；選項不可重複。`server/schemas.ts` 接受新型別與屬性。（tests/eventConfig.test.ts、tests/api.test.ts）
6. `shared/richText.ts`：把說明文字解析成區塊（段落、`**粗體**`、`- ` 清單、`---` 分隔線），React 端用 `RichText` 安全渲染（不用 innerHTML）。用在報名頁開頭說明與區段說明。（tests/richText.test.ts）
7. UI：FormBuilder（新題型、說明、選項、全部勾選）、Apply（radio / checkboxes / section / 說明）、CandidatePanel / CandidateList / CandidateCard 用 `formatAnswer`，篩選支援 radio / checkboxes。
8. Seed：加一個 demo 活動「第八屆曼陀號計畫－助理招募（demo）」重現整份表單＋幾筆人選。
9. E2E：新題型報名到人選 panel 的流程。錄 demo 影片。
