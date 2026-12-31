# MIN-58 報名表編輯器改版：卡片、排序（參考 Google 表單後台）

**Goal:** 設定頁「報名表」從一排 input 改成一題一張卡片：選取中的卡片展開編輯、其他收合成預覽；可拖拉／按鈕／鍵盤排序；新增題目插在選取的卡片後；複製、刪除（可復原）；選項一列一個；系統欄位鎖定；key 收進進階區、有報名資料時鎖住。

**Out of scope（刻意不做）:** 不改資料結構和 API（`formFields` 順序＝陣列順序）、不加新套件（拖拉用原生 HTML5 DnD）、不做自動存檔、不做分支邏輯、不改報名頁。

**唯一的 shared 變更：** `eventConfigIssues` 多擋「空白選項」。選項改成一列一個 input 後，草稿裡可能出現空字串選項，以前是靠 textarea blur 時濾掉。

## Tasks

1. `src/pages/settings/form/formOps.ts`（純函式，tests/formOps.test.ts）
   - `moveField(fields, from, to)`：搬到 `to`；超出範圍時回傳原陣列
   - `insertField(fields, after, kind)`：新題目／區段標題插在 `after` 後面（`after=-1` 放最後），回傳 `{ next, index }`，key 不重複
   - `duplicateField(fields, i)`：插在原題後面，新 key，去掉 `system`；系統欄位不能複製
   - `removeField(fields, i)`：系統欄位不能刪
   - 選項：`addOption`（在指定位置後面插入「選項 N」）、`setOption`、`removeOption`（至少留一個）、`moveOption`
   - `lockedKeys(hasCandidates, savedFields)`：有報名資料時，已存檔的 key 都鎖住
2. `shared/eventConfig.ts`：選項題有空白選項 → issue（tests/eventConfig.test.ts）
3. UI 拆成 `FormBuilder.tsx`（列表、選取、拖拉、即時播報、新增工具列、刪除復原）、`form/FieldCard.tsx`（展開／收合）、`form/OptionsEditor.tsx`、`form/fieldMeta.ts`（題型圖示＋中文名稱）
   - 鍵盤：卡片標頭的「上移／下移」按鈕；焦點在卡片內時按 Alt+↑／↓ 搬移；搬完焦點跟著卡片走，`aria-live` 播報「已移到第 N 題」
   - `EventSettings` 傳入 `lockedKeys`（依據 candidates＋baseline）
4. E2E `e2e/form-builder.spec.ts`：demo 活動上拖拉排序、鍵盤搬移、新增多選題並編輯選項、複製、刪除＋復原、存檔後公開報名頁順序正確；修改 `form-field-types.spec.ts` 舊的 selector
5. ux-review → 修完 Sev 3–4 → 截圖（1440×900）＋影片
